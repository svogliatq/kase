#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! KASE 0.6.0 — Host nativo in Rust (winit + wry / WebView2)
//!
//! - KASE Shield nativo: filtro rete WebResourceRequested, anti-popup/redirect, cookie 3P, URL stripping e anti-fingerprinting
//! - Performance Engine: Tab Sleeping/Discarding configurabile, tetto cache disco/media e rilascio ordinato alla chiusura
//! - Icona e risorsa PE integrate (logo KASE #2E)
//! - Job Object Win32 anti-zombie e clamp multi-monitor sicuro
//! - Finestra Windows 11 borderless con resize nativo WM_NCHITTEST, ombre, angoli e Snap Layouts
//! - Fullscreen video HTML5 pixel-perfect senza bordi bianchi
//! - Preview JPEG live sotto i pannelli KASE (zero pagina nera)
//! - Protocollo locale `kase://localhost/` con protezione path traversal canonicalizzata
//! - IPC tipizzato in JSON (`serde_json`) con EventLoopProxy a latenza zero
//! - Gestione memoria WebView2 (`MemoryUsageLevel::Low`, `TrySuspend`, Tab Discarding e trim debounced)
//! - Solo HTTPS sincrono, SmartScreen attivo, permessi camera/microfono/geo nativi
//! - Download nativi con scope incognito, blocco JS reale, sfondo tab chiaro standard
//! - Mute nativo `IsMuted`, cronologia `CanGoBack`/`CanGoForward`, SPA `SourceChanged`
//! - Nota protetta cifrata via Windows DPAPI, acceleratori tastiera globali

mod config;
mod context_menu;
mod favicon_cache;
mod importer;
mod shield;
mod updater;
mod win_util;

include!(concat!(env!("OUT_DIR"), "/embedded_ui.rs"));

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use http::Response;
use serde_json::{json, Value};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    GetAvailableCoreWebView2BrowserVersionString, ICoreWebView2, ICoreWebView2Controller,
    ICoreWebView2Controller2, ICoreWebView2Deferral, ICoreWebView2Environment,
    ICoreWebView2NavigationCompletedEventArgs2, ICoreWebView2PermissionRequestedEventArgs,
    ICoreWebView2PermissionRequestedEventArgs3, ICoreWebView2PermissionRequestedEventHandler,
    ICoreWebView2Profile4, ICoreWebView2Profile7, ICoreWebView2_12, ICoreWebView2_13,
    ICoreWebView2_15, ICoreWebView2_3, ICoreWebView2_8,
    COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG,
    COREWEBVIEW2_COLOR, COREWEBVIEW2_FAVICON_IMAGE_FORMAT_JPEG,
    COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG,
    COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN, COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN,
    COREWEBVIEW2_PERMISSION_KIND_CAMERA, COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION,
    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    COREWEBVIEW2_PERMISSION_STATE_DEFAULT, COREWEBVIEW2_PERMISSION_STATE_DENY,
    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
};
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, BrowserExtensionEnableCompletedHandler,
    BrowserExtensionRemoveCompletedHandler, CapturePreviewCompletedHandler,
    ContainsFullScreenElementChangedEventHandler, FaviconChangedEventHandler,
    FocusChangedEventHandler, GetFaviconCompletedHandler,
    IsDocumentPlayingAudioChangedEventHandler, NavigationCompletedEventHandler,
    NavigationStartingEventHandler, PermissionRequestedEventHandler, ProcessFailedEventHandler,
    ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
    SetPermissionStateCompletedHandler, SourceChangedEventHandler,
    StatusBarTextChangedEventHandler, TrySuspendCompletedHandler,
    ZoomFactorChangedEventHandler,
};
use windows::core::{Interface, HSTRING, PCWSTR};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT,
};
use winit::application::ApplicationHandler;
use winit::dpi::{LogicalPosition, LogicalSize, PhysicalPosition, PhysicalSize};
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, EventLoop, EventLoopProxy};
use winit::window::{Icon, Window, WindowId};
#[cfg(not(target_os = "windows"))]
use winit::window::Fullscreen;
use wry::{
    MemoryUsageLevel, Rect, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
    WebViewExtWindows,
};

const TOOLBAR_HEIGHT: f64 = 94.0;
const MAX_IPC_BYTES: usize = 4 * 1024 * 1024;
const MAX_CUSTOM_BG_BYTES: usize = 2 * 1024 * 1024;
const BROWSER_ARGS_BASE: &str = "--process-per-site --renderer-process-limit=6 --disk-cache-size=104857600 --media-cache-size=52428800 --disable-features=msWebOOUI,msPdfOOUI --disable-component-update --disable-domain-reliability --disable-sync --disable-breakpad --disable-crash-reporter --disable-metrics --disable-metrics-reporting --no-pings";

#[derive(Debug)]
enum IpcEvent {
    FromUi(String),
    FromOverlay(String),
    Internal(Value),
    PermissionRequest {
        seq: u64,
        tab_id: u64,
        kind: u8,
        origin: String,
    },
}

struct PendingPermission {
    tab_id: u64,
    kind: u8,
    origin: String,
    args: ICoreWebView2PermissionRequestedEventArgs,
    deferral: Option<ICoreWebView2Deferral>,
}

thread_local! {
    static PENDING_PERMS: RefCell<HashMap<u64, PendingPermission>> = RefCell::new(HashMap::new());
}

fn drain_pending_perms(filter_tab: Option<u64>) {
    let removed: Vec<PendingPermission> = PENDING_PERMS.with(|cell| {
        let mut map = cell.borrow_mut();
        let keys: Vec<u64> = map
            .iter()
            .filter(|(_, p)| filter_tab.map(|t| p.tab_id == t).unwrap_or(true))
            .map(|(k, _)| *k)
            .collect();
        keys.into_iter().filter_map(|k| map.remove(&k)).collect()
    });
    for perm in removed {
        unsafe {
            let _ = perm.args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
            if let Some(def) = perm.deferral {
                let _ = def.Complete();
            }
        }
    }
}

#[derive(Clone)]
struct DownloadItem {
    id: u64,
    scope: u64, // 0 = normale, >0 = tab_id incognito/compat
    state: u8,  // 0 = in corso, 1 = completato, 2 = interrotto
    got: u64,
    total: u64,
    path: PathBuf,
    name: String,
}

struct TabView {
    webview: WebView,
    url: String,
    title: String,
    private: bool,
    compat_tcp: bool,
    pinned: bool,
    zoom: f64,
    muted: bool,
    busy: bool,
    visible: bool,
    can_back: bool,
    can_next: bool,
    dirty_bounds: bool,
    last_active: Instant,
    low_memory: bool,
    suspended: bool,
    suspend_pending: bool,
    has_media_grant: bool,
    shield_script_id: Arc<Mutex<Option<String>>>,
}

struct KaseApp {
    window: Option<Window>,
    chrome: Option<WebView>,
    chrome_visible: bool,
    last_chrome_rect: (i32, i32, u32, u32),
    overlay_window: Option<Window>,
    overlay_webview: Option<WebView>,
    overlay_mode: u8, // 0 = nascosto, 1 = toast, 2 = permessi, 3 = suggerimenti URL, 4 = status bar link
    overlay_perm_seq: Option<u64>,
    overlay_perm_got_focus: bool,
    overlay_mode_atomic: Arc<AtomicU8>,
    overlay_ready: bool,
    overlay_suspended: bool,
    overlay_suspend_pending: bool,
    overlay_pending: Option<Value>,
    overlay_size: (u32, u32),
    overlay_anchor: Option<(i32, i32, u32)>,
    overlay_tone: String,
    overlay_theme_dirty: bool,
    overlay_shown_at: Instant,
    tabs: HashMap<u64, TabView>,
    active_tab: u64,
    panel_visible: bool,
    panel_preview_seq: u64,
    panel_pending_seq: Option<u64>,
    tab_preview_mem: Arc<Mutex<Option<Vec<u8>>>>,
    hintbox_open: bool,
    occluded: bool,
    last_sent_occluded: bool,
    last_sent_focused: bool,
    last_nav_action: Instant,
    fullscreen_tab: Option<u64>,
    #[cfg(not(target_os = "windows"))]
    was_maximized_before_fs: bool,
    only_https: Arc<AtomicBool>,
    protection_level: Arc<AtomicU8>,
    block_scripts: bool,
    memory_mode: u8, // 0 = off, 1 = 5 min, 2 = 1 min
    mem_tick_enabled: Arc<AtomicBool>,
    trim_gen: Arc<AtomicU64>,
    last_normal_rect: Option<(i32, i32, u32, u32)>,
    app_config: config::AppConfig,
    shield: Arc<shield::ShieldEngine>,
    ui_dir: PathBuf,
    data_root: PathBuf,
    extensions_dir: PathBuf,
    browser_args_main: String,
    browser_args_tcp: String,
    extensions_loaded: bool,
    normal_env: Option<ICoreWebView2Environment>,
    normal_ctx: Option<WebContext>,
    compat_ctx: Option<WebContext>,
    proxy: EventLoopProxy<IpcEvent>,
    perm_seq: Arc<AtomicU64>,
    dl_seq: Arc<AtomicU64>,
    downloads: Arc<Mutex<Vec<DownloadItem>>>,
    fav_cache: Arc<favicon_cache::FaviconCache>,
    volatile_history: Arc<AtomicBool>,
    shutting_down: Arc<AtomicBool>,
    shutdown_session_buf: Arc<Mutex<Vec<String>>>,
    custom_bg_mem: Arc<Mutex<Option<Vec<u8>>>>,
    ui_ready: bool,
    window_shown: bool,
    saved_maximized: bool,
    pending_launch_urls: Vec<String>,
    verified_update: Option<(String, String)>,
}

impl KaseApp {
    fn new(proxy: EventLoopProxy<IpcEvent>, initial_url: Option<String>) -> Self {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(PathBuf::from))
            .unwrap_or_else(|| PathBuf::from("."));

        let ui_dir = exe_dir.join("ui");

        let data_root = std::env::var_os("KASE_DATA_DIR")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| local_data_dir().join("KASE.Web"));
        let extensions_dir = data_root.join("Extensions");
        let _ = fs::create_dir_all(&data_root);
        let _ = fs::create_dir_all(&extensions_dir);
        let app_config = config::load_config(&data_root);
        notify_shell_on_version_change(&data_root);
        // Pulizia residui di sessioni temporanee precedenti prima di inizializzare WebView2.
        let _ = fs::remove_dir_all(data_root.join("Private"));
        let _ = fs::remove_dir_all(data_root.join("CompatTcp"));

        // Timer leggero ogni 30s per mettere in risparmio memoria (WebView2 Low + TrySuspend) le schede inattive.
        let mem_tick_enabled = Arc::new(AtomicBool::new(
            app_config.sleep_mins > 0 || app_config.discard_mins > 0,
        ));
        let mem_tick_flag = mem_tick_enabled.clone();
        let mem_proxy = proxy.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(30));
            if !mem_tick_flag.load(Ordering::Relaxed) {
                continue;
            }
            if mem_proxy
                .send_event(IpcEvent::Internal(json!({ "op": "__mem_tick" })))
                .is_err()
            {
                break;
            }
        });

        // Evita il timeout WPAD auto-proxy (500–2500ms) su reti domestiche senza proxy manuale/PAC.
        let no_proxy = if has_windows_manual_proxy() {
            ""
        } else {
            " --no-proxy-server"
        };
        let browser_args_main = format!("{BROWSER_ARGS_BASE}{no_proxy}");
        let browser_args_tcp = format!("{BROWSER_ARGS_BASE} --disable-quic{no_proxy}");

        // Carica l'eventuale immagine personalizzata della Nuova Scheda (<= 2 MB, WebP valido).
        let initial_custom_bg = fs::read(data_root.join("custom_bg.webp"))
            .ok()
            .filter(|b| is_valid_webp(b) && b.len() <= MAX_CUSTOM_BG_BYTES);

        Self {
            window: None,
            chrome: None,
            chrome_visible: true,
            last_chrome_rect: (0, 0, 0, 0),
            overlay_window: None,
            overlay_webview: None,
            overlay_mode: 0,
            overlay_perm_seq: None,
            overlay_perm_got_focus: false,
            overlay_mode_atomic: Arc::new(AtomicU8::new(0)),
            overlay_ready: false,
            overlay_suspended: false,
            overlay_suspend_pending: false,
            overlay_pending: None,
            overlay_size: (380, 68),
            overlay_anchor: None,
            overlay_tone: "moon".to_string(),
            overlay_theme_dirty: false,
            overlay_shown_at: Instant::now(),
            tabs: HashMap::new(),
            active_tab: 0,
            panel_visible: false,
            panel_preview_seq: 0,
            panel_pending_seq: None,
            tab_preview_mem: Arc::new(Mutex::new(None)),
            hintbox_open: false,
            occluded: false,
            last_sent_occluded: false,
            last_sent_focused: true,
            last_nav_action: Instant::now()
                .checked_sub(Duration::from_secs(1))
                .unwrap_or_else(Instant::now),
            fullscreen_tab: None,
            #[cfg(not(target_os = "windows"))]
            was_maximized_before_fs: false,
            only_https: Arc::new(AtomicBool::new(true)),
            protection_level: Arc::new(AtomicU8::new(1)),
            block_scripts: false,
            memory_mode: 1,
            mem_tick_enabled,
            trim_gen: Arc::new(AtomicU64::new(1)),
            last_normal_rect: None,
            shield: shield::ShieldEngine::new(&app_config),
            app_config,
            ui_dir,
            browser_args_main,
            browser_args_tcp,
            extensions_loaded: false,
            normal_env: None,
            normal_ctx: Some(WebContext::new(Some(data_root.join("Main")))),
            compat_ctx: Some(WebContext::new(Some(data_root.join("CompatTcp")))),
            extensions_dir,
            data_root: data_root.clone(),
            proxy,
            perm_seq: Arc::new(AtomicU64::new(1)),
            dl_seq: Arc::new(AtomicU64::new(1)),
            downloads: Arc::new(Mutex::new(Vec::new())),
            fav_cache: Arc::new(favicon_cache::FaviconCache::load(data_root)),
            volatile_history: Arc::new(AtomicBool::new(false)),
            shutting_down: Arc::new(AtomicBool::new(false)),
            shutdown_session_buf: Arc::new(Mutex::new(Vec::new())),
            custom_bg_mem: Arc::new(Mutex::new(initial_custom_bg)),
            ui_ready: false,
            window_shown: false,
            saved_maximized: false,
            pending_launch_urls: initial_url.into_iter().collect(),
            verified_update: None,
        }
    }

    fn base_bg_rgba(&self) -> (u8, u8, u8, u8) {
        if self.app_config.oled_black {
            (0, 0, 0, 255)
        } else {
            (9, 9, 11, 255)
        }
    }

    fn send_json(&self, value: Value) {
        if let Some(chrome) = &self.chrome {
            let serialized = serde_json::to_string(&value).unwrap_or_else(|_| "{}".to_string());
            let script = format!(
                "window.dispatchEvent(new CustomEvent('kase-msg',{{detail:{serialized}}}));"
            );
            let _ = chrome.evaluate_script(&script);
        }
    }

    fn send_overlay_json(&mut self, value: Value) {
        if !self.overlay_ready {
            self.overlay_pending = Some(value);
            return;
        }
        if let Some(ov) = &self.overlay_webview {
            let serialized = serde_json::to_string(&value).unwrap_or_else(|_| "{}".to_string());
            let script = format!(
                "window.dispatchEvent(new CustomEvent('kase-overlay',{{detail:{serialized}}}));"
            );
            let _ = ov.evaluate_script(&script);
        }
    }

    fn position_overlay(&self, show_now: bool) {
        let (Some(main_w), Some(ov_w), Some(ov_wv)) =
            (&self.window, &self.overlay_window, &self.overlay_webview)
        else {
            return;
        };
        let main_size = main_w.inner_size();
        if main_size.width < 320
            || main_size.height < 240
            || self.occluded
            || self.overlay_mode == 0
        {
            let _ = ov_wv.set_visible(false);
            hide_window_native(ov_w);
            return;
        }
        let scale = main_w.scale_factor();
        let Ok(main_pos) = main_w.inner_position() else {
            return;
        };
        let shadow_pad = (14.0 * scale).round() as i32;
        let (x, y, w, h) = if self.overlay_mode == 3 {
            if let Some((ax, ay, aw)) = self.overlay_anchor {
                let min_w = (220.0 * scale).round() as i32;
                let max_w = (main_size.width as i32 - (16.0 * scale).round() as i32).max(min_w);
                let w = ((aw as f64) * scale).round() as i32 + shadow_pad * 2;
                let w = w.clamp(min_w, max_w);
                let top_px = ((ay as f64) * scale).round() as i32;
                let min_h = (64.0 * scale).round() as i32;
                let max_h = (main_size.height as i32 - top_px - (12.0 * scale).round() as i32)
                    .max((80.0 * scale).round() as i32)
                    .max(min_h);
                let h = ((self.overlay_size.1 as f64) * scale).round() as i32;
                let h = h.clamp(min_h, max_h);
                let x = main_pos.x + ((ax as f64) * scale).round() as i32 - shadow_pad;
                let y = main_pos.y + top_px - shadow_pad;
                (x, y, w, h)
            } else {
                return;
            }
        } else if self.overlay_mode == 4 {
            let min_w = (120.0 * scale).round() as i32;
            let min_h = (28.0 * scale).round() as i32;
            let max_w = ((main_size.width as i32 * 62) / 100)
                .max(min_w)
                .min((main_size.width as i32 - (24.0 * scale).round() as i32).max(min_w));
            let max_h = (44.0 * scale).round() as i32;
            let w = ((self.overlay_size.0 as f64) * scale).round() as i32;
            let h = ((self.overlay_size.1 as f64) * scale).round() as i32;
            let w = w.clamp(min_w, max_w);
            let h = h.clamp(min_h, max_h);
            let x = main_pos.x + (8.0 * scale).round() as i32;
            let y = (main_pos.y + main_size.height as i32 - h - (4.0 * scale).round() as i32)
                .max(main_pos.y);
            (x, y, w, h)
        } else {
            let min_w = (180.0 * scale).round() as i32;
            let min_h = (52.0 * scale).round() as i32;
            let max_w = (main_size.width as i32 - (32.0 * scale).round() as i32).max(min_w);
            let max_h = (main_size.height as i32 - (48.0 * scale).round() as i32).max(min_h);
            let w = ((self.overlay_size.0 as f64) * scale).round() as i32;
            let h = ((self.overlay_size.1 as f64) * scale).round() as i32;
            let w = w.clamp(min_w, max_w);
            let h = h.clamp(min_h, max_h);
            let x = main_pos.x + (main_size.width as i32 - w) / 2;
            let bottom_margin = (28.0 * scale).round() as i32;
            let y = (main_pos.y + main_size.height as i32 - h - bottom_margin + shadow_pad)
                .max(main_pos.y);
            (x, y, w, h)
        };

        let _ = ov_wv.set_bounds(Rect {
            position: PhysicalPosition::new(0, 0).into(),
            size: PhysicalSize::new(w as u32, h as u32).into(),
        });
        place_overlay_native(main_w, ov_w, x, y, w, h, show_now);
        if show_now {
            let _ = ov_wv.set_visible(true);
        }
    }

    fn ensure_overlay_resumed(&mut self) {
        self.overlay_suspend_pending = false;
        if self.overlay_suspended {
            if let Some(ov) = &self.overlay_webview {
                unsafe {
                    if let Ok(w3) = ov.webview().cast::<ICoreWebView2_3>() {
                        let _ = w3.Resume();
                    }
                }
            }
            self.overlay_suspended = false;
        }
        if self.overlay_theme_dirty && self.overlay_ready {
            self.overlay_theme_dirty = false;
            let tone = self.overlay_tone.clone();
            let oled = self.app_config.oled_black;
            self.send_overlay_json(json!({ "op": "tone", "tone": tone }));
            self.send_overlay_json(json!({ "op": "oled", "oled": oled }));
        }
    }

    fn hide_overlay(&mut self) {
        let was_open = self.overlay_mode != 0;
        self.overlay_mode = 0;
        self.overlay_perm_seq = None;
        self.overlay_perm_got_focus = false;
        self.overlay_anchor = None;
        self.overlay_mode_atomic.store(0, Ordering::Relaxed);
        self.overlay_pending = None;
        if was_open && self.overlay_ready {
            if let Some(ov) = &self.overlay_webview {
                let _ = ov.evaluate_script(
                    "window.dispatchEvent(new CustomEvent('kase-overlay',{detail:{op:'hide'}}));",
                );
            }
        }
        if let Some(ov_wv) = &self.overlay_webview {
            let _ = ov_wv.set_visible(false);
        }
        if let Some(ov_w) = &self.overlay_window {
            hide_window_native(ov_w);
        }
        if was_open && self.overlay_ready && !self.overlay_suspended && !self.overlay_suspend_pending {
            if let Some(ov_wv) = &self.overlay_webview {
                let p_sus = self.proxy.clone();
                let initiated = unsafe {
                    ov_wv
                        .webview()
                        .cast::<ICoreWebView2_3>()
                        .and_then(|w3| {
                            let h = TrySuspendCompletedHandler::create(Box::new(
                                move |err, is_ok| {
                                    let _ = p_sus.send_event(IpcEvent::Internal(json!({
                                        "op": "__overlay_suspend_done",
                                        "ok": err.is_ok() && is_ok
                                    })));
                                    Ok(())
                                },
                            ));
                            w3.TrySuspend(&h)
                        })
                        .is_ok()
                };
                if initiated {
                    self.overlay_suspend_pending = true;
                }
            }
        }
    }

    fn dismiss_overlay_perm(&mut self, restore_focus: bool) {
        if let Some(seq) = self.overlay_perm_seq.take() {
            self.hide_overlay();
            self.send_json(json!({
                "op": "overlay-perm-answer",
                "seq": seq,
                "allow": false,
                "keep": false
            }));
            if restore_focus {
                self.focus_active_surface();
            }
        }
    }

    fn show_overlay_status(&mut self, text: &str) {
        if self.overlay_mode == 1
            || self.overlay_mode == 2
            || self.overlay_mode == 3
            || self.panel_visible
            || self.panel_pending_seq.is_some()
            || self.hintbox_open
            || self.fullscreen_tab.is_some()
        {
            return;
        }
        let trimmed = text.trim();
        if trimmed.is_empty() {
            if self.overlay_mode == 4 {
                self.hide_overlay();
            }
            return;
        }
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        let scale = main_w.scale_factor();
        if sz.width < 320 || sz.height < 240 || self.occluded || !self.last_sent_focused {
            return;
        }
        self.ensure_overlay_resumed();
        let was_status = self.overlay_mode == 4;
        self.overlay_mode = 4;
        self.overlay_perm_seq = None;
        self.overlay_perm_got_focus = false;
        self.overlay_anchor = None;
        self.overlay_mode_atomic.store(4, Ordering::Relaxed);
        let clipped: String = trimmed.chars().take(240).collect();
        let max_est = ((sz.width as f64 / scale) * 0.60).round() as u32;
        let est_w = (clipped.chars().count() as u32 * 7 + 34)
            .clamp(120, max_est.max(180));
        self.overlay_size = (est_w, 34);
        if !was_status {
            if let Some(ov_w) = &self.overlay_window {
                configure_overlay_exstyle(ov_w, true, true);
            }
            if self.overlay_ready {
                self.position_overlay(true);
            }
        } else if self.overlay_ready {
            self.position_overlay(false);
        }
        self.send_overlay_json(json!({
            "op": "status",
            "text": clipped
        }));
    }

    fn show_overlay_toast(&mut self, text: &str) {
        // La pillola permessi e i suggerimenti URL attivi non vengono sovrascritti dai Toast.
        if self.overlay_mode == 2 || self.overlay_mode == 3 {
            return;
        }
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        if sz.width == 0 || sz.height == 0 || self.occluded || !self.last_sent_focused {
            return;
        }
        self.ensure_overlay_resumed();
        let was_other = self.overlay_mode != 0 && self.overlay_mode != 1;
        self.overlay_mode = 1;
        self.overlay_perm_seq = None;
        self.overlay_perm_got_focus = false;
        self.overlay_anchor = None;
        self.overlay_mode_atomic.store(1, Ordering::Relaxed);
        // Dimensione iniziale stimata, raffinata subito da overlay-resize.
        let est_w = (text.chars().count() as u32 * 8 + 76).clamp(180, 480);
        self.overlay_size = (est_w, 68);
        if let Some(ov_w) = &self.overlay_window {
            configure_overlay_exstyle(ov_w, true, true);
        }
        let msg = json!({
            "op": "toast",
            "text": text
        });
        if was_other {
            self.send_overlay_json(msg);
            if self.overlay_ready {
                self.position_overlay(true);
            }
        } else {
            if self.overlay_ready {
                self.position_overlay(true);
            }
            self.send_overlay_json(msg);
        }
    }

    fn show_overlay_suggest(&mut self, left: i32, top: i32, width: u32, payload: Value) {
        if self.overlay_mode == 2 || self.fullscreen_tab.is_some() {
            return;
        }
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        if sz.width == 0 || sz.height == 0 || self.occluded || !self.last_sent_focused {
            return;
        }
        self.ensure_overlay_resumed();
        let was_suggest = self.overlay_mode == 3;
        let was_other = self.overlay_mode != 0 && !was_suggest;
        let new_anchor = Some((left, top, width));
        let anchor_changed = self.overlay_anchor != new_anchor;
        self.overlay_mode = 3;
        self.overlay_perm_seq = None;
        self.overlay_perm_got_focus = false;
        self.overlay_mode_atomic.store(3, Ordering::Relaxed);
        self.overlay_anchor = new_anchor;
        self.overlay_shown_at = Instant::now();
        if was_other {
            self.send_overlay_json(payload);
            self.overlay_size = (width.max(240) + 28, 220);
            if let Some(ov_w) = &self.overlay_window {
                configure_overlay_exstyle(ov_w, true, false);
            }
            if self.overlay_ready {
                self.position_overlay(true);
            }
        } else if !was_suggest {
            self.overlay_size = (width.max(240) + 28, 220);
            if let Some(ov_w) = &self.overlay_window {
                configure_overlay_exstyle(ov_w, true, false);
            }
            if self.overlay_ready {
                self.position_overlay(true);
            }
            self.send_overlay_json(payload);
        } else {
            if anchor_changed && self.overlay_ready {
                self.position_overlay(false);
            }
            self.send_overlay_json(payload);
        }
    }

    fn show_overlay_perm(&mut self, payload: Value) {
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        if sz.width == 0 || sz.height == 0 || self.occluded || !self.last_sent_focused {
            if let Some(seq) = payload.get("seq").and_then(|x| x.as_u64()) {
                self.send_json(json!({
                    "op": "overlay-perm-answer",
                    "seq": seq,
                    "allow": false,
                    "keep": false
                }));
            }
            return;
        }
        if self.overlay_perm_seq.is_some() {
            self.dismiss_overlay_perm(false);
        }
        let seq = payload.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
        self.ensure_overlay_resumed();
        self.overlay_mode = 2;
        self.overlay_perm_seq = Some(seq);
        self.overlay_perm_got_focus = false;
        self.overlay_anchor = None;
        self.overlay_mode_atomic.store(2, Ordering::Relaxed);
        self.overlay_shown_at = Instant::now();
        self.overlay_size = (560, 76);
        if let Some(ov_w) = &self.overlay_window {
            configure_overlay_exstyle(ov_w, false, false);
        }
        if self.overlay_ready {
            self.position_overlay(true);
        }
        self.send_overlay_json(payload);
        if self.overlay_ready {
            if let Some(ov_w) = &self.overlay_window {
                ov_w.focus_window();
            }
            if let Some(ov_wv) = &self.overlay_webview {
                let _ = ov_wv.focus();
            }
        }
    }

    fn handle_overlay_msg(&mut self, raw: String) {
        if raw.len() > 65_536 {
            return;
        }
        let Ok(v) = serde_json::from_str::<Value>(&raw) else {
            return;
        };
        let Some(cmd) = v.get("cmd").and_then(|x| x.as_str()) else {
            return;
        };
        match cmd {
            "overlay-ready" => {
                self.overlay_ready = true;
                if self.overlay_mode != 0 {
                    self.ensure_overlay_resumed();
                }
                let tone = self.overlay_tone.clone();
                let oled = self.app_config.oled_black;
                self.send_overlay_json(json!({ "op": "tone", "tone": tone }));
                self.send_overlay_json(json!({ "op": "oled", "oled": oled }));
                if let Some(pending) = self.overlay_pending.take() {
                    self.send_overlay_json(pending);
                }
                if self.overlay_mode != 0 {
                    self.position_overlay(true);
                    if self.overlay_mode == 2 {
                        if let Some(ov_w) = &self.overlay_window {
                            ov_w.focus_window();
                        }
                        if let Some(ov_wv) = &self.overlay_webview {
                            let _ = ov_wv.focus();
                        }
                    }
                }
            }
            "overlay-resize" => {
                if self.overlay_mode != 0 {
                    let w = v.get("w").and_then(|x| x.as_u64()).unwrap_or(320) as u32;
                    let h = v.get("h").and_then(|x| x.as_u64()).unwrap_or(68) as u32;
                    let max_h = if self.overlay_mode == 3 {
                        520
                    } else if self.overlay_mode == 4 {
                        44
                    } else {
                        160
                    };
                    let min_w = if self.overlay_mode == 4 { 120 } else { 160 };
                    let min_h = if self.overlay_mode == 4 { 28 } else { 52 };
                    let next = (w.clamp(min_w, 1100), h.clamp(min_h, max_h));
                    if next != self.overlay_size {
                        self.overlay_size = next;
                        self.position_overlay(false);
                    }
                }
            }
            "overlay-toast-done" => {
                if self.overlay_mode == 1 {
                    self.hide_overlay();
                }
            }
            "overlay-suggest-action" => {
                let index = v.get("index").and_then(|x| x.as_u64()).unwrap_or(0);
                let action = v.get("action").and_then(|x| x.as_str()).unwrap_or("open");
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                if action == "open" && self.overlay_mode == 3 {
                    self.hide_overlay();
                }
                self.send_json(json!({
                    "op": "overlay-suggest-action",
                    "index": index,
                    "action": action,
                    "seq": seq
                }));
            }
            "overlay-perm-answer" => {
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                let allow = v.get("allow").and_then(|x| x.as_bool()).unwrap_or(false);
                let keep = v.get("keep").and_then(|x| x.as_bool()).unwrap_or(false);
                if self.overlay_perm_seq == Some(seq) {
                    self.hide_overlay();
                }
                self.send_json(json!({
                    "op": "overlay-perm-answer",
                    "seq": seq,
                    "allow": allow,
                    "keep": keep
                }));
                self.focus_active_surface();
            }
            _ => {}
        }
    }

    fn resize_insets(&self) -> (i32, i32) {
        let Some(window) = &self.window else {
            return (0, 0);
        };
        if self.fullscreen_tab.is_some() || window.is_maximized() {
            return (0, 0);
        }
        let s = window.scale_factor();
        let side = (3.0 * s).round().max(3.0) as i32;
        let top = (4.0 * s).round().max(4.0) as i32;
        (side, top)
    }

    fn tab_bounds(&self) -> Rect {
        let Some(window) = &self.window else {
            return Rect::default();
        };
        let scale = window.scale_factor();
        let size = window.inner_size();
        if self.fullscreen_tab.is_some() {
            let (fw, fh) = win_util::get_fullscreen_size().unwrap_or((size.width, size.height));
            return Rect {
                position: PhysicalPosition::new(0, 0).into(),
                size: PhysicalSize::new(fw, fh).into(),
            };
        }
        let (side, top_in) = self.resize_insets();
        let top = top_in + (TOOLBAR_HEIGHT * scale).round() as i32;
        let width = size.width.saturating_sub((side * 2) as u32);
        let height = (size.height as i32 - top - side).max(0) as u32;
        Rect {
            position: PhysicalPosition::new(side, top).into(),
            size: PhysicalSize::new(width, height).into(),
        }
    }

    fn schedule_memory_trim(&self) {
        let gen = self.trim_gen.fetch_add(1, Ordering::AcqRel).wrapping_add(1);
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(12));
            let _ = proxy.send_event(IpcEvent::Internal(json!({
                "op": "__trim_due",
                "gen": gen
            })));
        });
    }

    fn cancel_memory_trim(&self) {
        self.trim_gen.fetch_add(1, Ordering::AcqRel);
    }

    fn has_active_download_for(&self, tab_id: Option<u64>) -> bool {
        let Ok(list) = self.downloads.lock() else {
            return false;
        };
        list.iter().any(|x| {
            x.state == 0
                && match tab_id {
                    Some(tid) => x.scope == 0 || x.scope == tid,
                    None => true,
                }
        })
    }

    fn is_tab_playing_audio(tab: &TabView) -> bool {
        unsafe {
            tab.webview
                .webview()
                .cast::<ICoreWebView2_8>()
                .and_then(|w8| {
                    let mut playing = windows::core::BOOL(0);
                    w8.IsDocumentPlayingAudio(&mut playing)?;
                    Ok(playing.as_bool())
                })
                .unwrap_or(false)
        }
    }

    fn update_layout(&mut self, mark_inactive_dirty: bool) {
        let Some(window) = &self.window else {
            return;
        };
        let size = window.inner_size();
        let is_minimized =
            window.is_minimized().unwrap_or(false) || size.width < 320 || size.height < 240;
        let was_hidden = self.last_sent_occluded;
        let hidden_win = is_minimized || self.occluded;
        if hidden_win != self.last_sent_occluded {
            self.last_sent_occluded = hidden_win;
            self.send_json(json!({ "op": "window-occluded", "occluded": hidden_win }));
            if hidden_win {
                if let Some(tab) = self.tabs.get_mut(&self.active_tab) {
                    tab.last_active = Instant::now();
                }
                self.schedule_memory_trim();
            } else if self.last_sent_focused {
                self.cancel_memory_trim();
            }
        }
        // Mantieni `chrome` visibile (con bounds congelati) anche se minimizzato/occluso:
        // evita il flash e lo slittamento dal basso dello sfondo Home al ripristino da barra applicazioni.
        // `chrome` viene nascosto solo durante il fullscreen HTML5 di una scheda web.
        if let Some(chrome) = &self.chrome {
            let want_chrome = self.fullscreen_tab.is_none();
            if want_chrome != self.chrome_visible {
                let _ = chrome.set_visible(want_chrome);
                self.chrome_visible = want_chrome;
            }
            if want_chrome && !is_minimized {
                let (side, top_in) = self.resize_insets();
                let cw = size.width.saturating_sub((side * 2) as u32);
                let ch = (size.height as i32 - top_in - side).max(0) as u32;
                let rect = (side, top_in, cw, ch);
                if rect != self.last_chrome_rect {
                    let _ = chrome.set_bounds(Rect {
                        position: PhysicalPosition::new(side, top_in).into(),
                        size: PhysicalSize::new(cw, ch).into(),
                    });
                    self.last_chrome_rect = rect;
                }
            }
        }
        let bounds = self.tab_bounds();
        let show_active = !hidden_win
            && self.active_tab != 0
            && (self.fullscreen_tab.is_some() || (!self.panel_visible && !self.hintbox_open));

        for (&id, tab) in &mut self.tabs {
            let is_active = id == self.active_tab;
            if is_active {
                if show_active {
                    Self::resume_tab_if_needed(tab);
                }
                if !is_minimized && !hidden_win && (mark_inactive_dirty || tab.dirty_bounds || self.fullscreen_tab.is_some()) {
                    let _ = tab.webview.set_bounds(bounds);
                    tab.dirty_bounds = false;
                }
                if tab.visible != show_active {
                    let _ = tab.webview.set_visible(show_active);
                    tab.visible = show_active;
                }
            } else {
                if !is_minimized && mark_inactive_dirty {
                    tab.dirty_bounds = true;
                }
                if tab.visible {
                    let _ = tab.webview.set_visible(false);
                    tab.visible = false;
                }
            }
        }
        if hidden_win {
            if self.overlay_mode == 2 {
                self.dismiss_overlay_perm(false);
            } else if self.overlay_mode == 3 {
                self.hide_overlay();
                self.send_json(json!({ "op": "overlay-suggest-close" }));
            } else if self.overlay_mode != 0 {
                self.hide_overlay();
            }
        } else if self.overlay_mode != 0 {
            self.position_overlay(false);
        }
        if was_hidden && !hidden_win && self.last_sent_focused {
            if let Some(w) = &self.window {
                if is_window_itself_focused(w) {
                    self.focus_active_surface();
                }
            }
        }
    }

    fn notify_position_changed(&self) {
        if let Some(chrome) = &self.chrome {
            unsafe {
                let _ = chrome.controller().NotifyParentWindowPositionChanged();
            }
        }
        if let Some(tab) = self.tabs.get(&self.active_tab) {
            unsafe {
                let _ = tab.webview.controller().NotifyParentWindowPositionChanged();
            }
        }
        if self.overlay_mode != 0 {
            self.position_overlay(false);
        }
    }

    fn is_app_foreground(&self) -> bool {
        self.window
            .as_ref()
            .map(is_window_foreground)
            .unwrap_or(false)
            || self
                .overlay_window
                .as_ref()
                .map(is_window_foreground)
                .unwrap_or(false)
    }

    fn sync_foreground_focus(&mut self) {
        let app_focused = self.is_app_foreground();
        let became_focused = app_focused && !self.last_sent_focused;
        if app_focused != self.last_sent_focused {
            self.last_sent_focused = app_focused;
            self.send_json(json!({ "op": "window-focused", "focused": app_focused }));
            if !app_focused {
                self.schedule_memory_trim();
                if self.overlay_mode == 3 {
                    self.hide_overlay();
                    self.send_json(json!({ "op": "overlay-suggest-close" }));
                } else if self.overlay_mode == 4 {
                    self.hide_overlay();
                }
            } else if !self.last_sent_occluded {
                self.cancel_memory_trim();
            }
        }
        if became_focused && self.ui_ready {
            let (state, is_def) = default_browser_state();
            let autostart = get_autostart_enabled();
            self.send_json(json!({
                "op": "default-status",
                "state": state,
                "isDefaultBrowser": is_def
            }));
            self.send_json(json!({
                "op": "autostart-state",
                "enabled": autostart,
                "ok": true
            }));
        }
    }

    fn focus_active_surface(&self) {
        let show_active = !self.occluded
            && self.active_tab != 0
            && (self.fullscreen_tab.is_some() || (!self.panel_visible && !self.hintbox_open));
        if show_active {
            if let Some(tab) = self.tabs.get(&self.active_tab) {
                let _ = tab.webview.focus();
                return;
            }
        }
        if let Some(chrome) = &self.chrome {
            let _ = chrome.focus();
        }
    }

    fn resume_tab_if_needed(tab: &mut TabView) {
        tab.last_active = Instant::now();
        tab.suspend_pending = false;
        if tab.suspended {
            unsafe {
                if let Ok(w3) = tab.webview.webview().cast::<ICoreWebView2_3>() {
                    let _ = w3.Resume();
                }
            }
            tab.suspended = false;
        }
        if tab.low_memory {
            let _ = tab.webview.set_memory_usage_level(MemoryUsageLevel::Normal);
            tab.low_memory = false;
        }
    }

    fn activate_tab(&mut self, id: u64) {
        if self.fullscreen_tab.is_some() && self.fullscreen_tab != Some(id) {
            self.exit_fullscreen_if_active();
        }
        let prev_id = self.active_tab;
        if prev_id != id {
            if self.overlay_mode == 2 {
                self.dismiss_overlay_perm(false);
            } else if self.overlay_mode == 3 {
                self.hide_overlay();
                self.send_json(json!({ "op": "overlay-suggest-close" }));
            } else if self.overlay_mode == 4 {
                self.hide_overlay();
            }
        }
        if prev_id != 0 && prev_id != id {
            if let Some(prev) = self.tabs.get_mut(&prev_id) {
                prev.last_active = Instant::now();
            }
        }
        self.active_tab = id;
        let bounds = self.tab_bounds();
        if let Some(tab) = self.tabs.get_mut(&id) {
            Self::resume_tab_if_needed(tab);
            if tab.dirty_bounds {
                let _ = tab.webview.set_bounds(bounds);
                tab.dirty_bounds = false;
            }
        }
        self.update_layout(false);
        self.send_download_badge();
        self.focus_active_surface();
    }

    fn is_allowed_web_url(url: &str) -> bool {
        let low = url.trim().to_ascii_lowercase();
        low.starts_with("https://")
            || low.starts_with("http://")
            || low.starts_with("chrome-extension://")
    }

    fn is_internal_subnav_url(url: &str) -> bool {
        let low = url.trim().to_ascii_lowercase();
        low.starts_with("about:blank")
            || low == "about:srcdoc"
            || low.starts_with("blob:")
            || low.starts_with("data:")
    }

    fn is_loopback_http(url: &str) -> bool {
        let low = url.trim().to_ascii_lowercase();
        if !low.starts_with("http://") {
            return false;
        }
        let Some(host) = shield::extract_host(&low) else {
            return false;
        };
        matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]")
    }

    fn is_oauth_popup_url(url: &str) -> bool {
        let low = url.trim().to_ascii_lowercase();
        if low == "about:blank" {
            return true;
        }
        let Some(rest) = low.strip_prefix("https://") else {
            return false;
        };
        let Some(host) = shield::extract_host(&low) else {
            return false;
        };
        let path = match rest.find('/') {
            Some(idx) => {
                let after = &rest[idx..];
                after.split(['?', '#']).next().unwrap_or(after)
            }
            None => "/",
        };
        matches!(
            host.as_str(),
            "accounts.google.com"
                | "accounts.youtube.com"
                | "login.live.com"
                | "login.microsoftonline.com"
                | "appleid.apple.com"
                | "id.twitch.tv"
                | "login.yahoo.com"
                | "accounts.spotify.com"
                | "auth0.com"
                | "okta.com"
        ) || host.ends_with(".auth0.com")
            || host.ends_with(".okta.com")
            || (host == "github.com"
                && (path.starts_with("/login") || path.starts_with("/sessions/")))
            || (host == "discord.com"
                && (path.starts_with("/oauth2/") || path.starts_with("/login")))
            || ((host == "facebook.com"
                || host == "www.facebook.com"
                || host == "m.facebook.com")
                && (path.starts_with("/login") || path.starts_with("/v")))
            || (host == "steamcommunity.com" && path.starts_with("/openid/"))
    }

    fn is_http_scheme(url: &str) -> bool {
        url.trim().to_ascii_lowercase().starts_with("http://")
    }

    fn send_tab_state(&mut self, id: u64, event: i8, refresh_nav: bool) {
        let msg = if let Some(tab) = self.tabs.get_mut(&id) {
            if refresh_nav {
                let (b, n) = tab_nav_state(&tab.webview);
                tab.can_back = b;
                tab.can_next = n;
            }
            Some(json!({
                "op": "state",
                "id": id,
                "url": tab.url,
                "title": tab.title,
                "back": tab.can_back,
                "next": tab.can_next,
                "busy": tab.busy,
                "event": event
            }))
        } else {
            None
        };
        if let Some(m) = msg {
            self.send_json(m);
        }
    }

    fn open_or_navigate_tab(
        &mut self,
        id: u64,
        url: String,
        private: bool,
        compat_tcp: bool,
        background: bool,
    ) {
        if !Self::is_allowed_web_url(&url) {
            self.send_json(json!({ "op": "error", "id": id }));
            return;
        }
        let url = self.shield.strip_url_if_enabled(&url).unwrap_or(url);
        if self.only_https.load(Ordering::Relaxed)
            && Self::is_http_scheme(&url)
            && !Self::is_loopback_http(&url)
        {
            self.send_json(json!({ "op": "blocked", "id": id, "url": url }));
            return;
        }

        // Ricrea il WebView2 se cambia profilo (`private` / `compat_tcp`) su un `id` riutilizzato.
        let need_recreate = self
            .tabs
            .get(&id)
            .map(|t| t.private != private || t.compat_tcp != compat_tcp)
            .unwrap_or(false);
        if need_recreate {
            if self.fullscreen_tab == Some(id) {
                self.exit_fullscreen_if_active();
            }
            drain_pending_perms(Some(id));
            self.tabs.remove(&id);
            self.shield.remove_tab(id);
        }

        if self.tabs.contains_key(&id) {
            if !background {
                self.activate_tab(id);
            }
            self.shield.set_tab_url(id, &url);
            if let Some(existing) = self.tabs.get_mut(&id) {
                if extract_origin(&existing.url) != extract_origin(&url) {
                    existing.has_media_grant = false;
                }
                existing.url = url.clone();
                existing.busy = true;
                let _ = existing.webview.load_url(&url);
            }
            self.send_tab_state(id, 0, true);
            self.send_shield_stats(id);
            return;
        }

        if self.window.is_none() {
            return;
        }
        let bounds = self.tab_bounds();
        let proxy_title = self.proxy.clone();
        let proxy_nav = self.proxy.clone();
        let proxy_popup = self.proxy.clone();
        let proxy_dl_start = self.proxy.clone();
        let proxy_dl_done = self.proxy.clone();
        let only_https_nav = self.only_https.clone();
        let only_https_popup = self.only_https.clone();
        let protect_popup = self.protection_level.clone();
        let protect_dl = self.protection_level.clone();
        let shield_popup = self.shield.clone();
        let dl_seq = self.dl_seq.clone();
        let downloads_start = self.downloads.clone();
        let downloads_done = self.downloads.clone();
        let dl_scope = if private || compat_tcp { id } else { 0 };
        let initial_url = url.clone();
        let bg_rgba = self.base_bg_rgba();

        let Some(window) = self.window.as_ref() else {
            return;
        };
        // Condivide lo stesso ICoreWebView2Environment (Main) per schede normali e private (SetIsInPrivateModeEnabled),
        // così esiste un solo WebView2 Manager e zero processi duplicati.
        let reuse_env = if !compat_tcp {
            self.normal_env.clone()
        } else {
            None
        };
        let ctx = if compat_tcp {
            self.compat_ctx.as_mut()
        } else {
            self.normal_ctx.as_mut()
        };

        let mut builder = if let Some(env) = reuse_env {
            WebViewBuilder::new().with_environment(env)
        } else if let Some(c) = ctx {
            WebViewBuilder::new_with_web_context(c)
        } else {
            WebViewBuilder::new()
        };

        let browser_args = if compat_tcp {
            self.browser_args_tcp.as_str()
        } else {
            self.browser_args_main.as_str()
        };

        let enable_ext = !private && !compat_tcp;
        let load_ext_now = enable_ext && !self.extensions_loaded && self.extensions_dir.is_dir();
        let ext_dir = self.extensions_dir.clone();

        let shield_nav = self.shield.clone();
        builder = builder
            .with_bounds(bounds)
            .with_visible(!background)
            .with_background_color(bg_rgba)
            .with_additional_browser_args(browser_args)
            .with_browser_extensions_enabled(enable_ext)
            .with_devtools(true)
            .with_hotkeys_zoom(true)
            .with_url(&url)
            .with_incognito(private || compat_tcp)
            .with_document_title_changed_handler(move |title| {
                let _ = proxy_title.send_event(IpcEvent::Internal(json!({
                    "op": "__title",
                    "id": id,
                    "title": title
                })));
            })
            .with_navigation_handler(move |target| {
                if Self::is_internal_subnav_url(&target) {
                    return true;
                }
                if !Self::is_allowed_web_url(&target) {
                    return false;
                }
                if only_https_nav.load(Ordering::Relaxed)
                    && Self::is_http_scheme(&target)
                    && !Self::is_loopback_http(&target)
                {
                    let _ = proxy_nav.send_event(IpcEvent::Internal(json!({
                        "op": "__blocked",
                        "id": id,
                        "url": target
                    })));
                    return false;
                }
                if shield_nav.should_block_redirect(id, &target) {
                    let (tab_c, tot_c, _) = shield_nav.record_block(id);
                    let _ = proxy_nav.send_event(IpcEvent::Internal(json!({
                        "op": "__shield_block",
                        "id": id,
                        "tabCount": tab_c,
                        "total": tot_c
                    })));
                    return false;
                }
                let _ = proxy_nav.send_event(IpcEvent::Internal(json!({
                    "op": "__nav",
                    "id": id,
                    "url": target
                })));
                true
            })
            .with_new_window_req_handler(move |target, features| {
                if protect_popup.load(Ordering::Relaxed) >= 2 {
                    return wry::NewWindowResponse::Deny;
                }
                if only_https_popup.load(Ordering::Relaxed)
                    && Self::is_http_scheme(&target)
                    && !Self::is_loopback_http(&target)
                {
                    let _ = proxy_popup.send_event(IpcEvent::Internal(json!({
                        "op": "__blocked",
                        "id": id,
                        "url": target
                    })));
                    return wry::NewWindowResponse::Deny;
                }
                let is_js_popup = features.size.is_some() || features.position.is_some();
                if !target.trim().is_empty()
                    && !Self::is_oauth_popup_url(&target)
                    && shield_popup.should_block_popup(id, &target, is_js_popup)
                {
                    let (tab_c, tot_c, _) = shield_popup.record_block(id);
                    let _ = proxy_popup.send_event(IpcEvent::Internal(json!({
                        "op": "__shield_block",
                        "id": id,
                        "tabCount": tab_c,
                        "total": tot_c
                    })));
                    return wry::NewWindowResponse::Deny;
                }
                // Consenti popup nativi OAuth/2FA (preserva window.opener e profilo) per target vuoto,
                // endpoint OAuth noti o popup JS espliciti con dimensioni/posizione (non <a target="_blank">).
                if target.trim().is_empty() || Self::is_oauth_popup_url(&target) || is_js_popup {
                    return wry::NewWindowResponse::Allow;
                }
                if !Self::is_allowed_web_url(&target) {
                    return wry::NewWindowResponse::Deny;
                }
                let _ = proxy_popup.send_event(IpcEvent::Internal(json!({
                    "op": "__popup",
                    "id": id,
                    "url": target
                })));
                wry::NewWindowResponse::Deny
            })
            .with_download_started_handler(move |dl_url, dest_path| {
                if protect_dl.load(Ordering::Relaxed) >= 2 {
                    let _ = proxy_dl_start.send_event(IpcEvent::Internal(json!({
                        "op": "__dl_blocked"
                    })));
                    return false;
                }
                let target_dir = downloads_dir();
                let _ = fs::create_dir_all(&target_dir);
                let filename = dest_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| {
                        dl_url
                            .rsplit('/')
                            .next()
                            .unwrap_or("download")
                            .split('?')
                            .next()
                            .unwrap_or("download")
                            .to_string()
                    });
                let safe_name = sanitize_filename(&filename);
                let dl_id = dl_seq.fetch_add(1, Ordering::Relaxed);
                let chosen = if let Ok(mut list) = downloads_start.lock() {
                    let (path, unique_name) = unique_download_path(&target_dir, &safe_name, &list);
                    list.push(DownloadItem {
                        id: dl_id,
                        scope: dl_scope,
                        state: 0,
                        got: 0,
                        total: 0,
                        path: path.clone(),
                        name: unique_name,
                    });
                    if list.len() > 96 {
                        list.remove(0);
                    }
                    path
                } else {
                    let (path, _) = unique_download_path(&target_dir, &safe_name, &[]);
                    path
                };
                *dest_path = chosen;
                let _ = proxy_dl_start.send_event(IpcEvent::Internal(json!({
                    "op": "__dl_started"
                })));
                true
            })
            .with_download_completed_handler(move |_dl_url, saved_path, success| {
                if let Ok(mut list) = downloads_done.lock() {
                    if let Some(item) = list.iter_mut().rev().find(|x| {
                        x.scope == dl_scope
                            && x.state == 0
                            && saved_path
                                .as_ref()
                                .map(|p| p == &x.path)
                                .unwrap_or(true)
                    }) {
                        item.state = if success { 1 } else { 2 };
                        if let Some(p) = saved_path {
                            item.path = p.clone();
                            if let Ok(meta) = fs::metadata(&p) {
                                item.got = meta.len();
                                item.total = meta.len();
                            }
                        }
                    }
                }
                let _ = proxy_dl_done.send_event(IpcEvent::Internal(json!({ "op": "__dl_done" })));
            });

        if load_ext_now {
            builder = builder.with_extensions_path(ext_dir);
        }

        match builder.build_as_child(window) {
            Ok(webview) => {
                if !compat_tcp && !private && self.normal_env.is_none() {
                    self.normal_env = Some(webview.environment());
                }
                if load_ext_now {
                    self.extensions_loaded = true;
                }
                // Applica blocco JS iniziale e registra handler nativi WebView2 + KASE Shield.
                apply_script_setting(&webview, !self.block_scripts);
                self.shield.set_tab_url(id, &initial_url);
                let shield_script_id = Arc::new(Mutex::new(None));
                let proxy_shield = self.proxy.clone();
                let env_for_shield = self
                    .normal_env
                    .clone()
                    .or_else(|| Some(webview.environment()));
                let is_incognito = private || compat_tcp;
                shield::attach_tab_shield(
                    id,
                    is_incognito,
                    &webview.webview(),
                    env_for_shield,
                    self.shield.clone(),
                    shield_script_id.clone(),
                    move |tid, tab_c, tot_c| {
                        let _ = proxy_shield.send_event(IpcEvent::Internal(json!({
                            "op": "__shield_block",
                            "id": tid,
                            "tabCount": tab_c,
                            "total": tot_c
                        })));
                    },
                );
                attach_webview2_handlers(
                    id,
                    is_incognito,
                    &webview,
                    self.proxy.clone(),
                    self.only_https.clone(),
                    self.protection_level.clone(),
                    self.perm_seq.clone(),
                    self.overlay_mode_atomic.clone(),
                    self.shield.clone(),
                );
                if background {
                    let _ = webview.set_visible(false);
                }
                self.tabs.insert(
                    id,
                    TabView {
                        webview,
                        url: initial_url,
                        title: String::new(),
                        private,
                        compat_tcp,
                        pinned: false,
                        zoom: 1.0,
                        muted: false,
                        busy: true,
                        visible: !background,
                        can_back: false,
                        can_next: false,
                        dirty_bounds: false,
                        last_active: Instant::now(),
                        low_memory: false,
                        suspended: false,
                        suspend_pending: false,
                        has_media_grant: false,
                        shield_script_id,
                    },
                );
                if !background {
                    self.activate_tab(id);
                }
                self.send_tab_state(id, 0, true);
                self.send_shield_stats(id);
            }
            Err(_) => {
                self.send_json(json!({ "op": "error", "id": id }));
            }
        }
    }

    fn register_extension_live(&self, ext_dir: &Path) -> bool {
        if !ext_dir.is_dir() {
            return false;
        }
        // Registra l'estensione a caldo sul profilo principale se c'è già almeno una scheda aperta.
        if let Some(tab) = self.tabs.values().find(|t| !t.private && !t.compat_tcp) {
            unsafe {
                if let Ok(wv13) = tab.webview.webview().cast::<ICoreWebView2_13>() {
                    if let Ok(profile) = wv13.Profile() {
                        if let Ok(p7) = profile.cast::<ICoreWebView2Profile7>() {
                            let hs = HSTRING::from(ext_dir);
                            let handler =
                                ProfileAddBrowserExtensionCompletedHandler::create(Box::new(
                                    |_, _| Ok(()),
                                ));
                            return p7.AddBrowserExtension(&hs, &handler).is_ok();
                        }
                    }
                }
            }
        }
        false
    }

    fn sync_extension_live(&self, ext_id: &str, ext_name: &str, remove: bool, enable: bool) -> bool {
        let Some(tab) = self.tabs.values().find(|t| !t.private && !t.compat_tcp) else {
            return false;
        };
        let target_id = ext_id.to_string();
        let target_name = ext_name.to_string();
        unsafe {
            if let Ok(wv13) = tab.webview.webview().cast::<ICoreWebView2_13>() {
                if let Ok(profile) = wv13.Profile() {
                    if let Ok(p7) = profile.cast::<ICoreWebView2Profile7>() {
                        let handler = ProfileGetBrowserExtensionsCompletedHandler::create(
                            Box::new(move |err, list| {
                                if err.is_err() {
                                    return Ok(());
                                }
                                let Some(list) = list else {
                                    return Ok(());
                                };
                                let mut count = 0u32;
                                if list.Count(&mut count).is_err() {
                                    return Ok(());
                                }
                                for i in 0..count {
                                    if let Ok(ext) = list.GetValueAtIndex(i) {
                                        let mut id_p = windows::core::PWSTR::null();
                                        let mut name_p = windows::core::PWSTR::null();
                                        let id_s = if ext.Id(&mut id_p).is_ok() && !id_p.is_null() {
                                            take_pwstr(id_p)
                                        } else {
                                            String::new()
                                        };
                                        let name_s =
                                            if ext.Name(&mut name_p).is_ok() && !name_p.is_null() {
                                                take_pwstr(name_p)
                                            } else {
                                                String::new()
                                            };
                                        let matched = id_s.eq_ignore_ascii_case(&target_id)
                                            || (!target_name.is_empty()
                                                && name_s.eq_ignore_ascii_case(&target_name));
                                        if matched {
                                            if remove {
                                                let h =
                                                    BrowserExtensionRemoveCompletedHandler::create(
                                                        Box::new(|_| Ok(())),
                                                    );
                                                let _ = ext.Remove(&h);
                                            } else {
                                                let h =
                                                    BrowserExtensionEnableCompletedHandler::create(
                                                        Box::new(|_| Ok(())),
                                                    );
                                                let _ = ext.Enable(enable, &h);
                                            }
                                        }
                                    }
                                }
                                Ok(())
                            }),
                        );
                        return p7.GetBrowserExtensions(&handler).is_ok();
                    }
                }
            }
        }
        false
    }

    fn apply_scripts_all(&self) {
        let mut failed = false;
        for tab in self.tabs.values() {
            if !apply_script_setting(&tab.webview, !self.block_scripts) {
                failed = true;
            }
        }
        if failed {
            self.send_json(json!({ "op": "script-error" }));
        }
    }

    fn exit_fullscreen_if_active(&mut self) {
        if let Some(fs_id) = self.fullscreen_tab.take() {
            if let Some(tab) = self.tabs.get(&fs_id) {
                let _ = tab.webview.evaluate_script(
                    "if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});",
                );
            }
            if let Some(w) = &self.window {
                #[cfg(target_os = "windows")]
                if let Some(raw) = get_window_hwnd(w) {
                    let _ = win_util::set_fullscreen_frame(raw as *mut core::ffi::c_void, false);
                }
                #[cfg(not(target_os = "windows"))]
                {
                    w.set_fullscreen(None);
                    if self.was_maximized_before_fs {
                        w.set_maximized(true);
                    }
                }
            }
            self.update_layout(true);
        }
    }

    fn send_shield_stats(&self, tab_id: u64) {
        let count = self.shield.tab_blocked(tab_id);
        let total = self.shield.total_blocked();
        self.send_json(json!({
            "op": "shield-stats",
            "id": tab_id,
            "count": count,
            "total": total
        }));
    }

    fn send_shield_sync(&self) {
        let snap = self.shield.snapshot();
        let total = self.shield.total_blocked();
        self.send_json(json!({
            "op": "shield-sync",
            "shield": snap.to_json(total)
        }));
    }

    fn refresh_all_tab_shield_scripts(&self) {
        for (&tid, tab) in &self.tabs {
            shield::update_tab_document_script(
                tid,
                tab.private,
                &tab.webview.webview(),
                &tab.shield_script_id,
                &self.shield,
            );
        }
    }

    fn is_sleep_excluded(&self, url: &str) -> bool {
        if self.app_config.sleep_exceptions.is_empty() {
            return false;
        }
        let Some(host) = shield::extract_host(url) else {
            return false;
        };
        let norm = host.strip_prefix("www.").unwrap_or(&host);
        self.app_config
            .sleep_exceptions
            .iter()
            .any(|ex| norm == ex || norm.ends_with(&format!(".{ex}")))
    }

    fn clean_temp_caches_on_exit(&self) {
        // Pulizia mirata delle sole cache volatili (preserva cookie, sessioni, localStorage ed estensioni).
        let eb = self.data_root.join("Main").join("EBWebView");
        for rel in [
            "Default\\Code Cache",
            "Default\\GPUCache",
            "Default\\DawnGraphiteCache",
            "Default\\DawnWebGPUCache",
            "GrShaderCache",
            "ShaderCache",
            "Crashpad\\reports",
        ] {
            let p = eb.join(rel);
            if p.is_dir() {
                let _ = fs::remove_dir_all(&p);
            }
        }
    }

    fn wipe_temp_profiles(&mut self) {
        self.compat_ctx = None;
        let _ = fs::remove_dir_all(self.data_root.join("Private"));
        let _ = fs::remove_dir_all(self.data_root.join("CompatTcp"));
    }

    fn reveal_main_window(&mut self) {
        if self.window_shown {
            return;
        }
        self.window_shown = true;
        if let Some(w) = &self.window {
            let hwnd_opt = get_window_hwnd(w);
            if self.saved_maximized {
                if let Some(h) = hwnd_opt {
                    win_util::set_window_cloaked(h, true);
                }
                w.set_maximized(true);
                w.set_visible(true);
                if let Some(h) = hwnd_opt {
                    win_util::set_window_cloaked(h, false);
                }
            } else {
                w.set_visible(true);
            }
            w.focus_window();
        }
        self.update_layout(true);
    }

    fn shutdown(&mut self, event_loop: &ActiveEventLoop) {
        self.shutting_down.store(true, Ordering::Relaxed);
        let is_volatile = self.volatile_history.load(Ordering::Relaxed);
        if !is_volatile {
            for (&tid, tab) in &self.tabs {
                if !tab.private {
                    let wv: ICoreWebView2 = tab.webview.webview();
                    request_tab_favicon(
                        tid,
                        false,
                        &wv,
                        self.proxy.clone(),
                        Some(self.fav_cache.clone()),
                    );
                }
            }
        }
        let mut browser_pid: u32 = 0;
        if let Some(chrome) = &self.chrome {
            unsafe {
                let _ = chrome.webview().BrowserProcessId(&mut browser_pid);
            }
            let _ = chrome.evaluate_script(
                "window.__kaseFlushSession && window.__kaseFlushSession(false);",
            );
            win_util::pump_win32_messages();
            std::thread::sleep(Duration::from_millis(60));
            win_util::pump_win32_messages();
        } else if !is_volatile {
            win_util::pump_win32_messages();
            std::thread::sleep(Duration::from_millis(40));
            win_util::pump_win32_messages();
        }
        let flushed_sessions: Vec<String> = self
            .shutdown_session_buf
            .lock()
            .map(|mut q| std::mem::take(&mut *q))
            .unwrap_or_default();
        for raw in flushed_sessions {
            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                apply_session_save(&self.data_root, is_volatile, &v);
            }
        }
        self.app_config.shield_total_blocked = self.shield.total_blocked();
        let _ = config::save_config(&self.data_root, &self.app_config);
        if !is_volatile {
            self.fav_cache.flush_now();
        }
        if let Some(w) = &self.window {
            let maximized = w.is_maximized();
            let (x, y, width, height) = if let Some(r) = self.last_normal_rect {
                r
            } else {
                let pos = w.outer_position().unwrap_or(PhysicalPosition::new(100, 80));
                let sz = w.inner_size();
                (pos.x, pos.y, sz.width.max(640), sz.height.max(480))
            };
            let st = win_util::clamp_window_state(win_util::WindowState {
                x,
                y,
                width,
                height,
                maximized,
            });
            let _ = win_util::save_window_state(&self.data_root, &st);
        }
        self.cancel_memory_trim();
        self.hide_overlay();
        self.overlay_webview = None;
        self.overlay_window = None;
        drain_pending_perms(None);
        self.tabs.clear();
        self.chrome = None;
        self.normal_env = None;
        self.normal_ctx = None;
        self.wipe_temp_profiles();
        self.window = None;
        if browser_pid != 0 {
            let _ = win_util::wait_pid_exit_with_pump(browser_pid, 1500);
        } else {
            win_util::pump_win32_messages();
            std::thread::sleep(Duration::from_millis(150));
            win_util::pump_win32_messages();
        }
        self.clean_temp_caches_on_exit();
        event_loop.exit();
    }

    fn active_download_scope(&self) -> u64 {
        self.tabs
            .get(&self.active_tab)
            .map(|t| {
                if t.private || t.compat_tcp {
                    self.active_tab
                } else {
                    0
                }
            })
            .unwrap_or(0)
    }

    fn send_download_badge(&self) {
        let scope = self.active_download_scope();
        let (active, total) = self
            .downloads
            .lock()
            .map(|list| {
                let mut a = 0usize;
                let mut t = 0usize;
                for x in list.iter() {
                    if x.scope == scope {
                        t += 1;
                        if x.state == 0 {
                            a += 1;
                        }
                    }
                }
                (a, t)
            })
            .unwrap_or((0, 0));
        self.send_json(json!({
            "op": "download-badge",
            "active": active,
            "total": total
        }));
    }

    fn purge_tab_downloads(&self, tab_id: u64) {
        if tab_id == 0 {
            return;
        }
        if let Ok(mut list) = self.downloads.lock() {
            list.retain(|x| x.scope != tab_id);
        }
    }

    fn handle_downloads_cmd(&self, scope: u64, action: u64, target_id: u64) {
        if action == 1 || action == 2 {
            let target_path = self
                .downloads
                .lock()
                .ok()
                .and_then(|items| {
                    items
                        .iter()
                        .find(|x| x.id == target_id && x.scope == scope)
                        .map(|x| x.path.clone())
                });
            match target_path {
                Some(path) if path.is_file() => {
                    if action == 1 {
                        if !open_file_default(&path) {
                            self.send_json(json!({ "op": "file-error" }));
                        }
                    } else {
                        reveal_in_explorer(&path);
                    }
                }
                _ => {
                    self.send_json(json!({ "op": "file-error" }));
                }
            }
            return;
        }
        let Ok(mut items) = self.downloads.lock() else {
            self.send_json(json!({ "op": "transfer-end", "scope": scope }));
            return;
        };
        if action == 3 {
            if let Some(item) = items.iter_mut().find(|x| x.id == target_id && x.scope == scope) {
                item.state = 2;
            }
        }
        let active_scope = self.active_download_scope();
        let active_n = items
            .iter()
            .filter(|x| x.scope == active_scope && x.state == 0)
            .count();
        let total_n = items.iter().filter(|x| x.scope == active_scope).count();
        let records: Vec<Value> = items
            .iter()
            .filter(|x| x.scope == scope)
            .map(|x| {
                let can_open = is_safe_open_ext(&x.path);
                json!([x.id, x.state, x.got, x.total, if can_open { 1 } else { 0 }, x.name])
            })
            .collect();
        drop(items);
        self.send_json(json!({
            "op": "download-badge",
            "active": active_n,
            "total": total_n
        }));
        self.send_json(json!({
            "op": "transfer-batch",
            "scope": scope,
            "items": records
        }));
    }

    fn handle_ui_msg(&mut self, event_loop: &ActiveEventLoop, raw: String) {
        if raw.len() > MAX_IPC_BYTES {
            return;
        }
        let Ok(v) = serde_json::from_str::<Value>(&raw) else {
            return;
        };
        let Some(cmd) = v.get("cmd").and_then(|x| x.as_str()) else {
            return;
        };

        match cmd {
            "min" => {
                if let Some(w) = &self.window {
                    w.set_minimized(true);
                }
            }
            "max" => {
                if let Some(w) = &self.window {
                    w.set_maximized(!w.is_maximized());
                }
            }
            "exit" => {
                self.shutdown(event_loop);
            }
            "drag" => {
                if let Some(w) = &self.window {
                    let _ = w.drag_window();
                }
            }
            "go" | "private" | "compat" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let url = v.get("url").and_then(|x| x.as_str()).unwrap_or("");
                let bg = v.get("bg").and_then(|x| x.as_bool()).unwrap_or(false);
                if id > 0 && !url.is_empty() {
                    self.open_or_navigate_tab(
                        id,
                        url.to_string(),
                        cmd == "private",
                        cmd == "compat",
                        bg,
                    );
                }
            }
            "activate" | "show" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                self.activate_tab(id);
                if id > 0 && !self.volatile_history.load(Ordering::Relaxed) {
                    if let Some(tab) = self.tabs.get(&id) {
                        if !tab.private {
                            let wv: ICoreWebView2 = tab.webview.webview();
                            request_tab_favicon(
                                id,
                                false,
                                &wv,
                                self.proxy.clone(),
                                Some(self.fav_cache.clone()),
                            );
                        }
                    }
                }
            }
            "close" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if !self.volatile_history.load(Ordering::Relaxed) {
                    if let Some(tab) = self.tabs.get(&id) {
                        if !tab.private {
                            let wv: ICoreWebView2 = tab.webview.webview();
                            request_tab_favicon(
                                id,
                                false,
                                &wv,
                                self.proxy.clone(),
                                Some(self.fav_cache.clone()),
                            );
                        }
                    }
                }
                if self.fullscreen_tab == Some(id) {
                    self.exit_fullscreen_if_active();
                }
                if self.active_tab == id {
                    if self.overlay_mode == 2 {
                        self.dismiss_overlay_perm(false);
                    } else if self.overlay_mode == 3 {
                        self.hide_overlay();
                        self.send_json(json!({ "op": "overlay-suggest-close" }));
                    } else if self.overlay_mode == 4 {
                        self.hide_overlay();
                    }
                }
                drain_pending_perms(Some(id));
                self.tabs.remove(&id);
                self.shield.remove_tab(id);
                self.purge_tab_downloads(id);
                if self.active_tab == id {
                    self.active_tab = 0;
                }
                self.update_layout(false);
                self.send_download_badge();
            }
            "discard" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if id > 0 {
                    if self.fullscreen_tab == Some(id) {
                        self.exit_fullscreen_if_active();
                    }
                    if self.active_tab == id {
                        if self.overlay_mode == 2 {
                            self.dismiss_overlay_perm(false);
                        } else if self.overlay_mode == 3 {
                            self.hide_overlay();
                            self.send_json(json!({ "op": "overlay-suggest-close" }));
                        } else if self.overlay_mode == 4 {
                            self.hide_overlay();
                        }
                    }
                    drain_pending_perms(Some(id));
                    self.tabs.remove(&id);
                    self.shield.remove_tab(id);
                    self.purge_tab_downloads(id);
                    if self.active_tab == id {
                        self.active_tab = 0;
                    }
                    self.update_layout(false);
                    self.send_download_badge();
                    self.send_json(json!({ "op": "tab-discarded", "id": id }));
                }
            }
            "pin" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let pinned = v.get("pinned").and_then(|x| x.as_u64()).unwrap_or(0) == 1;
                if let Some(tab) = self.tabs.get_mut(&id) {
                    tab.pinned = pinned;
                }
            }
            "config-fps" => {
                let raw_fps = v.get("fps").and_then(|x| x.as_str()).unwrap_or("30");
                let fps = config::normalize_fps(raw_fps);
                self.app_config.fps = fps.clone();
                let _ = config::save_config(&self.data_root, &self.app_config);
                self.send_json(json!({
                    "op": "config-sync",
                    "fps": fps,
                    "discardMins": self.app_config.discard_mins
                }));
            }
            "config-oled" => {
                let enabled = v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false);
                self.app_config.oled_black = enabled;
                let _ = config::save_config(&self.data_root, &self.app_config);
                #[cfg(target_os = "windows")]
                if let Some(w) = &self.window {
                    if let Some(raw) = get_window_hwnd(w) {
                        win_util::set_oled_black(raw as *mut core::ffi::c_void, enabled);
                    }
                }
                #[cfg(not(target_os = "windows"))]
                win_util::set_oled_black_flag(enabled);
                let rgba = self.base_bg_rgba();
                if let Some(chrome) = &self.chrome {
                    apply_webview_bg_color(chrome, rgba);
                }
                for tab in self.tabs.values() {
                    apply_webview_bg_color(&tab.webview, rgba);
                }
                if self.overlay_ready {
                    if self.overlay_suspended {
                        self.overlay_theme_dirty = true;
                    } else {
                        self.send_overlay_json(json!({ "op": "oled", "oled": enabled }));
                    }
                }
            }
            "volatile-history" => {
                let enabled = v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false);
                self.volatile_history.store(enabled, Ordering::Relaxed);
                if enabled {
                    delete_session_file(&self.data_root);
                    self.fav_cache.clear();
                    let _ = fs::remove_dir_all(self.data_root.join("Favicons"));
                }
            }
            "session-save" => {
                apply_session_save(
                    &self.data_root,
                    self.volatile_history.load(Ordering::Relaxed),
                    &v,
                );
            }
            "config-discard" => {
                let raw_mins = v.get("mins").and_then(|x| x.as_u64()).unwrap_or(10) as u32;
                let mins = config::normalize_discard_mins(raw_mins);
                self.app_config.discard_mins = mins;
                let _ = config::save_config(&self.data_root, &self.app_config);
                self.mem_tick_enabled.store(
                    self.app_config.sleep_mins > 0 || mins > 0,
                    Ordering::Relaxed,
                );
                self.send_json(json!({
                    "op": "config-sync",
                    "fps": self.app_config.fps,
                    "discardMins": mins,
                    "sleepMins": self.app_config.sleep_mins,
                    "sleepExceptions": self.app_config.sleep_exceptions
                }));
            }
            "config-sleep" => {
                if let Some(raw_mins) = v.get("mins").and_then(|x| x.as_u64()) {
                    self.app_config.sleep_mins = config::normalize_sleep_mins(raw_mins as u32);
                }
                if let Some(arr) = v.get("exceptions").and_then(|x| x.as_array()) {
                    let mut list = Vec::new();
                    for item in arr {
                        if let Some(d) = item.as_str().and_then(config::normalize_domain) {
                            if !list.contains(&d) && list.len() < 256 {
                                list.push(d);
                            }
                        }
                    }
                    self.app_config.sleep_exceptions = list;
                }
                self.mem_tick_enabled.store(
                    self.app_config.sleep_mins > 0 || self.app_config.discard_mins > 0,
                    Ordering::Relaxed,
                );
                let _ = config::save_config(&self.data_root, &self.app_config);
                self.send_json(json!({
                    "op": "config-sync",
                    "fps": self.app_config.fps,
                    "discardMins": self.app_config.discard_mins,
                    "sleepMins": self.app_config.sleep_mins,
                    "sleepExceptions": self.app_config.sleep_exceptions
                }));
            }
            "shield-set" => {
                if let Some(lvl) = v.get("level").and_then(|x| x.as_u64()) {
                    self.app_config.shield_level = config::normalize_shield_level(lvl as u8);
                }
                if let Some(b) = v.get("block3pCookies").and_then(|x| x.as_bool()) {
                    self.app_config.block_3p_cookies = b;
                }
                if let Some(b) = v.get("hideCookieBanners").and_then(|x| x.as_bool()) {
                    self.app_config.hide_cookie_banners = b;
                }
                if let Some(b) = v.get("stripTrackingParams").and_then(|x| x.as_bool()) {
                    self.app_config.strip_tracking_params = b;
                }
                if let Some(b) = v.get("antiFingerprint").and_then(|x| x.as_bool()) {
                    self.app_config.anti_fingerprint = b;
                }
                if let Some(arr) = v.get("exceptions").and_then(|x| x.as_array()) {
                    let mut list = Vec::new();
                    for item in arr {
                        if let Some(d) = item.as_str().and_then(config::normalize_domain) {
                            if !list.contains(&d) && list.len() < 256 {
                                list.push(d);
                            }
                        }
                    }
                    self.app_config.shield_exceptions = list;
                }
                self.app_config.shield_total_blocked = self.shield.total_blocked();
                self.shield.update_from_config(&self.app_config);
                let _ = config::save_config(&self.data_root, &self.app_config);
                self.refresh_all_tab_shield_scripts();
                self.send_shield_sync();
            }
            "shield-toggle-site" => {
                let raw_host = v.get("host").and_then(|x| x.as_str()).unwrap_or("");
                let reload = v.get("reload").and_then(|x| x.as_bool()).unwrap_or(true);
                let active_id = self.active_tab;
                let active_is_private = self
                    .tabs
                    .get(&active_id)
                    .map(|t| t.private)
                    .unwrap_or(false);
                if active_is_private && active_id > 0 {
                    if self
                        .shield
                        .toggle_private_site_exception(active_id, raw_host)
                        .is_some()
                    {
                        if let Some(tab) = self.tabs.get_mut(&active_id) {
                            shield::update_tab_document_script(
                                active_id,
                                true,
                                &tab.webview.webview(),
                                &tab.shield_script_id,
                                &self.shield,
                            );
                            if reload {
                                Self::resume_tab_if_needed(tab);
                                let _ = tab.webview.reload();
                            }
                        }
                    }
                } else if let Some((_domain, _excluded)) =
                    self.shield.toggle_site_exception(raw_host)
                {
                    let snap = self.shield.snapshot();
                    let mut list: Vec<String> = snap.excluded_domains.into_iter().collect();
                    list.sort();
                    self.app_config.shield_exceptions = list;
                    self.app_config.shield_total_blocked = self.shield.total_blocked();
                    let _ = config::save_config(&self.data_root, &self.app_config);
                    self.refresh_all_tab_shield_scripts();
                    self.send_shield_sync();
                    if reload && active_id > 0 {
                        if let Some(tab) = self.tabs.get_mut(&active_id) {
                            Self::resume_tab_if_needed(tab);
                            let _ = tab.webview.reload();
                        }
                    }
                }
            }
            "back" => {
                if v.get("fromMouse").and_then(|x| x.as_bool()).unwrap_or(false) {
                    if self.last_nav_action.elapsed() < Duration::from_millis(120) {
                        return;
                    }
                    self.last_nav_action = Instant::now();
                }
                let raw_id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let target_id = if raw_id > 0 { raw_id } else { self.active_tab };
                if let Some(tab) = self.tabs.get_mut(&target_id) {
                    Self::resume_tab_if_needed(tab);
                    unsafe {
                        let mut can_back = windows::core::BOOL(0);
                        if tab.webview.webview().CanGoBack(&mut can_back).is_ok()
                            && can_back.as_bool()
                        {
                            let _ = tab.webview.webview().GoBack();
                        }
                    }
                }
            }
            "next" => {
                if v.get("fromMouse").and_then(|x| x.as_bool()).unwrap_or(false) {
                    if self.last_nav_action.elapsed() < Duration::from_millis(120) {
                        return;
                    }
                    self.last_nav_action = Instant::now();
                }
                let raw_id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let target_id = if raw_id > 0 { raw_id } else { self.active_tab };
                if let Some(tab) = self.tabs.get_mut(&target_id) {
                    Self::resume_tab_if_needed(tab);
                    unsafe {
                        let mut can_next = windows::core::BOOL(0);
                        if tab.webview.webview().CanGoForward(&mut can_next).is_ok()
                            && can_next.as_bool()
                        {
                            let _ = tab.webview.webview().GoForward();
                        }
                    }
                }
            }
            "reload" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if let Some(tab) = self.tabs.get_mut(&id) {
                    Self::resume_tab_if_needed(tab);
                    tab.busy = true;
                    let _ = unsafe { tab.webview.webview().Reload() };
                }
            }
            "stop" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if let Some(tab) = self.tabs.get_mut(&id) {
                    tab.busy = false;
                    let _ = unsafe { tab.webview.webview().Stop() };
                    self.send_tab_state(id, -1, true);
                }
            }
            "zoom" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let pct = v.get("value").and_then(|x| x.as_f64()).unwrap_or(100.0);
                let reply = self.tabs.get_mut(&id).map(|tab| {
                    let clamped = pct.clamp(50.0, 200.0);
                    tab.zoom = clamped / 100.0;
                    let _ = tab.webview.zoom(tab.zoom);
                    json!({
                        "op": "controls",
                        "id": id,
                        "zoom": clamped.round() as u32,
                        "muted": if tab.muted { 1 } else { 0 }
                    })
                });
                if let Some(msg) = reply {
                    self.send_json(msg);
                }
            }
            "mute" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let muted = v.get("value").and_then(|x| x.as_u64()).unwrap_or(0) == 1;
                let reply = self.tabs.get_mut(&id).map(|tab| {
                    tab.muted = muted;
                    let ok = unsafe {
                        tab.webview
                            .webview()
                            .cast::<ICoreWebView2_8>()
                            .and_then(|w8| w8.SetIsMuted(muted))
                            .is_ok()
                    };
                    json!({
                        "op": "controls",
                        "id": id,
                        "zoom": (tab.zoom * 100.0).round() as u32,
                        "muted": if !ok { -1 } else if muted { 1 } else { 0 }
                    })
                });
                if let Some(msg) = reply {
                    self.send_json(msg);
                }
            }
            "panel-box" => {
                if self.fullscreen_tab.is_some() {
                    self.exit_fullscreen_if_active();
                }
                if self.overlay_mode == 2 {
                    self.dismiss_overlay_perm(false);
                } else if self.overlay_mode == 3 || self.overlay_mode == 4 {
                    self.hide_overlay();
                }
                if self.panel_visible {
                    return;
                }
                #[cfg(target_os = "windows")]
                {
                    if self.active_tab != 0 {
                        if let Some(tab) = self.tabs.get_mut(&self.active_tab) {
                            if tab.visible {
                                if let Some(stream) = win_util::create_hglobal_istream() {
                                    self.panel_preview_seq = self.panel_preview_seq.wrapping_add(1).max(1);
                                    let seq = self.panel_preview_seq;
                                    self.panel_pending_seq = Some(seq);
                                    let stream_read = stream.clone();
                                    let preview_mem = self.tab_preview_mem.clone();
                                    let proxy_done = self.proxy.clone();
                                    let handler = CapturePreviewCompletedHandler::create(Box::new(
                                        move |res| {
                                            let bytes = if res.is_ok() {
                                                win_util::read_hglobal_istream(&stream_read)
                                            } else {
                                                None
                                            };
                                            let has_bytes = bytes.is_some();
                                            if let Ok(mut g) = preview_mem.lock() {
                                                *g = bytes;
                                            }
                                            let _ = proxy_done.send_event(IpcEvent::Internal(json!({
                                                "op": "__tab_preview_ready",
                                                "seq": seq,
                                                "ok": has_bytes
                                            })));
                                            Ok(())
                                        },
                                    ));
                                    let started = unsafe {
                                        tab.webview
                                            .webview()
                                            .CapturePreview(
                                                COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG,
                                                &stream,
                                                &handler,
                                            )
                                            .is_ok()
                                    };
                                    if started {
                                        let proxy_t = self.proxy.clone();
                                        std::thread::spawn(move || {
                                            std::thread::sleep(Duration::from_millis(180));
                                            let _ = proxy_t.send_event(IpcEvent::Internal(json!({
                                                "op": "__panel_preview_timeout",
                                                "seq": seq
                                            })));
                                        });
                                        return;
                                    }
                                    self.panel_pending_seq = None;
                                }
                            }
                        }
                    }
                }
                self.panel_pending_seq = None;
                self.panel_visible = true;
                self.update_layout(false);
            }
            "panel-reveal" => {
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                if self.panel_pending_seq == Some(seq) || (seq == 0 && self.panel_pending_seq.is_some()) {
                    self.panel_pending_seq = None;
                    self.panel_visible = true;
                    self.update_layout(false);
                    if let Some(c) = &self.chrome {
                        let _ = c.focus();
                    }
                }
            }
            "panel-close" => {
                let want_focus = v.get("focus").and_then(|x| x.as_bool()).unwrap_or(true);
                self.panel_pending_seq = None;
                self.panel_visible = false;
                if let Ok(mut g) = self.tab_preview_mem.lock() {
                    *g = None;
                }
                self.update_layout(false);
                if want_focus {
                    self.focus_active_surface();
                }
            }
            "focus-tab" => {
                self.focus_active_surface();
            }
            "hintbox" => {
                let open = v.get("open").and_then(|x| x.as_bool()).unwrap_or(false);
                if open && self.fullscreen_tab.is_some() {
                    self.exit_fullscreen_if_active();
                }
                self.hintbox_open = open;
                self.update_layout(false);
            }
            "https-on" => self.only_https.store(true, Ordering::Relaxed),
            "https-off" => {
                if self.protection_level.load(Ordering::Relaxed) < 2 {
                    self.only_https.store(false, Ordering::Relaxed);
                }
            }
            "protect" => {
                let lvl = v.get("level").and_then(|x| x.as_u64()).unwrap_or(1).min(2) as u8;
                self.protection_level.store(lvl, Ordering::Relaxed);
                if lvl == 2 {
                    self.only_https.store(true, Ordering::Relaxed);
                }
            }
            "scripts-block" => {
                self.block_scripts = true;
                self.apply_scripts_all();
            }
            "scripts-allow" => {
                self.block_scripts = false;
                self.apply_scripts_all();
            }
            "clear" => {
                delete_session_file(&self.data_root);
                self.exit_fullscreen_if_active();
                self.hide_overlay();
                drain_pending_perms(None);
                for tab in self.tabs.values() {
                    let _ = tab.webview.clear_all_browsing_data();
                }
                if let Some(chrome) = &self.chrome {
                    let _ = chrome.clear_all_browsing_data();
                }
                self.tabs.clear();
                self.active_tab = 0;
                self.fav_cache.clear();
                self.compat_ctx = None;

                let data_root = self.data_root.clone();
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let mut ok = true;
                    for dir in ["Private", "CompatTcp", "Favicons"] {
                        let p = data_root.join(dir);
                        if !p.exists() {
                            continue;
                        }
                        let mut removed = false;
                        for attempt in 0..10 {
                            if fs::remove_dir_all(&p).is_ok() || !p.exists() {
                                removed = true;
                                break;
                            }
                            std::thread::sleep(Duration::from_millis(80 + attempt * 40));
                        }
                        if !removed {
                            ok = false;
                        }
                    }
                    let _ = fs::create_dir_all(data_root.join("Favicons"));
                    let _ = proxy.send_event(IpcEvent::Internal(json!({
                        "op": "__clear_done",
                        "ok": ok
                    })));
                });
            }
            "media" => {
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                let allow = v.get("allow").and_then(|x| x.as_u64()).unwrap_or(0) == 1;
                let resolved = PENDING_PERMS.with(|cell| cell.borrow_mut().remove(&seq));
                if let Some(perm) = resolved {
                    unsafe {
                        let _ = perm.args.SetState(if allow {
                            COREWEBVIEW2_PERMISSION_STATE_ALLOW
                        } else {
                            COREWEBVIEW2_PERMISSION_STATE_DENY
                        });
                        if let Some(def) = perm.deferral {
                            let _ = def.Complete();
                        }
                    }
                    if allow {
                        if let Some(tab) = self.tabs.get_mut(&perm.tab_id) {
                            tab.has_media_grant = true;
                        }
                        self.send_json(json!({
                            "op": "grant",
                            "id": perm.tab_id,
                            "media": perm.kind,
                            "origin": perm.origin
                        }));
                    }
                }
            }
            "device-reset" => {
                let req_id = v.get("req").and_then(|x| x.as_u64()).unwrap_or(0);
                let origin = v.get("origin").and_then(|x| x.as_str()).unwrap_or("");
                drain_pending_perms(None);
                for tab in self.tabs.values_mut() {
                    if origin.is_empty()
                        || extract_origin(&tab.url).eq_ignore_ascii_case(origin)
                    {
                        tab.has_media_grant = false;
                    }
                }
                if !origin.is_empty() {
                    if let Some(tab) = self.tabs.values().find(|t| !t.private && !t.compat_tcp) {
                        unsafe {
                            if let Ok(wv13) = tab.webview.webview().cast::<ICoreWebView2_13>() {
                                if let Ok(profile) = wv13.Profile() {
                                    if let Ok(p4) = profile.cast::<ICoreWebView2Profile4>() {
                                        let hs = HSTRING::from(origin);
                                        for kind in [
                                            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                                            COREWEBVIEW2_PERMISSION_KIND_CAMERA,
                                        ] {
                                            let h =
                                                SetPermissionStateCompletedHandler::create(
                                                    Box::new(|_| Ok(())),
                                                );
                                            let _ = p4.SetPermissionState(
                                                kind,
                                                &hs,
                                                COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
                                                &h,
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                self.send_json(json!({ "op": "reset-ok", "req": req_id }));
            }
            "overlay-toast" => {
                let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("").trim();
                if !text.is_empty() {
                    let clamped: String = text.chars().take(180).collect();
                    self.show_overlay_toast(&clamped);
                }
            }
            "overlay-perm" => {
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                let origin = v.get("origin").and_then(|x| x.as_str()).unwrap_or("");
                let kind = v.get("kind").and_then(|x| x.as_u64()).unwrap_or(1);
                let label = v.get("label").and_then(|x| x.as_str()).unwrap_or("");
                let private = v.get("private").and_then(|x| x.as_bool()).unwrap_or(false);
                let once = v.get("once").and_then(|x| x.as_str()).unwrap_or("Una volta");
                let allow = v.get("allow").and_then(|x| x.as_str()).unwrap_or("Consenti sempre");
                let block = v.get("block").and_then(|x| x.as_str()).unwrap_or("Blocca");
                if seq > 0 && !origin.is_empty() {
                    self.show_overlay_perm(json!({
                        "op": "perm",
                        "seq": seq,
                        "origin": origin,
                        "kind": kind,
                        "label": label,
                        "private": private,
                        "once": once,
                        "allow": allow,
                        "block": block
                    }));
                }
            }
            "overlay-suggest" => {
                let left = v.get("left").and_then(|x| x.as_i64()).unwrap_or(16) as i32;
                let top = v.get("top").and_then(|x| x.as_i64()).unwrap_or(96) as i32;
                let width = v.get("width").and_then(|x| x.as_u64()).unwrap_or(480) as u32;
                let title = v.get("title").and_then(|x| x.as_str()).unwrap_or("");
                let items = v.get("items").cloned().unwrap_or_else(|| json!([]));
                let pick = v.get("pick").and_then(|x| x.as_i64()).unwrap_or(-1);
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                self.show_overlay_suggest(
                    left,
                    top,
                    width,
                    json!({
                        "op": "suggest",
                        "title": title,
                        "items": items,
                        "pick": pick,
                        "seq": seq
                    }),
                );
            }
            "overlay-suggest-pick" => {
                if self.overlay_mode == 3 {
                    let pick = v.get("pick").and_then(|x| x.as_i64()).unwrap_or(-1);
                    if !self.overlay_ready {
                        if let Some(pending) = self.overlay_pending.as_mut() {
                            if pending.get("op").and_then(|x| x.as_str()) == Some("suggest") {
                                pending["pick"] = json!(pick);
                            }
                        }
                    } else {
                        self.send_overlay_json(json!({
                            "op": "suggest-pick",
                            "pick": pick
                        }));
                    }
                }
            }
            "overlay-hide" => {
                let kind = v.get("kind").and_then(|x| x.as_str()).unwrap_or("all");
                if kind == "all"
                    || (kind == "perm" && self.overlay_mode == 2)
                    || (kind == "toast" && self.overlay_mode == 1)
                    || (kind == "suggest" && self.overlay_mode == 3)
                    || (kind == "status" && self.overlay_mode == 4)
                {
                    self.hide_overlay();
                }
            }
            "overlay-tone" => {
                let tone = v.get("tone").and_then(|x| x.as_str()).unwrap_or("moon");
                if matches!(tone, "moon" | "ice" | "iris" | "rose") {
                    self.overlay_tone = tone.to_string();
                    if self.overlay_ready {
                        if self.overlay_suspended {
                            self.overlay_theme_dirty = true;
                        } else {
                            self.send_overlay_json(json!({ "op": "tone", "tone": tone }));
                        }
                    }
                }
            }
            "copy-text" => {
                let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("");
                if !text.is_empty() && text.len() <= 16_384 {
                    let cleaned = self
                        .shield
                        .strip_url_if_enabled(text)
                        .unwrap_or_else(|| text.to_string());
                    let _ = copy_text_to_clipboard(&cleaned);
                }
            }
            "clipboard-read" => {
                let req = v.get("req").and_then(|x| x.as_str()).unwrap_or("");
                let req_clean: String = req.chars().take(64).collect();
                let text = read_text_from_clipboard();
                let text_clean: String = text.chars().take(8192).collect();
                self.send_json(json!({
                    "op": "clipboard-text",
                    "req": req_clean,
                    "text": text_clean
                }));
            }
            "custom-bg-set" => {
                let raw = v.get("data").and_then(|x| x.as_str()).unwrap_or("");
                let b64 = raw
                    .strip_prefix("data:image/webp;base64,")
                    .unwrap_or(raw)
                    .trim();
                let max_b64 = (MAX_CUSTOM_BG_BYTES / 3 + 2) * 4;
                let saved = (b64.len() <= max_b64)
                    .then(|| decode_base64(b64))
                    .flatten()
                    .filter(|b| b.len() <= MAX_CUSTOM_BG_BYTES && is_valid_webp(b))
                    .and_then(|bytes| {
                        let dst = self.data_root.join("custom_bg.webp");
                        let tmp = self.data_root.join("custom_bg.webp.tmp");
                        fs::write(&tmp, &bytes).ok()?;
                        if fs::rename(&tmp, &dst).is_err() {
                            let _ = fs::remove_file(&tmp);
                            return None;
                        }
                        *self
                            .custom_bg_mem
                            .lock()
                            .unwrap_or_else(|e| e.into_inner()) = Some(bytes);
                        Some(())
                    })
                    .is_some();
                let has_now = self
                    .custom_bg_mem
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .is_some();
                self.send_json(json!({
                    "op": "custom-bg-state",
                    "ok": saved,
                    "has": has_now
                }));
            }
            "custom-bg-reset" => {
                let _ = fs::remove_file(self.data_root.join("custom_bg.webp"));
                let _ = fs::remove_file(self.data_root.join("custom_bg.webp.tmp"));
                *self
                    .custom_bg_mem
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = None;
                self.send_json(json!({
                    "op": "custom-bg-state",
                    "ok": true,
                    "has": false
                }));
            }
            "downloads" => {
                let scope = v.get("scope").and_then(|x| x.as_u64()).unwrap_or(0);
                let action = v.get("action").and_then(|x| x.as_u64()).unwrap_or(0);
                let dl_id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                self.handle_downloads_cmd(scope, action, dl_id);
            }
            "note-load" => {
                let note_path = self.data_root.join("KASE-note.dat");
                match load_dpapi_note(&note_path) {
                    Ok(text) => self.send_json(json!({ "op": "note-text", "text": text })),
                    Err(_) => self.send_json(json!({ "op": "note-error" })),
                }
            }
            "note-save" => {
                let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("");
                let note_path = self.data_root.join("KASE-note.dat");
                if text.len() <= 10_000 * 4 && save_dpapi_note(&note_path, text).is_ok() {
                    self.send_json(json!({ "op": "note-saved" }));
                } else {
                    self.send_json(json!({ "op": "note-error" }));
                }
            }
            "import-detect" => {
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let found = importer::detect_browsers();
                    let _ = proxy.send_event(IpcEvent::Internal(json!({
                        "op": "__import_browsers",
                        "browsers": importer::browsers_to_json(&found)
                    })));
                });
            }
            "import-run" => {
                let bid = v.get("browser").and_then(|x| x.as_str()).unwrap_or("").to_string();
                let want_bm = v.get("bookmarks").and_then(|x| x.as_bool()).unwrap_or(true);
                let want_hist = v.get("history").and_then(|x| x.as_bool()).unwrap_or(true);
                let want_tabs = v.get("tabs").and_then(|x| x.as_bool()).unwrap_or(true);
                let ext_ids: Vec<String> = v
                    .get("extensions")
                    .and_then(|x| x.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|e| e.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                let ext_dest = self.extensions_dir.clone();
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let imported_exts =
                        importer::import_selected_extensions(&bid, &ext_ids, &ext_dest);
                    let ext_names: Vec<String> =
                        imported_exts.iter().map(|(n, _)| n.clone()).collect();
                    let ext_paths: Vec<String> = imported_exts
                        .iter()
                        .map(|(_, p)| p.display().to_string())
                        .collect();

                    let msg = match importer::run_import(&bid, want_bm, want_hist, want_tabs) {
                        Ok(res) => json!({
                            "op": "__import_result",
                            "ok": true,
                            "browser": res.browser_name,
                            "bookmarks": res.bookmarks.into_iter().map(|e| json!({"title": e.title, "url": e.url})).collect::<Vec<_>>(),
                            "history": res.history.into_iter().map(|e| json!({"title": e.title, "url": e.url, "at": e.at})).collect::<Vec<_>>(),
                            "tabs": res.tabs.into_iter().map(|e| json!({"title": e.title, "url": e.url})).collect::<Vec<_>>(),
                            "extensions": ext_names,
                            "extensionPaths": ext_paths,
                            "note": res.note
                        }),
                        Err(err) => json!({
                            "op": "__import_result",
                            "ok": false,
                            "error": err
                        }),
                    };
                    let _ = proxy.send_event(IpcEvent::Internal(msg));
                });
            }
            "ext-list" => {
                let items = importer::list_installed_extensions(&self.data_root);
                self.send_json(json!({ "op": "ext-list", "items": items }));
            }
            "ext-toggle" => {
                let id = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
                let enable = v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(true);
                let before = importer::list_installed_extensions(&self.data_root);
                let ext_name = before
                    .iter()
                    .find(|x| x.get("id").and_then(|s| s.as_str()) == Some(id))
                    .and_then(|x| x.get("name").and_then(|s| s.as_str()))
                    .unwrap_or("")
                    .to_string();
                let mut live_ok = false;
                if !enable {
                    live_ok = self.sync_extension_live(id, &ext_name, false, false);
                }
                let ok = importer::toggle_installed_extension(&self.data_root, id, enable);
                if ok && enable {
                    let path = self.extensions_dir.join(id);
                    if !self.register_extension_live(&path) {
                        self.extensions_loaded = false;
                    }
                    live_ok = self.sync_extension_live(id, &ext_name, false, true);
                }
                let items = importer::list_installed_extensions(&self.data_root);
                self.send_json(json!({ "op": "ext-list", "items": items, "restartedHint": !enable && !live_ok }));
            }
            "ext-remove" => {
                let id = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
                let before = importer::list_installed_extensions(&self.data_root);
                let ext_name = before
                    .iter()
                    .find(|x| x.get("id").and_then(|s| s.as_str()) == Some(id))
                    .and_then(|x| x.get("name").and_then(|s| s.as_str()))
                    .unwrap_or("")
                    .to_string();
                let live_ok = self.sync_extension_live(id, &ext_name, true, false);
                let _ = importer::remove_installed_extension(&self.data_root, id);
                let items = importer::list_installed_extensions(&self.data_root);
                self.send_json(json!({ "op": "ext-list", "items": items, "restartedHint": !live_ok }));
            }
            "export-bookmarks" => {
                let mut pairs = Vec::new();
                if let Some(arr) = v.get("items").and_then(|x| x.as_array()) {
                    for it in arr.iter().take(5000) {
                        let title = it.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string();
                        let url = it.get("url").and_then(|x| x.as_str()).unwrap_or("").to_string();
                        if !url.is_empty() {
                            pairs.push((title, url));
                        }
                    }
                }
                let mut dest = downloads_dir();
                let _ = fs::create_dir_all(&dest);
                dest.push("KASE-Preferiti.html");
                match importer::export_bookmarks_html(&pairs, &dest) {
                    Ok(()) => {
                        reveal_in_explorer(&dest);
                        self.send_json(json!({
                            "op": "export-result",
                            "ok": true,
                            "path": dest.display().to_string()
                        }));
                    }
                    Err(e) => {
                        self.send_json(json!({
                            "op": "export-result",
                            "ok": false,
                            "error": e.to_string()
                        }));
                    }
                }
            }
            "update-check" => {
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let info = updater::check_for_updates();
                    let _ = proxy.send_event(IpcEvent::Internal(json!({
                        "op": "__update_forward",
                        "payload": info
                    })));
                });
            }
            "update-install" => {
                let Some((url, sha)) = self.verified_update.clone() else {
                    self.send_json(json!({
                        "op": "update-info",
                        "status": "error",
                        "message": "Nessun aggiornamento verificato disponibile. Ricontrolla prima gli aggiornamenti.",
                        "current": updater::CURRENT_VERSION
                    }));
                    return;
                };
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    match updater::download_and_schedule_update(&url, &sha) {
                        Ok(()) => {
                            let _ = proxy.send_event(IpcEvent::Internal(json!({
                                "op": "__update_apply_exit"
                            })));
                        }
                        Err(e) => {
                            let _ = proxy.send_event(IpcEvent::Internal(json!({
                                "op": "__update_forward",
                                "payload": {
                                    "op": "update-info",
                                    "status": "error",
                                    "message": e,
                                    "current": updater::CURRENT_VERSION
                                }
                            })));
                        }
                    }
                });
            }
            "default-check" => {
                let (state, is_def) = default_browser_state();
                self.send_json(json!({
                    "op": "default-status",
                    "state": state,
                    "isDefaultBrowser": is_def
                }));
            }
            "set-default-browser" | "default-apps" => {
                let _ = register_browser_hkcu();
                let opened = open_uri("ms-settings:defaultapps?registeredAppUser=KASE")
                    || open_uri("ms-settings:defaultapps");
                if !opened {
                    self.send_json(json!({ "op": "maintenance-error" }));
                }
            }
            "sound-input" => {
                if !open_uri("ms-settings:sound") {
                    self.send_json(json!({ "op": "sound-error" }));
                }
            }
            "mic-settings" => {
                let _ = open_uri("ms-settings:privacy-microphone");
            }
            "camera-settings" => {
                let _ = open_uri("ms-settings:privacy-webcam");
            }
            "youtube-default" => {
                if !open_uri("https://www.youtube.com/") {
                    self.send_json(json!({ "op": "external-error" }));
                }
            }
            "maintenance" => {
                if !open_uri("ms-settings:appsfeatures") {
                    self.send_json(json!({ "op": "maintenance-error" }));
                }
            }
            "login?" => {
                let on = get_autostart_enabled();
                self.send_json(json!({ "op": "autostart-state", "enabled": on, "ok": true }));
            }
            "autostart-set" | "login-on" | "login-off" => {
                let want = if cmd == "autostart-set" {
                    v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false)
                } else {
                    cmd == "login-on"
                };
                let ok = set_autostart_enabled(want);
                let actual = get_autostart_enabled();
                self.send_json(json!({
                    "op": "autostart-state",
                    "enabled": actual,
                    "ok": ok
                }));
            }
            "ui-ready" => {
                self.reveal_main_window();
            }
            "ready" => {
                self.ui_ready = true;
                let _ = fs::remove_file(self.data_root.join("ui_migrated_ls.json"));
                let has_custom_bg = self
                    .custom_bg_mem
                    .lock()
                    .map(|g| g.is_some())
                    .unwrap_or(false);
                let autostart = get_autostart_enabled();
                let (default_state, is_default) = default_browser_state();
                let shield_snap = self.shield.snapshot();
                let shield_total = self.shield.total_blocked();
                let session_file = load_session_file(&self.data_root);
                self.send_json(json!({
                    "op": "app-version",
                    "version": updater::CURRENT_VERSION,
                    "hasCustomBg": has_custom_bg,
                    "autostart": autostart,
                    "isDefaultBrowser": is_default,
                    "defaultState": default_state,
                    "config": {
                        "fps": self.app_config.fps,
                        "discardMins": self.app_config.discard_mins,
                        "sleepMins": self.app_config.sleep_mins,
                        "sleepExceptions": self.app_config.sleep_exceptions,
                        "oledBlack": self.app_config.oled_black
                    },
                    "shield": shield_snap.to_json(shield_total),
                    "sessionFile": session_file
                }));
                let pending: Vec<String> = self.pending_launch_urls.drain(..).collect();
                for u in pending {
                    self.send_json(json!({ "op": "open-external-url", "url": u }));
                }
            }
            "memory-0" => {
                self.memory_mode = 0;
                self.mem_tick_enabled
                    .store(self.app_config.discard_mins > 0, Ordering::Relaxed);
                for tab in self.tabs.values_mut() {
                    tab.suspend_pending = false;
                    if tab.suspended {
                        unsafe {
                            if let Ok(w3) = tab.webview.webview().cast::<ICoreWebView2_3>() {
                                let _ = w3.Resume();
                            }
                        }
                        tab.suspended = false;
                    }
                    if tab.low_memory {
                        let _ = tab.webview.set_memory_usage_level(MemoryUsageLevel::Normal);
                        tab.low_memory = false;
                    }
                }
            }
            "memory-1" => {
                self.memory_mode = 1;
                self.mem_tick_enabled.store(true, Ordering::Relaxed);
            }
            "memory-2" => {
                self.memory_mode = 2;
                self.mem_tick_enabled.store(true, Ordering::Relaxed);
            }
            "tray-it" | "tray-en" | "tray-ru" => {}
            _ => {}
        }
    }

    fn handle_internal(&mut self, event_loop: &ActiveEventLoop, v: Value) {
        let Some(op) = v.get("op").and_then(|x| x.as_str()) else {
            return;
        };
        let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);

        match op {
            "__tab_preview_ready" => {
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                let ok = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false);
                if self.panel_pending_seq == Some(seq) {
                    if ok {
                        self.send_json(json!({ "op": "tab-preview-ready", "seq": seq }));
                    } else {
                        self.panel_pending_seq = None;
                        self.panel_visible = true;
                        self.update_layout(false);
                        if let Some(c) = &self.chrome {
                            let _ = c.focus();
                        }
                    }
                }
            }
            "__panel_preview_timeout" => {
                let seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                if self.panel_pending_seq == Some(seq) {
                    self.panel_pending_seq = None;
                    self.panel_visible = true;
                    self.update_layout(false);
                    if let Some(c) = &self.chrome {
                        let _ = c.focus();
                    }
                }
            }
            "__import_browsers" => {
                self.send_json(json!({
                    "op": "import-browsers",
                    "browsers": v.get("browsers").cloned().unwrap_or_else(|| json!([]))
                }));
            }
            "__external_open" => {
                if let Some(w) = &self.window {
                    w.set_minimized(false);
                    w.focus_window();
                    bring_window_to_front(w);
                }
                if let Some(url) = v.get("url").and_then(|x| x.as_str()) {
                    let trimmed = url.trim();
                    if !trimmed.is_empty() && Self::is_allowed_web_url(trimmed) {
                        if self.ui_ready {
                            self.send_json(json!({
                                "op": "open-external-url",
                                "url": trimmed
                            }));
                        } else if self.pending_launch_urls.len() < 16 {
                            self.pending_launch_urls.push(trimmed.to_string());
                        }
                    }
                }
            }
            "__trim_due" => {
                let gen = v.get("gen").and_then(|x| x.as_u64()).unwrap_or(0);
                if gen != self.trim_gen.load(Ordering::Acquire) {
                    return;
                }
                if self.last_sent_focused && !self.last_sent_occluded {
                    return;
                }
                if self.has_active_download_for(None) {
                    return;
                }
                if self.tabs.values().any(Self::is_tab_playing_audio) {
                    return;
                }
                std::thread::spawn(|| {
                    win_util::trim_working_set_safe();
                });
            }
            "__overlay_suspend_done" => {
                let ok = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false);
                self.overlay_suspend_pending = false;
                if ok {
                    if self.overlay_mode != 0 {
                        if let Some(ov) = &self.overlay_webview {
                            unsafe {
                                if let Ok(w3) = ov.webview().cast::<ICoreWebView2_3>() {
                                    let _ = w3.Resume();
                                }
                            }
                        }
                        self.overlay_suspended = false;
                    } else {
                        self.overlay_suspended = true;
                    }
                }
            }
            "__mem_tick" => {
                let now = Instant::now();
                let active = self.active_tab;
                let occluded = self.last_sent_occluded;
                let discard_secs: Option<u64> = if self.app_config.discard_mins > 0 {
                    Some(self.app_config.discard_mins as u64 * 60)
                } else {
                    None
                };

                // Fase A: Tab Discarding (distrugge il controller WebView2 liberando 90-95% della RAM).
                if let Some(d_secs) = discard_secs {
                    let to_discard: Vec<u64> = self
                        .tabs
                        .iter()
                        .filter(|(&tid, tab)| {
                            tid != active
                                && !tab.visible
                                && !tab.pinned
                                && !tab.busy
                                && !tab.has_media_grant
                                && !self.is_sleep_excluded(&tab.url)
                                && now.duration_since(tab.last_active).as_secs() >= d_secs
                                && !self.has_active_download_for(Some(tid))
                                && !Self::is_tab_playing_audio(tab)
                        })
                        .map(|(&tid, _)| tid)
                        .collect();
                    for tid in to_discard {
                        drain_pending_perms(Some(tid));
                        self.tabs.remove(&tid);
                        self.shield.remove_tab(tid);
                        self.send_json(json!({ "op": "tab-discarded", "id": tid }));
                    }
                }

                // Fase B: Soft low-memory + TrySuspend (Tab Sleeping) sulle schede inattive rimanenti.
                if self.app_config.sleep_mins == 0 {
                    return;
                }
                let threshold_secs: u64 = self.app_config.sleep_mins as u64 * 60;
                let active_dl_any: Vec<u64> = self
                    .tabs
                    .keys()
                    .copied()
                    .filter(|&tid| self.has_active_download_for(Some(tid)))
                    .collect();
                let sleep_excluded_ids: Vec<u64> = self
                    .tabs
                    .iter()
                    .filter(|(_, tab)| self.is_sleep_excluded(&tab.url))
                    .map(|(&tid, _)| tid)
                    .collect();
                let proxy = self.proxy.clone();
                for (&id, tab) in &mut self.tabs {
                    if tab.visible
                        || (id == active && !occluded)
                        || tab.low_memory
                        || tab.suspended
                        || tab.suspend_pending
                        || tab.busy
                        || tab.has_media_grant
                        || active_dl_any.contains(&id)
                        || sleep_excluded_ids.contains(&id)
                    {
                        continue;
                    }
                    // Controlla prima la soglia temporale in RAM (0 COM call per schede recenti).
                    if now.duration_since(tab.last_active).as_secs() < threshold_secs {
                        continue;
                    }
                    // Esclude le schede con audio in riproduzione (YouTube/musica in background).
                    if Self::is_tab_playing_audio(tab) {
                        continue;
                    }
                    if tab.webview.set_memory_usage_level(MemoryUsageLevel::Low).is_ok() {
                        tab.low_memory = true;
                    }
                    let p_sus = proxy.clone();
                    let initiated = unsafe {
                        tab.webview
                            .webview()
                            .cast::<ICoreWebView2_3>()
                            .and_then(|w3| {
                                let h = TrySuspendCompletedHandler::create(Box::new(
                                    move |err, is_ok| {
                                        let _ = p_sus.send_event(IpcEvent::Internal(json!({
                                            "op": "__suspend_done",
                                            "id": id,
                                            "ok": err.is_ok() && is_ok
                                        })));
                                        Ok(())
                                    },
                                ));
                                w3.TrySuspend(&h)
                            })
                            .is_ok()
                    };
                    if initiated {
                        tab.suspend_pending = true;
                    }
                }
            }
            "__suspend_done" => {
                let ok = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false);
                let active = self.active_tab;
                let occluded = self.last_sent_occluded;
                let mem_off = self.app_config.sleep_mins == 0;
                if let Some(tab) = self.tabs.get_mut(&id) {
                    tab.suspend_pending = false;
                    if ok {
                        if mem_off || tab.visible || (id == active && !occluded) {
                            unsafe {
                                if let Ok(w3) = tab.webview.webview().cast::<ICoreWebView2_3>() {
                                    let _ = w3.Resume();
                                }
                            }
                            tab.suspended = false;
                        } else {
                            tab.suspended = true;
                        }
                    }
                }
            }
            "__import_result" => {
                if let Some(paths) = v.get("extensionPaths").and_then(|x| x.as_array()) {
                    for p in paths {
                        if let Some(ps) = p.as_str() {
                            if !self.register_extension_live(Path::new(ps)) {
                                self.extensions_loaded = false;
                            }
                        }
                    }
                }
                self.send_json(json!({
                    "op": "import-result",
                    "ok": v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false),
                    "auto": v.get("auto").and_then(|x| x.as_bool()).unwrap_or(false),
                    "browser": v.get("browser").cloned().unwrap_or(Value::Null),
                    "bookmarks": v.get("bookmarks").cloned().unwrap_or_else(|| json!([])),
                    "history": v.get("history").cloned().unwrap_or_else(|| json!([])),
                    "tabs": v.get("tabs").cloned().unwrap_or_else(|| json!([])),
                    "extensions": v.get("extensions").cloned().unwrap_or_else(|| json!([])),
                    "note": v.get("note").cloned().unwrap_or(Value::Null),
                    "error": v.get("error").cloned().unwrap_or(Value::Null)
                }));
            }
            "__update_forward" => {
                if let Some(payload) = v.get("payload") {
                    let status = payload
                        .get("status")
                        .and_then(|x| x.as_str())
                        .unwrap_or("");
                    if status == "available" {
                        let url = payload
                            .get("url")
                            .and_then(|x| x.as_str())
                            .unwrap_or("");
                        let sha = payload
                            .get("sha256")
                            .and_then(|x| x.as_str())
                            .unwrap_or("");
                        if updater::is_allowed_release_url(url) && updater::is_valid_sha256(sha) {
                            self.verified_update =
                                Some((url.to_string(), sha.trim().to_ascii_lowercase()));
                        } else {
                            self.verified_update = None;
                        }
                    } else {
                        self.verified_update = None;
                    }
                    self.send_json(payload.clone());
                }
            }
            "__update_apply_exit" => {
                self.shutting_down.store(true, Ordering::Relaxed);
                if let Some(chrome) = &self.chrome {
                    let _ = chrome.evaluate_script(
                        "window.__kaseFlushSession && window.__kaseFlushSession(true);",
                    );
                }
                win_util::pump_win32_messages();
                std::thread::sleep(Duration::from_millis(80));
                win_util::pump_win32_messages();
                self.shutdown(event_loop);
            }
            "__clear_done" => {
                let ok = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false);
                self.compat_ctx = Some(WebContext::new(Some(self.data_root.join("CompatTcp"))));
                self.send_json(json!({ "op": "cleared", "status": if ok { "ok" } else { "err" } }));
            }
            "__title" => {
                if let Some(raw_title) = v.get("title").and_then(|x| x.as_str()) {
                    let title: String = raw_title.chars().take(256).collect();
                    let changed = self.tabs.get_mut(&id).map(|tab| {
                        if tab.title == title {
                            false
                        } else {
                            tab.title = title;
                            true
                        }
                    });
                    if changed == Some(true) {
                        self.send_tab_state(id, 0, false);
                    }
                }
            }
            "__nav_clean" => {
                if let Some(clean_url) = v.get("url").and_then(|x| x.as_str()) {
                    let url: String = clean_url.chars().take(8192).collect();
                    self.shield.set_tab_url(id, &url);
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        tab.url = url.clone();
                        tab.busy = true;
                        let _ = tab.webview.load_url(&url);
                    }
                    self.send_tab_state(id, 0, true);
                }
            }
            "__favicon_ready" => {
                let is_private = v.get("private").and_then(|x| x.as_bool()).unwrap_or(false);
                let Some(host) = v
                    .get("host")
                    .and_then(|x| x.as_str())
                    .map(favicon_cache::normalize_host)
                else {
                    return;
                };
                if !favicon_cache::is_safe_host(&host) {
                    return;
                }
                let Some(data_b64) = v.get("data").and_then(|x| x.as_str()) else {
                    return;
                };
                let max_b64 = (favicon_cache::MAX_FAVICON_BYTES / 3 + 2) * 4;
                if data_b64.len() > max_b64 {
                    return;
                }
                let Some(bytes) = decode_base64(data_b64) else {
                    return;
                };
                let Some((mime, _ext)) = favicon_cache::detect_safe_raster(&bytes) else {
                    return;
                };
                if !is_private && !self.volatile_history.load(Ordering::Relaxed) {
                    let _ = self.fav_cache.put(&host, bytes);
                }
                self.send_json(json!({
                    "op": "tab-favicon",
                    "id": id,
                    "host": host,
                    "dataUrl": format!("data:{mime};base64,{data_b64}"),
                    "private": is_private
                }));
            }
            "__shield_block" => {
                let count = v.get("tabCount").and_then(|x| x.as_u64()).unwrap_or_else(|| self.shield.tab_blocked(id));
                let total = v.get("total").and_then(|x| x.as_u64()).unwrap_or_else(|| self.shield.total_blocked());
                self.send_json(json!({
                    "op": "shield-stats",
                    "id": id,
                    "count": count,
                    "total": total
                }));
            }
            "__nav" => {
                if let Some(raw_url) = v.get("url").and_then(|x| x.as_str()) {
                    let url: String = raw_url.chars().take(8192).collect();
                    self.shield.set_tab_url(id, &url);
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        if extract_origin(&tab.url) != extract_origin(&url) {
                            tab.has_media_grant = false;
                        }
                        tab.url = url;
                        tab.busy = true;
                    }
                    self.send_tab_state(id, 0, true);
                    self.send_shield_stats(id);
                }
            }
            "__source" => {
                if let Some(raw_url) = v.get("url").and_then(|x| x.as_str()) {
                    let url: String = raw_url.chars().take(8192).collect();
                    self.shield.set_tab_url(id, &url);
                    let changed = self.tabs.get_mut(&id).map(|tab| {
                        if tab.url == url {
                            false
                        } else {
                            tab.url = url;
                            true
                        }
                    });
                    if changed == Some(true) {
                        self.send_tab_state(id, 2, true);
                        self.send_shield_stats(id);
                    }
                }
            }
            "__completed" => {
                let success = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false);
                let reason = v.get("reason").and_then(|x| x.as_i64()).unwrap_or(0);
                let http_status = v.get("http").and_then(|x| x.as_i64()).unwrap_or(0);
                if let Some(tab) = self.tabs.get_mut(&id) {
                    tab.busy = false;
                    let url = tab.url.clone();
                    let can_back = tab.can_back;
                    let can_next = tab.can_next;
                    // Ignora 0 (HTTP 4xx/5xx come Cloudflare 403/503 o 404), 9 (ConnectionAborted) e 14 (OperationCanceled).
                    if success || reason == 0 || reason == 9 || reason == 14 || http_status >= 400 {
                        self.send_tab_state(id, 1, true);
                    } else {
                        let is_cert_error = (1..=5).contains(&reason);
                        self.send_json(json!({
                            "op": "network",
                            "id": id,
                            "reason": reason,
                            "certError": is_cert_error,
                            "back": can_back,
                            "next": can_next,
                            "url": url
                        }));
                    }
                }
            }
            "__chrome_crashed" => {
                self.exit_fullscreen_if_active();
                self.hide_overlay();
                drain_pending_perms(None);
                self.tabs.clear();
                self.active_tab = 0;
                self.panel_visible = false;
                self.hintbox_open = false;
                self.update_layout(false);
                if let Some(chrome) = &self.chrome {
                    let _ = chrome.load_url("kase://localhost/index.html");
                }
            }
            "__overlay_crashed" => {
                if self.overlay_mode == 2 {
                    self.dismiss_overlay_perm(false);
                } else if self.overlay_mode == 3 {
                    self.hide_overlay();
                    self.send_json(json!({ "op": "overlay-suggest-close" }));
                } else {
                    self.hide_overlay();
                }
                self.overlay_ready = false;
                self.overlay_suspended = false;
                self.overlay_suspend_pending = false;
                if let Some(ov) = &self.overlay_webview {
                    let _ = ov.load_url("kase://localhost/overlay.html");
                }
            }
            "__zoom" => {
                if let Some(factor) = v.get("factor").and_then(|x| x.as_f64()) {
                    let reply = self.tabs.get_mut(&id).map(|tab| {
                        tab.zoom = factor.clamp(0.25, 5.0);
                        json!({
                            "op": "controls",
                            "id": id,
                            "zoom": (tab.zoom * 100.0).round() as u32,
                            "muted": if tab.muted { 1 } else { 0 }
                        })
                    });
                    if let Some(msg) = reply {
                        self.send_json(msg);
                    }
                }
            }
            "__crashed" => {
                if self.fullscreen_tab == Some(id) {
                    self.exit_fullscreen_if_active();
                }
                if self.active_tab == id {
                    if self.overlay_mode == 2 {
                        self.dismiss_overlay_perm(false);
                    } else if self.overlay_mode == 3 {
                        self.hide_overlay();
                        self.send_json(json!({ "op": "overlay-suggest-close" }));
                    }
                }
                drain_pending_perms(Some(id));
                self.tabs.remove(&id);
                self.shield.remove_tab(id);
                self.purge_tab_downloads(id);
                if self.active_tab == id {
                    self.active_tab = 0;
                }
                self.update_layout(false);
                self.send_download_badge();
                self.send_json(json!({ "op": "crashed", "id": id }));
            }
            "__blocked" => {
                if let Some(tab) = self.tabs.get_mut(&id) {
                    tab.busy = false;
                }
                let blocked_url = v.get("url").and_then(|x| x.as_str()).unwrap_or("");
                self.send_json(json!({ "op": "blocked", "id": id, "url": blocked_url }));
            }
            "__popup" => {
                if let Some(url) = v.get("url").and_then(|x| x.as_str()) {
                    self.send_json(json!({ "op": "popup", "id": id, "url": url }));
                }
            }
            "__show_window_fallback" => {
                self.reveal_main_window();
            }
            "__dl_blocked" => {
                self.send_json(json!({ "op": "download-blocked" }));
            }
            "__dl_started" => {
                self.send_download_badge();
                self.send_json(json!({ "op": "transfer-dirty" }));
            }
            "__dl_done" => {
                self.send_download_badge();
                self.send_json(json!({ "op": "transfer-dirty" }));
            }
            "__fullscreen" => {
                let on = v.get("on").and_then(|x| x.as_bool()).unwrap_or(false);
                if on && self.fullscreen_tab.is_none() && id == self.active_tab {
                    if self.overlay_mode == 2 {
                        self.dismiss_overlay_perm(false);
                    } else if self.overlay_mode == 3 {
                        self.hide_overlay();
                        self.send_json(json!({ "op": "overlay-suggest-close" }));
                    } else if self.overlay_mode == 1 || self.overlay_mode == 4 {
                        self.hide_overlay();
                    }
                    if let Some(w) = &self.window {
                        #[cfg(target_os = "windows")]
                        if let Some(raw) = get_window_hwnd(w) {
                            let _ = win_util::set_fullscreen_frame(raw as *mut core::ffi::c_void, true);
                        }
                        #[cfg(not(target_os = "windows"))]
                        {
                            self.was_maximized_before_fs = w.is_maximized();
                            w.set_fullscreen(Some(Fullscreen::Borderless(None)));
                        }
                    }
                    self.panel_pending_seq = None;
                    self.panel_visible = false;
                    self.fullscreen_tab = Some(id);
                    self.update_layout(true);
                } else if !on && self.fullscreen_tab == Some(id) {
                    self.exit_fullscreen_if_active();
                }
            }
            "__mouse_nav" => {
                if self.last_nav_action.elapsed() < Duration::from_millis(120) {
                    return;
                }
                self.last_nav_action = Instant::now();
                let dir = v.get("dir").and_then(|x| x.as_u64()).unwrap_or(0);
                if self.active_tab > 0 && !self.panel_visible && self.overlay_mode == 0 {
                    if let Some(tab) = self.tabs.get_mut(&self.active_tab) {
                        unsafe {
                            if dir == 1 {
                                let mut can_back = windows::core::BOOL(0);
                                if tab.webview.webview().CanGoBack(&mut can_back).is_ok()
                                    && can_back.as_bool()
                                {
                                    Self::resume_tab_if_needed(tab);
                                    let _ = tab.webview.webview().GoBack();
                                }
                            } else if dir == 2 {
                                let mut can_next = windows::core::BOOL(0);
                                if tab.webview.webview().CanGoForward(&mut can_next).is_ok()
                                    && can_next.as_bool()
                                {
                                    Self::resume_tab_if_needed(tab);
                                    let _ = tab.webview.webview().GoForward();
                                }
                            }
                        }
                    }
                }
            }
            "__tab_audio" => {
                let playing = v.get("playing").and_then(|x| x.as_bool()).unwrap_or(false);
                self.send_json(json!({
                    "op": "tab-audio",
                    "id": id,
                    "playing": playing
                }));
            }
            "__tab_status" => {
                if self.active_tab == id && self.fullscreen_tab.is_none() {
                    let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("");
                    self.show_overlay_status(text);
                }
            }
            "__check_fg" => {
                self.sync_foreground_focus();
            }
            "__tab_got_focus" => {
                self.sync_foreground_focus();
                if self.overlay_shown_at.elapsed() < Duration::from_millis(80) {
                    return;
                }
                if self.overlay_mode == 2 {
                    self.dismiss_overlay_perm(false);
                } else if self.overlay_mode == 3 {
                    self.hide_overlay();
                    self.send_json(json!({ "op": "overlay-suggest-close" }));
                }
            }
            "__key" => {
                if let Some(cmd) = v.get("key").and_then(|x| x.as_str()) {
                    if cmd == "__overlay_esc" {
                        if self.overlay_mode == 2 {
                            self.dismiss_overlay_perm(true);
                        } else if self.overlay_mode == 3 {
                            self.hide_overlay();
                            self.send_json(json!({ "op": "overlay-suggest-close" }));
                        }
                        return;
                    }
                    if cmd == "focus" && self.fullscreen_tab.is_some() {
                        self.exit_fullscreen_if_active();
                    }
                    if cmd == "zoom-in" || cmd == "zoom-out" || cmd == "zoom-reset" {
                        let tab_id = self.active_tab;
                        let reply = self.tabs.get_mut(&tab_id).map(|tab| {
                            let next = match cmd {
                                "zoom-in" => (tab.zoom * 100.0 + 10.0).min(200.0),
                                "zoom-out" => (tab.zoom * 100.0 - 10.0).max(50.0),
                                _ => 100.0,
                            };
                            tab.zoom = next / 100.0;
                            let _ = tab.webview.zoom(tab.zoom);
                            json!({
                                "op": "controls",
                                "id": tab_id,
                                "zoom": next.round() as u32,
                                "muted": if tab.muted { 1 } else { 0 }
                            })
                        });
                        if let Some(msg) = reply {
                            self.send_json(msg);
                        }
                    } else {
                        let from_chrome =
                            v.get("from_chrome").and_then(|x| x.as_bool()).unwrap_or(false);
                        if !from_chrome
                            && matches!(
                                cmd,
                                "focus"
                                    | "new"
                                    | "private"
                                    | "commands"
                                    | "history"
                                    | "downloads"
                                    | "switch"
                                    | "list"
                                    | "reading"
                            )
                        {
                            if let Some(chrome) = &self.chrome {
                                let _ = chrome.focus();
                            }
                        }
                        self.send_json(json!({ "op": "key", "key": cmd }));
                    }
                }
            }
            _ => {}
        }
    }
}

impl ApplicationHandler<IpcEvent> for KaseApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let saved_state = win_util::load_window_state(&self.data_root)
            .map(win_util::clamp_window_state);
        let mut attrs = Window::default_attributes()
            .with_title("KASE")
            .with_decorations(false)
            .with_visible(false)
            .with_min_inner_size(LogicalSize::new(640.0, 480.0));
        if let Some(st) = saved_state {
            self.saved_maximized = st.maximized;
            attrs = attrs
                .with_inner_size(PhysicalSize::new(st.width, st.height))
                .with_position(PhysicalPosition::new(st.x, st.y));
        } else {
            self.saved_maximized = false;
            attrs = attrs.with_inner_size(LogicalSize::new(1280.0, 800.0));
        }
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetSystemMetrics, SM_CXSMICON, SM_CYSMICON,
            };
            use winit::platform::windows::{IconExtWindows, WindowAttributesExtWindows};
            let sm_cx = unsafe { GetSystemMetrics(SM_CXSMICON) }.max(16) as u32;
            let sm_cy = unsafe { GetSystemMetrics(SM_CYSMICON) }.max(16) as u32;
            attrs = attrs.with_class_name("KASEMainWindow");
            let win_ic = Icon::from_resource(1, Some(PhysicalSize::new(sm_cx, sm_cy)))
                .ok()
                .or_else(load_window_icon);
            let bar_ic = Icon::from_resource(1, None)
                .ok()
                .or_else(load_window_icon);
            if let Some(ic) = win_ic {
                attrs = attrs.with_window_icon(Some(ic));
            }
            if let Some(ic) = bar_ic {
                attrs = attrs.with_taskbar_icon(Some(ic));
            }
        }
        #[cfg(not(target_os = "windows"))]
        if let Some(ic) = load_window_icon() {
            attrs = attrs.with_window_icon(Some(ic));
        }

        let window = match event_loop.create_window(attrs) {
            Ok(w) => w,
            Err(e) => {
                win_util::show_error_dialog(
                    "KASE — Errore finestra",
                    &format!("Impossibile creare la finestra principale di KASE:\n{e}"),
                );
                event_loop.exit();
                return;
            }
        };
        if let Some(st) = saved_state {
            self.last_normal_rect = Some((st.x, st.y, st.width, st.height));
        }

        win_util::set_oled_black_flag(self.app_config.oled_black);
        apply_native_win11_frame(&window);
        let proxy_appcmd = self.proxy.clone();
        win_util::set_appcommand_handler(move |dir| {
            let _ = proxy_appcmd.send_event(IpcEvent::Internal(json!({
                "op": "__mouse_nav",
                "dir": dir
            })));
        });

        let ui_dir = self.ui_dir.clone();
        let canon_ui = fs::canonicalize(&ui_dir)
            .map(strip_verbatim_prefix)
            .unwrap_or_else(|_| strip_verbatim_prefix(ui_dir.clone()));
        let canon_ui_ov = canon_ui.clone();
        let fav_cache_proto = self.fav_cache.clone();
        let volatile_proto = self.volatile_history.clone();
        let custom_bg_proto = self.custom_bg_mem.clone();
        let tab_preview_proto = self.tab_preview_mem.clone();
        let proxy = self.proxy.clone();
        let proxy_key = self.proxy.clone();
        let shutting_down_ipc = self.shutting_down.clone();
        let shutdown_session_buf_ipc = self.shutdown_session_buf.clone();
        let size = window.inner_size();
        let bg_rgba = self.base_bg_rgba();

        let proxy_chrome_crash = self.proxy.clone();
        let proxy_chrome_fg = self.proxy.clone();
        let chrome_args = self.browser_args_main.clone();
        let migrated_ls = migrate_legacy_chrome_localstorage(&window, &self.data_root);
        let chrome_builder = match self.normal_ctx.as_mut() {
            Some(ctx) => WebViewBuilder::new_with_web_context(ctx),
            None => WebViewBuilder::new(),
        };
        let mut chrome_builder = chrome_builder
            .with_bounds(Rect {
                position: LogicalPosition::new(0.0, 0.0).into(),
                size: PhysicalSize::new(size.width, size.height).into(),
            })
            .with_background_color(bg_rgba)
            .with_additional_browser_args(&chrome_args)
            .with_browser_extensions_enabled(true)
            .with_browser_accelerator_keys(false);
        if let Some(ls_json) = migrated_ls {
            let init_js = format!(
                "(function(){{try{{const d={ls_json};for(const k in d){{if(Object.prototype.hasOwnProperty.call(d,k)&&localStorage.getItem(k)===null&&d[k]!==null)localStorage.setItem(k,String(d[k]));}}}}catch{{}}}})();"
            );
            chrome_builder = chrome_builder.with_initialization_script(&init_js);
        }
        let chrome = chrome_builder
            .with_asynchronous_custom_protocol("kase".into(), move |_id, req, responder| {
                let raw_path = req.uri().path();
                if raw_path == "/tab-preview" {
                    let data = tab_preview_proto
                        .lock()
                        .ok()
                        .and_then(|g| g.clone());
                    match data {
                        Some(bytes) => {
                            if let Ok(resp) = Response::builder()
                                .status(200)
                                .header("Content-Type", "image/jpeg")
                                .header("Cache-Control", "no-store")
                                .body(Cow::Owned(bytes))
                            {
                                responder.respond(resp);
                            }
                        }
                        None => {
                            if let Ok(resp) = Response::builder()
                                .status(404)
                                .header("Cache-Control", "no-store")
                                .body(Cow::Owned(Vec::new()))
                            {
                                responder.respond(resp);
                            }
                        }
                    }
                    return;
                }
                if raw_path == "/custom-bg" {
                    let data = custom_bg_proto
                        .lock()
                        .ok()
                        .and_then(|g| g.clone());
                    match data {
                        Some(bytes) => {
                            if let Ok(resp) = Response::builder()
                                .status(200)
                                .header("Content-Type", "image/webp")
                                .header("Cache-Control", "no-store")
                                .body(Cow::Owned(bytes))
                            {
                                responder.respond(resp);
                            }
                        }
                        None => {
                            if let Ok(resp) = Response::builder()
                                .status(404)
                                .header("Cache-Control", "no-store")
                                .body(Cow::Owned(Vec::new()))
                            {
                                responder.respond(resp);
                            }
                        }
                    }
                    return;
                }
                if raw_path == "/favicon" {
                    if volatile_proto.load(Ordering::Relaxed) {
                        if let Ok(resp) = Response::builder()
                            .status(404)
                            .header("Cache-Control", "no-store")
                            .body(Cow::Owned(Vec::new()))
                        {
                            responder.respond(resp);
                        }
                        return;
                    }
                    let host = req
                        .uri()
                        .query()
                        .and_then(|q| {
                            q.split('&').find_map(|kv| kv.strip_prefix("host="))
                        })
                        .map(percent_decode)
                        .map(|s| favicon_cache::normalize_host(&s))
                        .unwrap_or_default();
                    if !favicon_cache::is_safe_host(&host) {
                        if let Ok(resp) = Response::builder().status(400).body(Cow::Owned(Vec::new())) {
                            responder.respond(resp);
                        }
                        return;
                    }
                    // Cache locale persistente (RAM + disco LRU). ZERO richieste di rete esterne.
                    if let Some((bytes, mime)) = fav_cache_proto.get(&host) {
                        if let Ok(resp) = Response::builder()
                            .status(200)
                            .header("Content-Type", mime)
                            .header("Cache-Control", "no-cache")
                            .body(Cow::Owned(bytes))
                        {
                            responder.respond(resp);
                        }
                        return;
                    }
                    if let Ok(resp) = Response::builder()
                        .status(404)
                        .header("Cache-Control", "no-store")
                        .body(Cow::Owned(Vec::new()))
                    {
                        responder.respond(resp);
                    }
                    return;
                }

                let decoded = percent_decode(raw_path);
                let rel_no_q = decoded.split('?').next().unwrap_or("");
                let rel = rel_no_q.trim_start_matches('/');
                let rel = if rel.is_empty() { "index.html" } else { rel };
                if !is_safe_rel_path(rel) {
                    if let Ok(resp) = Response::builder().status(403).body(Cow::Owned(Vec::new())) {
                        responder.respond(resp);
                    }
                    return;
                }
                match get_embedded_ui(rel) {
                    Some(bytes) => {
                        if let Ok(resp) = Response::builder()
                            .status(200)
                            .header("Content-Type", content_type(rel))
                            .body(Cow::Borrowed(bytes))
                        {
                            responder.respond(resp);
                        }
                    }
                    None => {
                        if let Ok(resp) = Response::builder().status(404).body(Cow::Owned(Vec::new())) {
                            responder.respond(resp);
                        }
                    }
                }
            })
            .with_navigation_handler(|target| {
                let low = target.to_ascii_lowercase();
                low.starts_with("http://kase.localhost/")
                    || low.starts_with("https://kase.localhost/")
                    || low.starts_with("kase://localhost/")
            })
            .with_ipc_handler(move |req| {
                let origin = req.uri().to_string().to_ascii_lowercase();
                if !(origin.starts_with("http://kase.localhost/")
                    || origin.starts_with("https://kase.localhost/")
                    || origin.starts_with("kase://localhost/"))
                {
                    return;
                }
                let body = req.body();
                if body.len() <= MAX_IPC_BYTES {
                    if shutting_down_ipc.load(Ordering::Relaxed) && body.contains("\"session-save\"") {
                        if let Ok(mut q) = shutdown_session_buf_ipc.lock() {
                            q.push(body.to_string());
                        }
                    } else {
                        let _ = proxy.send_event(IpcEvent::FromUi(body.to_string()));
                    }
                }
            })
            .with_url("kase://localhost/index.html")
            .build_as_child(&window);
        let chrome = match chrome {
            Ok(c) => c,
            Err(e) => {
                win_util::show_error_dialog(
                    "KASE — Errore WebView2",
                    &format!(
                        "Impossibile inizializzare Microsoft Edge WebView2 Runtime:\n{e}\n\nVerifica che WebView2 Runtime sia installato correttamente."
                    ),
                );
                event_loop.exit();
                return;
            }
        };
        let _ = chrome.set_memory_usage_level(MemoryUsageLevel::Low);

        // Disattiva menu tasto destro nativo di Edge su chrome (solo Taglia/Copia/Incolla negli input).
        context_menu::attach_chrome_context_menu(&chrome.webview());

        // Acceleratori tastiera anche quando ha il focus l'interfaccia chrome.
        attach_accelerator_handler(
            &chrome.controller(),
            proxy_key,
            true,
            self.overlay_mode_atomic.clone(),
        );

        // Monitoraggio focus reale su child HWND chrome: garantisce 0% GPU appena un'altra app va in primo piano.
        let mut chrome_fg_tok = 0i64;
        let p_c_got = proxy_chrome_fg.clone();
        let chrome_got_h = FocusChangedEventHandler::create(Box::new(move |_sender, _args| {
            let _ = p_c_got.send_event(IpcEvent::Internal(json!({ "op": "__check_fg" })));
            Ok(())
        }));
        let p_c_lost = proxy_chrome_fg;
        let chrome_lost_h = FocusChangedEventHandler::create(Box::new(move |_sender, _args| {
            let _ = p_c_lost.send_event(IpcEvent::Internal(json!({ "op": "__check_fg" })));
            Ok(())
        }));
        unsafe {
            let _ = chrome.controller().add_GotFocus(&chrome_got_h, &mut chrome_fg_tok);
            let _ = chrome.controller().add_LostFocus(&chrome_lost_h, &mut chrome_fg_tok);
        }

        // Recovery automatico se il processo renderer dell'UI chrome crasha.
        let mut chrome_crash_token = 0i64;
        let chrome_crash_h = ProcessFailedEventHandler::create(Box::new(move |_sender, args| {
            let mut fatal = true;
            if let Some(a) = args {
                unsafe {
                    let mut kind = Default::default();
                    if a.ProcessFailedKind(&mut kind).is_ok() {
                        fatal = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                            || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED;
                    }
                }
            }
            if fatal {
                let _ = proxy_chrome_crash
                    .send_event(IpcEvent::Internal(json!({ "op": "__chrome_crashed" })));
            }
            Ok(())
        }));
        unsafe {
            let _ = chrome
                .webview()
                .add_ProcessFailed(&chrome_crash_h, &mut chrome_crash_token);
        }

        // Unico ambiente WebView2 condiviso (`Main`) per chrome, overlay e schede (1 solo WebView2 Manager).
        let shared_env = chrome.environment();
        self.normal_env = Some(shared_env.clone());
        let (overlay_window, overlay_webview) =
            self.create_overlay_surface(event_loop, &window, &canon_ui_ov, shared_env);

        self.last_chrome_rect = (0, 0, size.width, size.height);
        self.chrome_visible = true;
        self.window = Some(window);
        self.chrome = Some(chrome);
        self.overlay_window = overlay_window;
        self.overlay_webview = overlay_webview;
        self.update_layout(true);

        // Fallback di sicurezza (~600ms): garantisce che la finestra diventi visibile anche se `ui-ready` ritarda.
        let reveal_proxy = self.proxy.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(600));
            let _ = reveal_proxy
                .send_event(IpcEvent::Internal(json!({ "op": "__show_window_fallback" })));
        });
    }

    fn user_event(&mut self, event_loop: &ActiveEventLoop, event: IpcEvent) {
        match event {
            IpcEvent::FromUi(raw) => self.handle_ui_msg(event_loop, raw),
            IpcEvent::FromOverlay(raw) => self.handle_overlay_msg(raw),
            IpcEvent::Internal(v) => self.handle_internal(event_loop, v),
            IpcEvent::PermissionRequest {
                seq,
                tab_id,
                kind,
                origin,
            } => {
                // Evita spoofing dei permessi in fullscreen video.
                if self.fullscreen_tab.is_some() {
                    self.exit_fullscreen_if_active();
                }
                self.send_json(json!({
                    "op": "ask",
                    "seq": seq,
                    "tab": tab_id,
                    "kind": kind,
                    "origin": origin
                }));
            }
        }
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        window_id: WindowId,
        event: WindowEvent,
    ) {
        let is_overlay = self
            .overlay_window
            .as_ref()
            .map(|w| w.id() == window_id)
            .unwrap_or(false);
        if is_overlay {
            match event {
                WindowEvent::Focused(true) => {
                    if self.overlay_mode == 2 {
                        self.overlay_perm_got_focus = true;
                    }
                    self.sync_foreground_focus();
                }
                WindowEvent::Focused(false) => {
                    if self.overlay_mode == 2
                        && (self.overlay_perm_got_focus
                            || self.overlay_shown_at.elapsed() > Duration::from_millis(200))
                    {
                        self.dismiss_overlay_perm(false);
                    }
                    self.sync_foreground_focus();
                }
                WindowEvent::CloseRequested => {
                    if self.overlay_mode == 2 {
                        self.dismiss_overlay_perm(true);
                    } else {
                        self.hide_overlay();
                    }
                }
                _ => {}
            }
            return;
        }

        match event {
            WindowEvent::CloseRequested => {
                self.shutdown(event_loop);
            }
            WindowEvent::Resized(sz) => {
                let minimized = sz.width < 320 || sz.height < 240;
                if !minimized && self.fullscreen_tab.is_none() {
                    if let Some(w) = &self.window {
                        if !w.is_maximized() && sz.width >= 640 && sz.height >= 480 {
                            let pos = w.outer_position().unwrap_or(PhysicalPosition::new(100, 80));
                            self.last_normal_rect = Some((pos.x, pos.y, sz.width, sz.height));
                        }
                    }
                }
                self.update_layout(!minimized);
            }
            WindowEvent::ScaleFactorChanged { .. } => {
                self.update_layout(true);
                self.notify_position_changed();
            }
            WindowEvent::Moved(pos) => {
                if self.fullscreen_tab.is_none() {
                    if let Some(w) = &self.window {
                        let sz = w.inner_size();
                        if !w.is_maximized() && sz.width >= 640 && sz.height >= 480 {
                            self.last_normal_rect = Some((pos.x, pos.y, sz.width, sz.height));
                        }
                    }
                }
                self.notify_position_changed();
            }
            WindowEvent::Occluded(occ) => {
                self.occluded = occ;
                self.update_layout(false);
            }
            WindowEvent::Focused(focused) => {
                self.sync_foreground_focus();
                if focused && self.last_sent_focused {
                    if self.overlay_mode == 2
                        && (self.overlay_perm_got_focus
                            || self.overlay_shown_at.elapsed() > Duration::from_millis(200))
                    {
                        self.dismiss_overlay_perm(false);
                    }
                    // Ripristina focus alla pagina solo se il focus Win32 è rimasto sul frame padre
                    // (es. Alt+Tab), mai se l'utente ha cliccato barra indirizzi o toolbar di chrome.
                    if let Some(w) = &self.window {
                        if is_window_itself_focused(w) {
                            self.focus_active_surface();
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

impl KaseApp {
    fn create_overlay_surface(
        &mut self,
        event_loop: &ActiveEventLoop,
        main_window: &Window,
        canon_ui: &Path,
        chrome_env: ICoreWebView2Environment,
    ) -> (Option<Window>, Option<WebView>) {
        #[cfg(target_os = "windows")]
        let attrs = {
            use winit::platform::windows::WindowAttributesExtWindows;
            let mut a = Window::default_attributes()
                .with_title("KASE Overlay")
                .with_class_name("KASEOverlayWindow")
                .with_decorations(false)
                .with_resizable(false)
                .with_transparent(true)
                .with_visible(false)
                .with_active(false)
                .with_skip_taskbar(true)
                .with_inner_size(LogicalSize::new(380.0, 68.0));
            if let Some(hwnd) = get_window_hwnd(main_window) {
                a = a.with_owner_window(hwnd);
            }
            a
        };
        #[cfg(not(target_os = "windows"))]
        let attrs = Window::default_attributes()
            .with_title("KASE Overlay")
            .with_decorations(false)
            .with_resizable(false)
            .with_transparent(true)
            .with_visible(false)
            .with_active(false)
            .with_inner_size(LogicalSize::new(380.0, 68.0));

        let Ok(ov_win) = event_loop.create_window(attrs) else {
            return (None, None);
        };
        configure_overlay_exstyle(&ov_win, true, true);

        let _ui_dir = canon_ui.to_path_buf();
        let proxy_ipc = self.proxy.clone();
        let proxy_ov_crash = self.proxy.clone();
        let ov_size = ov_win.inner_size();
        let built = WebViewBuilder::new()
            .with_environment(chrome_env)
            .with_bounds(Rect {
                position: PhysicalPosition::new(0, 0).into(),
                size: PhysicalSize::new(ov_size.width.max(1), ov_size.height.max(1)).into(),
            })
            .with_transparent(true)
            .with_visible(false)
            .with_additional_browser_args(&self.browser_args_main)
            .with_browser_accelerator_keys(false)
            .with_asynchronous_custom_protocol("kase".into(), move |_id, req, responder| {
                let respond = |status: u16, ct: Option<&str>, body: Vec<u8>| {
                    let mut b = Response::builder().status(status);
                    if let Some(c) = ct {
                        b = b.header("Content-Type", c);
                    }
                    if let Ok(resp) = b.body(Cow::Owned(body)) {
                        responder.respond(resp);
                    }
                };
                let decoded = percent_decode(req.uri().path());
                let rel_no_q = decoded.split('?').next().unwrap_or("");
                let rel = rel_no_q.trim_start_matches('/');
                let rel = if rel.is_empty() { "overlay.html" } else { rel };
                if !is_safe_rel_path(rel) {
                    respond(403, None, Vec::new());
                    return;
                }
                match get_embedded_ui(rel) {
                    Some(bytes) => respond(200, Some(content_type(rel)), bytes.to_vec()),
                    None => respond(404, None, Vec::new()),
                }
            })
            .with_navigation_handler(|target| {
                let low = target.to_ascii_lowercase();
                low.starts_with("http://kase.localhost/")
                    || low.starts_with("https://kase.localhost/")
                    || low.starts_with("kase://localhost/")
            })
            .with_ipc_handler(move |req| {
                let origin = req.uri().to_string().to_ascii_lowercase();
                if !(origin.starts_with("http://kase.localhost/")
                    || origin.starts_with("https://kase.localhost/")
                    || origin.starts_with("kase://localhost/"))
                {
                    return;
                }
                let body = req.body();
                if body.len() <= 65_536 {
                    let _ = proxy_ipc.send_event(IpcEvent::FromOverlay(body.to_string()));
                }
            })
            .with_url("kase://localhost/overlay.html")
            .build_as_child(&ov_win);

        match built {
            Ok(wv) => {
                // Recovery automatico se il processo renderer dell'overlay crasha o si resetta la GPU.
                let mut ov_crash_token = 0i64;
                let ov_crash_h = ProcessFailedEventHandler::create(Box::new(move |_sender, args| {
                    let mut fatal = true;
                    if let Some(a) = args {
                        unsafe {
                            let mut kind = Default::default();
                            if a.ProcessFailedKind(&mut kind).is_ok() {
                                fatal = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                                    || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED;
                            }
                        }
                    }
                    if fatal {
                        let _ = proxy_ov_crash
                            .send_event(IpcEvent::Internal(json!({ "op": "__overlay_crashed" })));
                    }
                    Ok(())
                }));
                unsafe {
                    let _ = wv
                        .webview()
                        .add_ProcessFailed(&ov_crash_h, &mut ov_crash_token);
                }
                let _ = wv.set_memory_usage_level(MemoryUsageLevel::Low);
                let _ = wv.set_visible(false);
                (Some(ov_win), Some(wv))
            }
            Err(_) => (None, None),
        }
    }
}

fn tab_nav_state(webview: &WebView) -> (bool, bool) {
    unsafe {
        let mut back = windows::core::BOOL(0);
        let mut next = windows::core::BOOL(0);
        let _ = webview.webview().CanGoBack(&mut back);
        let _ = webview.webview().CanGoForward(&mut next);
        (back.as_bool(), next.as_bool())
    }
}

fn apply_webview_bg_color(wv: &WebView, rgba: (u8, u8, u8, u8)) {
    unsafe {
        if let Ok(c2) = wv.controller().cast::<ICoreWebView2Controller2>() {
            let _ = c2.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
                A: rgba.3,
                R: rgba.0,
                G: rgba.1,
                B: rgba.2,
            });
        }
    }
}

fn apply_script_setting(webview: &WebView, enabled: bool) -> bool {
    unsafe {
        webview
            .webview()
            .Settings()
            .and_then(|s| s.SetIsScriptEnabled(enabled))
            .is_ok()
    }
}

fn attach_accelerator_handler(
    controller: &ICoreWebView2Controller,
    proxy: EventLoopProxy<IpcEvent>,
    is_chrome: bool,
    overlay_mode_atomic: Arc<AtomicU8>,
) {
    let mut token = 0i64;
    let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_sender, args| {
        let Some(args) = args else {
            return Ok(());
        };
        unsafe {
            let mut kind = Default::default();
            args.KeyEventKind(&mut kind)?;
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
            {
                return Ok(());
            }
            let mut vk = 0u32;
            args.VirtualKey(&mut vk)?;
            let ctrl = (GetKeyState(VK_CONTROL as i32) as u16 & 0x8000) != 0;
            let shift = (GetKeyState(VK_SHIFT as i32) as u16 & 0x8000) != 0;
            let alt = (GetKeyState(VK_MENU as i32) as u16 & 0x8000) != 0;

            let cmd = match (ctrl, shift, alt, vk) {
                (false, false, false, 0x1B)
                    if {
                        let m = overlay_mode_atomic.load(Ordering::Relaxed);
                        m == 2 || (m == 3 && !is_chrome)
                    } =>
                {
                    Some("__overlay_esc")
                }
                (true, false, false, 0x54) => Some("new"),       // Ctrl+T
                (true, false, false, 0x57) => Some("close"),     // Ctrl+W
                (true, false, false, 0x4C) => Some("focus"),     // Ctrl+L
                (true, false, false, 0x4B) => Some("commands"),  // Ctrl+K Command Palette
                (false, false, true, 0x44) => Some("focus"),     // Alt+D
                (true, true, false, 0x43) => Some("copy-url"),   // Ctrl+Shift+C
                (true, false, false, 0x52)
                | (true, true, false, 0x52)
                | (false, false, false, 0x74)
                | (false, true, false, 0x74)
                | (true, false, false, 0x74) => Some("reload"),  // Ctrl+R / Ctrl+Shift+R / F5 / Shift+F5 / Ctrl+F5
                (true, false, false, 0x44) => Some("favorite"),  // Ctrl+D
                (true, false, false, 0x48) => Some("history"),   // Ctrl+H
                (true, false, false, 0x4A) => Some("downloads"), // Ctrl+J
                (true, false, false, 0x4D) if is_chrome => Some("mute"), // Ctrl+M solo su chrome (libero per Docs/Slides)
                (true, false, false, 0x09) => Some("cycle"),     // Ctrl+Tab
                (true, true, false, 0x09) => Some("prev"),       // Ctrl+Shift+Tab
                (true, true, false, 0x54) => Some("reopen"),     // Ctrl+Shift+T
                (true, true, false, 0x4E) => Some("private"),    // Ctrl+Shift+N
                (true, true, false, 0x50) => Some("commands"),   // Ctrl+Shift+P
                (true, true, false, 0x41) => Some("switch"),     // Ctrl+Shift+A
                (true, true, false, 0x42) => Some("reading"),    // Ctrl+Shift+B
                (true, true, false, 0x4F) => Some("list"),       // Ctrl+Shift+O
                (false, false, true, 0x25) => Some("back"),      // Alt+Left
                (false, false, true, 0x27) => Some("next"),      // Alt+Right
                (false, false, true, 0x24) => Some("home"),      // Alt+Home
                (true, _, false, 0xBB) | (true, false, false, 0x6B) => Some("zoom-in"),
                (true, false, false, 0xBD) | (true, false, false, 0x6D) => Some("zoom-out"),
                (true, false, false, 0x30) | (true, false, false, 0x60) => Some("zoom-reset"),
                (true, false, false, k) if (0x31..=0x39).contains(&k) => match k {
                    0x31 => Some("1"),
                    0x32 => Some("2"),
                    0x33 => Some("3"),
                    0x34 => Some("4"),
                    0x35 => Some("5"),
                    0x36 => Some("6"),
                    0x37 => Some("7"),
                    0x38 => Some("8"),
                    0x39 => Some("9"),
                    _ => None,
                },
                _ => None,
            };

            if let Some(c) = cmd {
                let _ = args.SetHandled(true);
                let _ = proxy.send_event(IpcEvent::Internal(json!({
                    "op": "__key",
                    "key": c,
                    "from_chrome": is_chrome
                })));
            }
        }
        Ok(())
    }));
    unsafe {
        let _ = controller.add_AcceleratorKeyPressed(&handler, &mut token);
    }
}

fn emit_favicon_if_valid(
    tab_id: u64,
    is_private: bool,
    host: &str,
    bytes: Vec<u8>,
    proxy: &EventLoopProxy<IpcEvent>,
    direct_cache: &Option<Arc<favicon_cache::FaviconCache>>,
) -> bool {
    let Some((mime, _ext)) = favicon_cache::detect_safe_raster(&bytes) else {
        return false;
    };
    if !is_private {
        if let Some(cache) = direct_cache {
            let _ = cache.put(host, bytes.clone());
        }
    }
    let b64 = base64_encode(&bytes);
    let _ = proxy.send_event(IpcEvent::Internal(json!({
        "op": "__favicon_ready",
        "id": tab_id,
        "private": is_private,
        "host": host,
        "mime": mime,
        "data": b64
    })));
    true
}

fn request_tab_favicon(
    tab_id: u64,
    is_private: bool,
    wv: &ICoreWebView2,
    proxy: EventLoopProxy<IpcEvent>,
    direct_cache: Option<Arc<favicon_cache::FaviconCache>>,
) {
    let Ok(wv15) = wv.cast::<ICoreWebView2_15>() else {
        return;
    };
    let host = unsafe {
        let mut uri_ptr = windows::core::PWSTR::null();
        if wv.Source(&mut uri_ptr).is_err() || uri_ptr.is_null() {
            return;
        }
        let src = take_pwstr(uri_ptr);
        if !src.starts_with("http://") && !src.starts_with("https://") {
            return;
        }
        match shield::extract_host(&src) {
            Some(h) => {
                let norm = favicon_cache::normalize_host(&h);
                if favicon_cache::is_safe_host(&norm) {
                    norm
                } else {
                    return;
                }
            }
            None => return,
        }
    };
    let wv15_fb = wv15.clone();
    let host_fb = host.clone();
    let proxy_fb = proxy.clone();
    let cache_fb = direct_cache.clone();
    let handler = GetFaviconCompletedHandler::create(Box::new(move |hr, stream_opt| {
        if hr.is_ok() {
            if let Some(stream) = stream_opt {
                if let Some(bytes) =
                    win_util::read_com_istream_limited(&stream, favicon_cache::MAX_FAVICON_BYTES)
                {
                    if emit_favicon_if_valid(
                        tab_id,
                        is_private,
                        &host,
                        bytes,
                        &proxy,
                        &direct_cache,
                    ) {
                        return Ok(());
                    }
                }
            }
        }
        // Fallback JPEG per icone che non restituiscono uno stream PNG valido.
        let h_fb = host_fb.clone();
        let p_fb = proxy_fb.clone();
        let c_fb = cache_fb.clone();
        let fallback_handler = GetFaviconCompletedHandler::create(Box::new(move |hr2, s2_opt| {
            if hr2.is_err() {
                return Ok(());
            }
            let Some(s2) = s2_opt else {
                return Ok(());
            };
            let Some(bytes2) =
                win_util::read_com_istream_limited(&s2, favicon_cache::MAX_FAVICON_BYTES)
            else {
                return Ok(());
            };
            let _ = emit_favicon_if_valid(tab_id, is_private, &h_fb, bytes2, &p_fb, &c_fb);
            Ok(())
        }));
        unsafe {
            let _ = wv15_fb.GetFavicon(COREWEBVIEW2_FAVICON_IMAGE_FORMAT_JPEG, &fallback_handler);
        }
        Ok(())
    }));
    unsafe {
        let _ = wv15.GetFavicon(COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG, &handler);
    }
}

fn attach_webview2_handlers(
    id: u64,
    is_private: bool,
    webview: &WebView,
    proxy: EventLoopProxy<IpcEvent>,
    _only_https: Arc<AtomicBool>,
    protect: Arc<AtomicU8>,
    perm_seq: Arc<AtomicU64>,
    overlay_mode_atomic: Arc<AtomicU8>,
    shield: Arc<shield::ShieldEngine>,
) {
    let wv = webview.webview();
    let ctrl = webview.controller();
    attach_accelerator_handler(&ctrl, proxy.clone(), false, overlay_mode_atomic.clone());
    context_menu::attach_tab_context_menu(&wv);

    let mut token = 0i64;

    // GotFocus: chiude istantaneamente i suggerimenti barra indirizzi quando l'utente clicca sulla pagina web.
    let p_focus = proxy.clone();
    let focus_handler = FocusChangedEventHandler::create(Box::new(move |_sender, _args| {
        let _ = p_focus.send_event(IpcEvent::Internal(json!({ "op": "__tab_got_focus" })));
        Ok(())
    }));
    let p_lost = proxy.clone();
    let lost_handler = FocusChangedEventHandler::create(Box::new(move |_sender, _args| {
        let _ = p_lost.send_event(IpcEvent::Internal(json!({ "op": "__check_fg" })));
        Ok(())
    }));
    unsafe {
        let _ = ctrl.add_GotFocus(&focus_handler, &mut token);
        let _ = ctrl.add_LostFocus(&lost_handler, &mut token);
    }

    // ZoomFactorChanged (sincronizza Ctrl+rotella e pinch-to-zoom con il badge #scale)
    let p_zoom = proxy.clone();
    let zoom_handler = ZoomFactorChangedEventHandler::create(Box::new(move |sender, _args| {
        if let Some(c) = sender {
            unsafe {
                let mut factor = 1.0f64;
                if c.ZoomFactor(&mut factor).is_ok() {
                    let _ = p_zoom.send_event(IpcEvent::Internal(json!({
                        "op": "__zoom",
                        "id": id,
                        "factor": factor
                    })));
                }
            }
        }
        Ok(())
    }));
    unsafe {
        let _ = ctrl.add_ZoomFactorChanged(&zoom_handler, &mut token);
    }

    // SourceChanged (navigazioni SPA come YouTube)
    let p_src = proxy.clone();
    let src_handler = SourceChangedEventHandler::create(Box::new(move |sender, _args| {
        if let Some(w) = sender {
            unsafe {
                let mut uri = windows::core::PWSTR::null();
                if w.Source(&mut uri).is_ok() && !uri.is_null() {
                    let s = take_pwstr(uri);
                    let _ = p_src.send_event(IpcEvent::Internal(json!({
                        "op": "__source",
                        "id": id,
                        "url": s
                    })));
                }
            }
        }
        Ok(())
    }));
    unsafe {
        let _ = wv.add_SourceChanged(&src_handler, &mut token);
    }

    // NavigationStarting: strip tracking params solo su navigazioni GET (senza Content-Type/Content-Length).
    let p_nav_start = proxy.clone();
    let shield_nav_start = shield;
    let ov_nav_start = overlay_mode_atomic;
    let nav_start_handler =
        NavigationStartingEventHandler::create(Box::new(move |_sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            unsafe {
                let mut cancelled = windows::core::BOOL(0);
                if args.Cancel(&mut cancelled).is_ok() && cancelled.as_bool() {
                    return Ok(());
                }
                if ov_nav_start.load(Ordering::Relaxed) == 4 {
                    let _ = p_nav_start.send_event(IpcEvent::Internal(json!({
                        "op": "__tab_status",
                        "id": id,
                        "text": ""
                    })));
                }
                let mut uri_ptr = windows::core::PWSTR::null();
                if args.Uri(&mut uri_ptr).is_err() || uri_ptr.is_null() {
                    return Ok(());
                }
                let uri = take_pwstr(uri_ptr);
                let low = uri.to_ascii_lowercase();
                if !(low.starts_with("http://") || low.starts_with("https://")) {
                    return Ok(());
                }
                let is_body_nav = args
                    .RequestHeaders()
                    .map(|headers| {
                        let mut has_ct = windows::core::BOOL(0);
                        let mut has_cl = windows::core::BOOL(0);
                        let ct = HSTRING::from("Content-Type");
                        let cl = HSTRING::from("Content-Length");
                        let _ = headers.Contains(PCWSTR(ct.as_ptr()), &mut has_ct);
                        let _ = headers.Contains(PCWSTR(cl.as_ptr()), &mut has_cl);
                        has_ct.as_bool() || has_cl.as_bool()
                    })
                    .unwrap_or(false);
                if is_body_nav {
                    return Ok(());
                }
                if let Some(clean) = shield_nav_start.strip_url_for_tab(id, &uri) {
                    if clean != uri {
                        let _ = args.SetCancel(true);
                        let _ = p_nav_start.send_event(IpcEvent::Internal(json!({
                            "op": "__nav_clean",
                            "id": id,
                            "url": clean
                        })));
                    }
                }
            }
            Ok(())
        }));
    unsafe {
        let _ = wv.add_NavigationStarting(&nav_start_handler, &mut token);
    }

    // FaviconChanged (ICoreWebView2_15): estrazione nativa favicon senza fetch esterni.
    if let Ok(wv15) = wv.cast::<ICoreWebView2_15>() {
        let p_fav = proxy.clone();
        let fav_handler = FaviconChangedEventHandler::create(Box::new(move |sender, _args| {
            if let Some(w) = sender {
                request_tab_favicon(id, is_private, &w, p_fav.clone(), None);
            }
            Ok(())
        }));
        unsafe {
            let _ = wv15.add_FaviconChanged(&fav_handler, &mut token);
        }
    }

    // StatusBarTextChanged (ICoreWebView2_12): disabilita la barra nativa e usa la pillola click-through KASE.
    unsafe {
        if let Ok(settings) = wv.Settings() {
            let _ = settings.SetIsStatusBarEnabled(false);
        }
    }
    if let Ok(wv12) = wv.cast::<ICoreWebView2_12>() {
        let p_status = proxy.clone();
        let status_handler = StatusBarTextChangedEventHandler::create(Box::new(move |sender, _args| {
            if let Some(w) = sender {
                if let Ok(w12) = w.cast::<ICoreWebView2_12>() {
                    unsafe {
                        let mut ptr = windows::core::PWSTR::null();
                        let text = if w12.StatusBarText(&mut ptr).is_ok() && !ptr.is_null() {
                            take_pwstr(ptr)
                        } else {
                            String::new()
                        };
                        let _ = p_status.send_event(IpcEvent::Internal(json!({
                            "op": "__tab_status",
                            "id": id,
                            "text": text
                        })));
                    }
                }
            }
            Ok(())
        }));
        unsafe {
            let _ = wv12.add_StatusBarTextChanged(&status_handler, &mut token);
        }
    }

    // IsDocumentPlayingAudioChanged (ICoreWebView2_8): indicatore audio live sulla scheda.
    if let Ok(wv8) = wv.cast::<ICoreWebView2_8>() {
        let p_audio = proxy.clone();
        let audio_handler =
            IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |sender, _args| {
                if let Some(w) = sender {
                    if let Ok(w8) = w.cast::<ICoreWebView2_8>() {
                        unsafe {
                            let mut playing = windows::core::BOOL(0);
                            if w8.IsDocumentPlayingAudio(&mut playing).is_ok() {
                                let _ = p_audio.send_event(IpcEvent::Internal(json!({
                                    "op": "__tab_audio",
                                    "id": id,
                                    "playing": playing.as_bool()
                                })));
                            }
                        }
                    }
                }
                Ok(())
            }));
        unsafe {
            let _ = wv8.add_IsDocumentPlayingAudioChanged(&audio_handler, &mut token);
        }
    }

    // NavigationCompleted (successo reale / errori TLS & rete; preserva pagine HTTP 4xx/5xx e Cloudflare)
    let p_done = proxy.clone();
    let done_handler = NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
        if let Some(a) = args {
            unsafe {
                let mut ok = windows::core::BOOL(0);
                let mut status = Default::default();
                let mut http_code = 0i32;
                let _ = a.IsSuccess(&mut ok);
                let _ = a.WebErrorStatus(&mut status);
                if let Ok(a2) = a.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
                    let _ = a2.HttpStatusCode(&mut http_code);
                }
                let is_ok = ok.as_bool();
                let _ = p_done.send_event(IpcEvent::Internal(json!({
                    "op": "__completed",
                    "id": id,
                    "ok": is_ok,
                    "reason": status.0,
                    "http": http_code
                })));
                if is_ok {
                    if let Some(w) = sender {
                        request_tab_favicon(id, is_private, &w, p_done.clone(), None);
                    }
                }
            }
        }
        Ok(())
    }));
    unsafe {
        let _ = wv.add_NavigationCompleted(&done_handler, &mut token);
    }

    // ProcessFailed (distrugge la scheda solo per crash del browser/renderer principale, non GPU TDR o iframe)
    let p_crash = proxy.clone();
    let crash_handler = ProcessFailedEventHandler::create(Box::new(move |_sender, args| {
        let mut fatal = true;
        if let Some(a) = args {
            unsafe {
                let mut kind = Default::default();
                if a.ProcessFailedKind(&mut kind).is_ok() {
                    fatal = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                        || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED;
                }
            }
        }
        if fatal {
            let _ = p_crash.send_event(IpcEvent::Internal(json!({
                "op": "__crashed",
                "id": id
            })));
        }
        Ok(())
    }));
    unsafe {
        let _ = wv.add_ProcessFailed(&crash_handler, &mut token);
    }

    // ContainsFullScreenElementChanged (fullscreen video HTML5)
    let p_fs = proxy.clone();
    let fs_handler =
        ContainsFullScreenElementChangedEventHandler::create(Box::new(move |sender, _args| {
            if let Some(w) = sender {
                unsafe {
                    let mut fs = windows::core::BOOL(0);
                    if w.ContainsFullScreenElement(&mut fs).is_ok() {
                        let _ = p_fs.send_event(IpcEvent::Internal(json!({
                            "op": "__fullscreen",
                            "id": id,
                            "on": fs.as_bool()
                        })));
                    }
                }
            }
            Ok(())
        }));
    unsafe {
        let _ = wv.add_ContainsFullScreenElementChanged(&fs_handler, &mut token);
    }

    // PermissionRequested (nega geolocalizzazione, rispetta protezione massima per cam/mic)
    let p_perm = proxy.clone();
    let perm_handler: ICoreWebView2PermissionRequestedEventHandler =
        PermissionRequestedEventHandler::create(Box::new(move |_sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            unsafe {
                let mut kind = Default::default();
                args.PermissionKind(&mut kind)?;
                if kind == COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION {
                    let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
                    return Ok(());
                }
                let dev_kind: u8 = if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                    1
                } else if kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA {
                    2
                } else {
                    return Ok(());
                };
                if protect.load(Ordering::Relaxed) >= 2 {
                    let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
                    return Ok(());
                }
                if let Ok(a3) = args.cast::<ICoreWebView2PermissionRequestedEventArgs3>() {
                    let _ = a3.SetSavesInProfile(false);
                }
                let mut uri = windows::core::PWSTR::null();
                let uri_str = if args.Uri(&mut uri).is_ok() && !uri.is_null() {
                    take_pwstr(uri)
                } else {
                    String::new()
                };
                if !uri_str.to_ascii_lowercase().starts_with("https://") {
                    let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
                    return Ok(());
                }
                let origin = extract_origin(&uri_str);
                let seq = perm_seq.fetch_add(1, Ordering::Relaxed);
                let deferral = args.GetDeferral().ok();
                PENDING_PERMS.with(|cell| {
                    cell.borrow_mut().insert(
                        seq,
                        PendingPermission {
                            tab_id: id,
                            kind: dev_kind,
                            origin: origin.clone(),
                            args: args.clone(),
                            deferral,
                        },
                    );
                });
                let _ = p_perm.send_event(IpcEvent::PermissionRequest {
                    seq,
                    tab_id: id,
                    kind: dev_kind,
                    origin,
                });
            }
            Ok(())
        }));
    unsafe {
        let _ = wv.add_PermissionRequested(&perm_handler, &mut token);
    }
}

fn extract_origin(url: &str) -> String {
    if let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")) {
        let scheme = if url.starts_with("https://") {
            "https://"
        } else {
            "http://"
        };
        let host = rest.split(['/', '?', '#']).next().unwrap_or(rest);
        format!("{scheme}{host}")
    } else {
        url.to_string()
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn is_valid_webp(b: &[u8]) -> bool {
    if b.len() < 20 || &b[0..4] != b"RIFF" || &b[8..12] != b"WEBP" {
        return false;
    }
    let fourcc = &b[12..16];
    if fourcc != b"VP8 " && fourcc != b"VP8L" && fourcc != b"VP8X" {
        return false;
    }
    let riff_size = u32::from_le_bytes([b[4], b[5], b[6], b[7]]) as usize;
    riff_size >= 12 && riff_size.saturating_add(8) <= b.len().saturating_add(1)
}

fn decode_base64(input: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    let mut pad_count: u8 = 0;
    for b in input.bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        if b == b'=' {
            pad_count = pad_count.saturating_add(1);
            if pad_count > 2 {
                return None;
            }
            continue;
        }
        if pad_count > 0 {
            return None;
        }
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    if out.is_empty() {
        return None;
    }
    Some(out)
}

fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

fn is_safe_rel_path(rel: &str) -> bool {
    if rel.contains(':') || rel.contains('\\') || rel.contains('\0') {
        return false;
    }
    let p = Path::new(rel);
    if p.is_absolute() {
        return false;
    }
    for comp in p.components() {
        if !matches!(comp, Component::Normal(_)) {
            return false;
        }
    }
    true
}

fn load_session_file(data_root: &Path) -> Option<Value> {
    let raw = fs::read_to_string(data_root.join("session.json")).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    if val.is_object() {
        Some(val)
    } else {
        None
    }
}

fn save_session_file(data_root: &Path, payload: &Value) {
    let _ = fs::create_dir_all(data_root);
    let dst = data_root.join("session.json");
    let tmp = data_root.join("session.json.tmp");
    let Ok(serialized) = serde_json::to_string(payload) else {
        return;
    };
    if fs::write(&tmp, serialized).is_err() {
        let _ = fs::remove_file(&tmp);
        return;
    }
    if fs::rename(&tmp, &dst).is_err() {
        let _ = fs::remove_file(&tmp);
    }
}

fn delete_session_file(data_root: &Path) {
    let _ = fs::remove_file(data_root.join("session.json"));
}

fn is_non_empty_session(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Object(map) => {
            if let Some(items) = map.get("items").and_then(|x| x.as_array()) {
                return !items.is_empty();
            }
            if let Some(tabs) = map.get("tabs").and_then(|x| x.as_array()) {
                return !tabs.is_empty();
            }
            !map.is_empty()
        }
        Value::Array(arr) => !arr.is_empty(),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn apply_session_save(data_root: &Path, volatile_history: bool, v: &Value) {
    if v.get("cmd").and_then(|x| x.as_str()) != Some("session-save") {
        return;
    }
    if volatile_history {
        delete_session_file(data_root);
        return;
    }
    let mut merged = load_session_file(data_root)
        .and_then(|val| val.as_object().cloned())
        .unwrap_or_default();
    if let Some(last_val) = v.get("lastSession") {
        if !last_val.is_null() {
            merged.insert("lastSession".to_string(), last_val.clone());
        }
    }
    if let Some(backup_val) = v.get("backup") {
        if !backup_val.is_null() {
            let existing_non_empty = merged
                .get("backup")
                .map(is_non_empty_session)
                .unwrap_or(false);
            if !existing_non_empty || is_non_empty_session(backup_val) {
                merged.insert("backup".to_string(), backup_val.clone());
            }
        }
    }
    if let Some(ro_val) = v.get("restoreOnce") {
        if let Some(b) = ro_val.as_bool() {
            merged.insert("restoreOnce".to_string(), Value::Bool(b));
        }
    }
    if !merged.is_empty() {
        save_session_file(data_root, &Value::Object(merged));
    }
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0'..='\x1f' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        return "download".to_string();
    }
    let (stem, ext) = split_stem_ext(trimmed);
    let upper = stem.to_ascii_uppercase();
    let safe = if matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    ) {
        format!("_{stem}{ext}")
    } else {
        trimmed.to_string()
    };
    safe.chars().take(180).collect()
}

fn split_stem_ext(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(idx) if idx > 0 => (&name[..idx], &name[idx..]),
        _ => (name, ""),
    }
}

fn unique_download_path(dir: &Path, safe_name: &str, in_flight: &[DownloadItem]) -> (PathBuf, String) {
    let candidate = dir.join(safe_name);
    let taken = |p: &Path| {
        p.exists()
            || in_flight.iter().any(|item| {
                item.state == 0
                    && item
                        .path
                        .to_string_lossy()
                        .eq_ignore_ascii_case(&p.to_string_lossy())
            })
    };
    if !taken(&candidate) {
        return (candidate, safe_name.to_string());
    }
    let (stem, ext) = split_stem_ext(safe_name);
    for n in 1..=9999u32 {
        let name = format!("{stem} ({n}){ext}");
        let p = dir.join(&name);
        if !taken(&p) {
            return (p, name);
        }
    }
    (candidate, safe_name.to_string())
}

fn is_safe_open_ext(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "pdf" | "txt" | "md" | "png" | "jpg" | "jpeg" | "webp" | "gif" | "mp3" | "wav" | "ogg"
            | "mp4" | "webm" | "mkv" | "docx" | "xlsx" | "pptx" | "csv"
    )
}

fn content_type(rel: &str) -> &'static str {
    if rel.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if rel.ends_with(".js") {
        "application/javascript; charset=utf-8"
    } else if rel.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if rel.ends_with(".svg") {
        "image/svg+xml"
    } else if rel.ends_with(".png") {
        "image/png"
    } else if rel.ends_with(".webp") {
        "image/webp"
    } else if rel.ends_with(".ico") {
        "image/x-icon"
    } else if rel.ends_with(".woff2") {
        "font/woff2"
    } else {
        "application/octet-stream"
    }
}

fn local_data_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
}

fn downloads_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .map(|p| PathBuf::from(p).join("Downloads"))
        .unwrap_or_else(std::env::temp_dir)
}

fn load_window_icon() -> Option<Icon> {
    let rgba = include_bytes!("../assets/kase_64.rgba").to_vec();
    Icon::from_rgba(rgba, 64, 64).ok()
}

#[cfg(target_os = "windows")]
fn has_windows_manual_proxy() -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "advapi32")]
    extern "system" {
        fn RegOpenKeyExW(
            hkey: isize,
            subkey: *const u16,
            options: u32,
            sam: u32,
            result: *mut isize,
        ) -> i32;
        fn RegQueryValueExW(
            hkey: isize,
            val_name: *const u16,
            reserved: *const u32,
            val_type: *mut u32,
            data: *mut u8,
            cb_data: *mut u32,
        ) -> i32;
        fn RegCloseKey(hkey: isize) -> i32;
    }
    const HKEY_CURRENT_USER: isize = -2147483647isize; // 0x80000001
    const KEY_READ: u32 = 0x20019;
    let wide = |s: &str| -> Vec<u16> { OsStr::new(s).encode_wide().chain(Some(0)).collect() };
    let subkey = wide(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
    let mut hkey: isize = 0;
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return false;
        }
        let mut enabled: u32 = 0;
        let mut len: u32 = std::mem::size_of::<u32>() as u32;
        let mut ty: u32 = 0;
        let v_enable = wide("ProxyEnable");
        let proxy_on = RegQueryValueExW(
            hkey,
            v_enable.as_ptr(),
            std::ptr::null(),
            &mut ty,
            &mut enabled as *mut u32 as *mut u8,
            &mut len,
        ) == 0
            && enabled != 0;

        let v_pac = wide("AutoConfigURL");
        let mut pac_len: u32 = 0;
        let pac_on = RegQueryValueExW(
            hkey,
            v_pac.as_ptr(),
            std::ptr::null(),
            &mut ty,
            std::ptr::null_mut(),
            &mut pac_len,
        ) == 0
            && pac_len > 2;

        let _ = RegCloseKey(hkey);
        proxy_on || pac_on
    }
}

#[cfg(not(target_os = "windows"))]
fn has_windows_manual_proxy() -> bool {
    false
}

fn migrate_legacy_chrome_localstorage(window: &Window, data_root: &Path) -> Option<String> {
    let chrome_dir = data_root.join("Chrome");
    let marker = data_root.join(".chrome_migrated_v1");
    let dump_path = data_root.join("ui_migrated_ls.json");

    if dump_path.is_file() {
        return fs::read_to_string(&dump_path).ok().filter(|s| s.starts_with('{'));
    }
    if marker.exists() || !chrome_dir.join("EBWebView").is_dir() {
        return None;
    }

    let (tx, rx) = std::sync::mpsc::channel::<String>();
    let mut legacy_ctx = WebContext::new(Some(chrome_dir.clone()));
    let html = b"<!doctype html><script>try{const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k!==null)o[k]=localStorage.getItem(k);}window.ipc.postMessage(JSON.stringify(o));}catch{window.ipc.postMessage('{}');}</script>".to_vec();
    let built = WebViewBuilder::new_with_web_context(&mut legacy_ctx)
        .with_bounds(Rect {
            position: PhysicalPosition::new(0, 0).into(),
            size: PhysicalSize::new(1, 1).into(),
        })
        .with_visible(false)
        .with_asynchronous_custom_protocol("kase".into(), move |_id, _req, responder| {
            if let Ok(resp) = Response::builder()
                .status(200)
                .header("Content-Type", "text/html; charset=utf-8")
                .body(Cow::Owned(html.clone()))
            {
                responder.respond(resp);
            }
        })
        .with_ipc_handler(move |req| {
            let _ = tx.send(req.body().to_string());
        })
        .with_url("kase://localhost/migrate_ls")
        .build_as_child(window);

    let mut result: Option<String> = None;
    if let Ok(wv) = built {
        let deadline = Instant::now() + Duration::from_millis(2500);
        while Instant::now() < deadline {
            win_util::pump_win32_messages();
            if let Ok(body) = rx.try_recv() {
                if body.starts_with('{') && body.ends_with('}') && body.len() > 2 {
                    let _ = fs::write(&dump_path, &body);
                    result = Some(body);
                }
                break;
            }
            std::thread::sleep(Duration::from_millis(12));
        }
        drop(wv);
    }
    drop(legacy_ctx);
    let _ = fs::write(&marker, "1");
    // Attende lo shutdown del vecchio WebView2 Manager Chrome prima della pulizia best-effort.
    std::thread::sleep(Duration::from_millis(400));
    let _ = fs::remove_dir_all(&chrome_dir);
    result
}

#[cfg(target_os = "windows")]
fn get_window_hwnd(window: &Window) -> Option<isize> {
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    if let Ok(handle) = window.window_handle() {
        if let RawWindowHandle::Win32(win32) = handle.as_raw() {
            return Some(win32.hwnd.get());
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn is_window_foreground(window: &Window) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let Some(raw) = get_window_hwnd(window) else {
        return false;
    };
    unsafe { GetForegroundWindow() == raw as *mut core::ffi::c_void }
}

#[cfg(not(target_os = "windows"))]
fn is_window_foreground(_window: &Window) -> bool {
    true
}

#[cfg(target_os = "windows")]
fn is_window_itself_focused(window: &Window) -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetFocus;
    let Some(raw) = get_window_hwnd(window) else {
        return false;
    };
    unsafe { GetFocus() == raw as *mut core::ffi::c_void }
}

#[cfg(not(target_os = "windows"))]
fn is_window_itself_focused(_window: &Window) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn configure_overlay_exstyle(window: &Window, no_activate: bool, click_through: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };
    let Some(raw) = get_window_hwnd(window) else {
        return;
    };
    let hwnd = raw as *mut core::ffi::c_void;
    unsafe {
        let mut ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        ex = (ex | WS_EX_TOOLWINDOW as isize) & !(WS_EX_APPWINDOW as isize);
        if no_activate {
            ex |= WS_EX_NOACTIVATE as isize;
        } else {
            ex &= !(WS_EX_NOACTIVATE as isize);
        }
        if click_through {
            ex |= WS_EX_TRANSPARENT as isize;
        } else {
            ex &= !(WS_EX_TRANSPARENT as isize);
        }
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex);
        let _ = SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn configure_overlay_exstyle(_window: &Window, _no_activate: bool, _click_through: bool) {}

#[cfg(target_os = "windows")]
fn place_overlay_native(
    main_window: &Window,
    window: &Window,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    show_now: bool,
) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindow, SetWindowPos, GW_HWNDPREV, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER,
        SWP_SHOWWINDOW,
    };
    let Some(raw) = get_window_hwnd(window) else {
        return;
    };
    let hwnd = raw as *mut core::ffi::c_void;
    let mut flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    let insert_after = if show_now {
        flags |= SWP_SHOWWINDOW;
        if let Some(mraw) = get_window_hwnd(main_window) {
            let main_hwnd = mraw as *mut core::ffi::c_void;
            let mut prev = unsafe { GetWindow(main_hwnd, GW_HWNDPREV) };
            if prev == hwnd {
                prev = unsafe { GetWindow(hwnd, GW_HWNDPREV) };
            }
            prev
        } else {
            flags |= SWP_NOZORDER;
            std::ptr::null_mut()
        }
    } else {
        flags |= SWP_NOZORDER;
        std::ptr::null_mut()
    };
    unsafe {
        let _ = SetWindowPos(hwnd, insert_after, x, y, w, h, flags);
    }
}

#[cfg(not(target_os = "windows"))]
fn place_overlay_native(
    _main_window: &Window,
    _window: &Window,
    _x: i32,
    _y: i32,
    _w: i32,
    _h: i32,
    _show_now: bool,
) {
}

#[cfg(target_os = "windows")]
fn hide_window_native(window: &Window) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
    if let Some(raw) = get_window_hwnd(window) {
        unsafe {
            ShowWindow(raw as *mut core::ffi::c_void, SW_HIDE);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn hide_window_native(_window: &Window) {}

#[cfg(target_os = "windows")]
fn copy_text_to_clipboard(text: &str) -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: *mut core::ffi::c_void) -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(format: u32, hmem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
        fn CloseClipboard() -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> *mut core::ffi::c_void;
        fn GlobalLock(hmem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
        fn GlobalUnlock(hmem: *mut core::ffi::c_void) -> i32;
        fn GlobalFree(hmem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
    }
    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;

    let wide: Vec<u16> = OsStr::new(text).encode_wide().chain(Some(0)).collect();
    let bytes = wide.len() * std::mem::size_of::<u16>();
    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return false;
        }
        let _ = EmptyClipboard();
        let hmem = GlobalAlloc(GMEM_MOVEABLE, bytes);
        if hmem.is_null() {
            let _ = CloseClipboard();
            return false;
        }
        let dst = GlobalLock(hmem) as *mut u16;
        if dst.is_null() {
            let _ = GlobalFree(hmem);
            let _ = CloseClipboard();
            return false;
        }
        std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
        let _ = GlobalUnlock(hmem);
        let ok = !SetClipboardData(CF_UNICODETEXT, hmem).is_null();
        if !ok {
            let _ = GlobalFree(hmem);
        }
        let _ = CloseClipboard();
        ok
    }
}

#[cfg(not(target_os = "windows"))]
fn copy_text_to_clipboard(_text: &str) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn read_text_from_clipboard() -> String {
    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: *mut core::ffi::c_void) -> i32;
        fn GetClipboardData(format: u32) -> *mut core::ffi::c_void;
        fn CloseClipboard() -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalLock(hmem: *mut core::ffi::c_void) -> *mut core::ffi::c_void;
        fn GlobalUnlock(hmem: *mut core::ffi::c_void) -> i32;
        fn GlobalSize(hmem: *mut core::ffi::c_void) -> usize;
    }
    const CF_UNICODETEXT: u32 = 13;
    const MAX_CLIP_U16: usize = 8192;

    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return String::new();
        }
        let hmem = GetClipboardData(CF_UNICODETEXT);
        if hmem.is_null() {
            let _ = CloseClipboard();
            return String::new();
        }
        let max_bytes = GlobalSize(hmem);
        let max_units = (max_bytes / std::mem::size_of::<u16>()).min(MAX_CLIP_U16);
        if max_units == 0 {
            let _ = CloseClipboard();
            return String::new();
        }
        let ptr = GlobalLock(hmem) as *const u16;
        if ptr.is_null() {
            let _ = CloseClipboard();
            return String::new();
        }
        let slice = std::slice::from_raw_parts(ptr, max_units);
        let len = slice.iter().position(|&c| c == 0).unwrap_or(max_units);
        let out = String::from_utf16_lossy(&slice[..len]);
        let _ = GlobalUnlock(hmem);
        let _ = CloseClipboard();
        out
    }
}

#[cfg(not(target_os = "windows"))]
fn read_text_from_clipboard() -> String {
    String::new()
}

#[cfg(target_os = "windows")]
fn apply_native_win11_frame(window: &Window) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, GetWindowLongPtrW, LoadImageW, SendMessageW, SetWindowLongPtrW,
        SetWindowPos, GWL_STYLE, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_DEFAULTCOLOR, SM_CXICON,
        SM_CXSMICON, SM_CYICON, SM_CYSMICON, SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE,
        SWP_NOZORDER, WM_SETICON, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_THICKFRAME,
    };
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};

    if let Ok(handle) = window.window_handle() {
        if let RawWindowHandle::Win32(win32) = handle.as_raw() {
            let hwnd = win32.hwnd.get() as *mut core::ffi::c_void;
            unsafe {
                // Ripristina bordi di ridimensionamento nativi, Snap Layouts e shadow Win11.
                let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
                SetWindowLongPtrW(
                    hwnd,
                    GWL_STYLE,
                    style | (WS_THICKFRAME | WS_MAXIMIZEBOX | WS_MINIMIZEBOX) as isize,
                );
                let _ = SetWindowPos(
                    hwnd,
                    std::ptr::null_mut(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
                );
                let hinst = GetModuleHandleW(std::ptr::null());
                let res_id = 1usize as *const u16;
                let hicon_sm = LoadImageW(
                    hinst,
                    res_id,
                    IMAGE_ICON,
                    GetSystemMetrics(SM_CXSMICON),
                    GetSystemMetrics(SM_CYSMICON),
                    LR_DEFAULTCOLOR,
                );
                if !hicon_sm.is_null() {
                    let _ = SendMessageW(hwnd, WM_SETICON, ICON_SMALL as usize, hicon_sm as isize);
                }
                let hicon_lg = LoadImageW(
                    hinst,
                    res_id,
                    IMAGE_ICON,
                    GetSystemMetrics(SM_CXICON),
                    GetSystemMetrics(SM_CYICON),
                    LR_DEFAULTCOLOR,
                );
                if !hicon_lg.is_null() {
                    let _ = SendMessageW(hwnd, WM_SETICON, ICON_BIG as usize, hicon_lg as isize);
                }
                let dark: i32 = 1;
                let corner: i32 = 2; // DWMWCP_ROUND
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    20, // DWMWA_USE_IMMERSIVE_DARK_MODE
                    &dark as *const _ as *const _,
                    std::mem::size_of::<i32>() as u32,
                );
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    33, // DWMWA_WINDOW_CORNER_PREFERENCE
                    &corner as *const _ as *const _,
                    std::mem::size_of::<i32>() as u32,
                );
                win_util::install_borderless_subclass(hwnd);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn apply_native_win11_frame(_window: &Window) {}

#[cfg(target_os = "windows")]
fn open_uri(uri: &str) -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let verb: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = OsStr::new(uri).encode_wide().chain(Some(0)).collect();
    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    (rc as usize) > 32
}

#[cfg(not(target_os = "windows"))]
fn open_uri(_uri: &str) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn open_file_default(path: &Path) -> bool {
    if !is_safe_open_ext(path) {
        return false;
    }
    path.to_str().map(open_uri).unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
fn open_file_default(_path: &Path) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn reveal_in_explorer(path: &Path) {
    use std::process::Command;
    if let Some(p) = path.to_str() {
        let _ = Command::new("explorer.exe").arg(format!("/select,{p}")).spawn();
    }
}

#[cfg(not(target_os = "windows"))]
fn reveal_in_explorer(_path: &Path) {}

#[cfg(target_os = "windows")]
fn save_dpapi_note(path: &Path, text: &str) -> std::io::Result<()> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input_bytes = text.as_bytes();
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: input_bytes.len() as u32,
        pbData: input_bytes.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptProtectData(
            &in_blob,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error());
    }
    let encrypted = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
    let res = {
        let tmp = path.with_extension("tmp");
        let r = fs::write(&tmp, encrypted).and_then(|_| fs::rename(&tmp, path));
        if r.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        r
    };
    unsafe {
        LocalFree(out_blob.pbData as *mut core::ffi::c_void);
    }
    res
}

#[cfg(not(target_os = "windows"))]
fn save_dpapi_note(_path: &Path, _text: &str) -> std::io::Result<()> {
    Err(std::io::Error::other("DPAPI disponibile solo su Windows"))
}

#[cfg(target_os = "windows")]
fn load_dpapi_note(path: &Path) -> std::io::Result<String> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    if !path.is_file() {
        return Ok(String::new());
    }
    let encrypted = fs::read(path)?;
    if encrypted.is_empty() {
        return Ok(String::new());
    }
    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: encrypted.len() as u32,
        pbData: encrypted.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &in_blob,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error());
    }
    let plain = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
    let text = String::from_utf8_lossy(plain).into_owned();
    unsafe {
        LocalFree(out_blob.pbData as *mut core::ffi::c_void);
    }
    Ok(text)
}

#[cfg(not(target_os = "windows"))]
fn load_dpapi_note(_path: &Path) -> std::io::Result<String> {
    Ok(String::new())
}

#[cfg(target_os = "windows")]
fn ensure_webview2_runtime() -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONERROR, MB_YESNO};

    let mut ver = windows::core::PWSTR::null();
    let ok = unsafe {
        GetAvailableCoreWebView2BrowserVersionString(PCWSTR::null(), &mut ver).is_ok()
            && !ver.is_null()
            && !take_pwstr(ver).trim().is_empty()
    };
    if ok {
        return true;
    }
    let title: Vec<u16> = OsStr::new("KASE — WebView2 Runtime mancante")
        .encode_wide()
        .chain(Some(0))
        .collect();
    let text: Vec<u16> = OsStr::new(
        "Microsoft Edge WebView2 Runtime non è installato su questo PC.\n\nVuoi aprire la pagina ufficiale Microsoft per scaricarlo ora?",
    )
    .encode_wide()
    .chain(Some(0))
    .collect();
    let choice = unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_ICONERROR,
        )
    };
    if choice == IDYES {
        let _ = open_uri("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
    }
    false
}

#[cfg(not(target_os = "windows"))]
fn ensure_webview2_runtime() -> bool {
    true
}

#[cfg(target_os = "windows")]
fn set_app_user_model_id(app_id: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
    let wide: Vec<u16> = OsStr::new(app_id).encode_wide().chain(Some(0)).collect();
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
}

#[cfg(not(target_os = "windows"))]
fn set_app_user_model_id(_app_id: &str) {}

#[cfg(target_os = "windows")]
mod win_reg {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegCreateKeyExW(
            hkey: isize,
            subkey: *const u16,
            reserved: u32,
            class: *const u16,
            options: u32,
            sam: u32,
            sec_attr: *const core::ffi::c_void,
            result: *mut isize,
            disposition: *mut u32,
        ) -> i32;
        fn RegOpenKeyExW(
            hkey: isize,
            subkey: *const u16,
            options: u32,
            sam: u32,
            result: *mut isize,
        ) -> i32;
        fn RegSetValueExW(
            hkey: isize,
            val_name: *const u16,
            reserved: u32,
            val_type: u32,
            data: *const u8,
            cb_data: u32,
        ) -> i32;
        fn RegDeleteValueW(hkey: isize, val_name: *const u16) -> i32;
        fn RegQueryValueExW(
            hkey: isize,
            val_name: *const u16,
            reserved: *const u32,
            val_type: *mut u32,
            data: *mut u8,
            cb_data: *mut u32,
        ) -> i32;
        fn RegCloseKey(hkey: isize) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(
            event_id: i32,
            flags: u32,
            item1: *const core::ffi::c_void,
            item2: *const core::ffi::c_void,
        );
    }

    const HKEY_CURRENT_USER: isize = -2147483647isize; // 0x80000001
    const KEY_READ: u32 = 0x20019;
    const KEY_SET_VALUE: u32 = 0x0002;
    const KEY_WRITE: u32 = 0x20006;
    const REG_SZ: u32 = 1;
    const ERROR_FILE_NOT_FOUND: i32 = 2;
    const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
    const SHCNF_IDLIST: u32 = 0x0000;

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub fn set_sz(subkey: &str, name: Option<&str>, value: &str) -> bool {
        let sk = wide(subkey);
        let vn = name.map(wide);
        let val = wide(value);
        let mut hkey: isize = 0;
        unsafe {
            if RegCreateKeyExW(
                HKEY_CURRENT_USER,
                sk.as_ptr(),
                0,
                std::ptr::null(),
                0,
                KEY_WRITE,
                std::ptr::null(),
                &mut hkey,
                std::ptr::null_mut(),
            ) != 0
            {
                return false;
            }
            let rc = RegSetValueExW(
                hkey,
                vn.as_ref().map(|v| v.as_ptr()).unwrap_or(std::ptr::null()),
                0,
                REG_SZ,
                val.as_ptr() as *const u8,
                (val.len() * std::mem::size_of::<u16>()) as u32,
            );
            let _ = RegCloseKey(hkey);
            rc == 0
        }
    }

    pub fn delete_value(subkey: &str, name: &str) -> bool {
        let sk = wide(subkey);
        let vn = wide(name);
        let mut hkey: isize = 0;
        unsafe {
            let open = RegOpenKeyExW(HKEY_CURRENT_USER, sk.as_ptr(), 0, KEY_SET_VALUE, &mut hkey);
            if open == ERROR_FILE_NOT_FOUND {
                return true;
            }
            if open != 0 {
                return false;
            }
            let rc = RegDeleteValueW(hkey, vn.as_ptr());
            let _ = RegCloseKey(hkey);
            rc == 0 || rc == ERROR_FILE_NOT_FOUND
        }
    }

    pub fn get_sz(subkey: &str, name: &str) -> Option<String> {
        let sk = wide(subkey);
        let vn = wide(name);
        let mut hkey: isize = 0;
        unsafe {
            if RegOpenKeyExW(HKEY_CURRENT_USER, sk.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
                return None;
            }
            let mut ty: u32 = 0;
            let mut cb: u32 = 0;
            if RegQueryValueExW(
                hkey,
                vn.as_ptr(),
                std::ptr::null(),
                &mut ty,
                std::ptr::null_mut(),
                &mut cb,
            ) != 0
                || cb < 2
                || cb > 16_384
            {
                let _ = RegCloseKey(hkey);
                return None;
            }
            let mut buf = vec![0u16; (cb as usize + 1) / 2];
            let rc = RegQueryValueExW(
                hkey,
                vn.as_ptr(),
                std::ptr::null(),
                &mut ty,
                buf.as_mut_ptr() as *mut u8,
                &mut cb,
            );
            let _ = RegCloseKey(hkey);
            if rc != 0 {
                return None;
            }
            let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..len]))
        }
    }

    pub fn notify_assoc_changed() {
        unsafe {
            SHChangeNotify(
                SHCNE_ASSOCCHANGED,
                SHCNF_IDLIST,
                std::ptr::null(),
                std::ptr::null(),
            );
        }
    }
}

#[cfg(target_os = "windows")]
fn notify_shell_on_version_change(data_root: &Path) {
    let stamp = data_root.join(".last_version");
    let prev = fs::read_to_string(&stamp).unwrap_or_default();
    if prev.trim() != updater::CURRENT_VERSION {
        let _ = fs::write(&stamp, updater::CURRENT_VERSION);
        win_reg::notify_assoc_changed();
    }
}

#[cfg(not(target_os = "windows"))]
fn notify_shell_on_version_change(_data_root: &Path) {}

#[cfg(target_os = "windows")]
fn get_autostart_enabled() -> bool {
    win_reg::get_sz(r"Software\Microsoft\Windows\CurrentVersion\Run", "KASE")
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
fn get_autostart_enabled() -> bool {
    false
}

#[cfg(target_os = "windows")]
fn set_autostart_enabled(enable: bool) -> bool {
    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    if enable {
        let Ok(exe) = std::env::current_exe() else {
            return false;
        };
        let cmd = format!("\"{}\"", exe.display());
        win_reg::set_sz(RUN_KEY, Some("KASE"), &cmd)
    } else {
        win_reg::delete_value(RUN_KEY, "KASE")
    }
}

#[cfg(not(target_os = "windows"))]
fn set_autostart_enabled(_enable: bool) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn register_browser_hkcu() -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let exe_str = exe.display().to_string();
    let icon = format!("\"{exe_str}\",0");
    let open_cmd = format!("\"{exe_str}\" \"%1\"");
    let launch_cmd = format!("\"{exe_str}\"");

    let ok = win_reg::set_sz(r"Software\Classes\KASEHTML", None, "KASE HTML Document")
        && win_reg::set_sz(r"Software\Classes\KASEHTML", Some("URL Protocol"), "")
        && win_reg::set_sz(r"Software\Classes\KASEHTML\DefaultIcon", None, &icon)
        && win_reg::set_sz(
            r"Software\Classes\KASEHTML\Application",
            Some("ApplicationName"),
            "KASE",
        )
        && win_reg::set_sz(
            r"Software\Classes\KASEHTML\Application",
            Some("ApplicationDescription"),
            "KASE Browser",
        )
        && win_reg::set_sz(
            r"Software\Classes\KASEHTML\Application",
            Some("ApplicationIcon"),
            &icon,
        )
        && win_reg::set_sz(
            r"Software\Classes\KASEHTML\shell\open\command",
            None,
            &open_cmd,
        )
        && win_reg::set_sz(r"Software\Clients\StartMenuInternet\KASE", None, "KASE")
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\DefaultIcon",
            None,
            &icon,
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\shell\open\command",
            None,
            &launch_cmd,
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities",
            Some("ApplicationName"),
            "KASE",
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities",
            Some("ApplicationDescription"),
            "KASE — Fast, lightweight Windows browser",
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities",
            Some("ApplicationIcon"),
            &icon,
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities\URLAssociations",
            Some("http"),
            "KASEHTML",
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities\URLAssociations",
            Some("https"),
            "KASEHTML",
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities\FileAssociations",
            Some(".htm"),
            "KASEHTML",
        )
        && win_reg::set_sz(
            r"Software\Clients\StartMenuInternet\KASE\Capabilities\FileAssociations",
            Some(".html"),
            "KASEHTML",
        )
        && win_reg::set_sz(
            r"Software\RegisteredApplications",
            Some("KASE"),
            r"Software\Clients\StartMenuInternet\KASE\Capabilities",
        );

    if ok {
        win_reg::notify_assoc_changed();
    }
    ok
}

#[cfg(not(target_os = "windows"))]
fn register_browser_hkcu() -> bool {
    false
}

#[cfg(target_os = "windows")]
fn default_browser_state() -> (&'static str, bool) {
    let https_prog = win_reg::get_sz(
        r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
        "ProgId",
    )
    .unwrap_or_default();
    let http_prog = win_reg::get_sz(
        r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice",
        "ProgId",
    )
    .unwrap_or_default();
    let https_ok = https_prog.eq_ignore_ascii_case("KASEHTML");
    let http_ok = http_prog.eq_ignore_ascii_case("KASEHTML");
    let state = match (http_ok, https_ok) {
        (true, true) => "both",
        (false, true) => "https",
        (true, false) => "http",
        (false, false) => "none",
    };
    (state, https_ok)
}

#[cfg(not(target_os = "windows"))]
fn default_browser_state() -> (&'static str, bool) {
    ("none", false)
}

#[cfg(target_os = "windows")]
fn bring_window_to_front(window: &Window) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetForegroundWindow, ShowWindow, SW_RESTORE,
    };
    if let Some(raw) = get_window_hwnd(window) {
        let hwnd = raw as *mut core::ffi::c_void;
        unsafe {
            ShowWindow(hwnd, SW_RESTORE);
            SetForegroundWindow(hwnd);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn bring_window_to_front(_window: &Window) {}

fn extract_launch_url() -> Option<String> {
    for arg in std::env::args().skip(1) {
        let trimmed = arg.trim();
        if trimmed.is_empty() || trimmed.starts_with("--") || trimmed.len() > 8000 {
            continue;
        }
        if KaseApp::is_allowed_web_url(trimmed) {
            return Some(trimmed.to_string());
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn single_instance_pipe_name() -> Vec<u16> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    let user = std::env::var("USERNAME").unwrap_or_else(|_| "user".to_string());
    let clean: String = user
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(32)
        .collect();
    let name = match std::env::var_os("KASE_DATA_DIR") {
        Some(dir) if !dir.is_empty() => {
            let norm = dir
                .to_string_lossy()
                .trim()
                .to_lowercase()
                .replace('/', "\\");
            if norm.is_empty() {
                format!(r"\\.\pipe\KASE.Browser.IPC.{clean}")
            } else {
                let mut hash: u64 = 0xcbf29ce484222325;
                for b in norm.as_bytes() {
                    hash ^= *b as u64;
                    hash = hash.wrapping_mul(0x100000001b3);
                }
                format!(r"\\.\pipe\KASE.Browser.IPC.{clean}.{hash:016x}")
            }
        }
        _ => format!(r"\\.\pipe\KASE.Browser.IPC.{clean}"),
    };
    OsStr::new(&name).encode_wide().chain(Some(0)).collect()
}

#[cfg(target_os = "windows")]
fn try_forward_to_running_instance(url: Option<&str>) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            name: *const u16,
            access: u32,
            share: u32,
            sec: *const core::ffi::c_void,
            disp: u32,
            flags: u32,
            template: *mut core::ffi::c_void,
        ) -> isize;
        fn WriteFile(
            handle: isize,
            buf: *const u8,
            len: u32,
            written: *mut u32,
            overlapped: *mut core::ffi::c_void,
        ) -> i32;
        fn CloseHandle(handle: *mut core::ffi::c_void) -> i32;
    }
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const OPEN_EXISTING: u32 = 3;
    const INVALID_HANDLE_VALUE: isize = -1;

    let pipe = single_instance_pipe_name();
    unsafe {
        let h = CreateFileW(
            pipe.as_ptr(),
            GENERIC_WRITE,
            0,
            std::ptr::null(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if h == INVALID_HANDLE_VALUE || h == 0 {
            return false;
        }
        let payload = url.unwrap_or("");
        let bytes = payload.as_bytes();
        let mut written: u32 = 0;
        let _ = WriteFile(
            h,
            bytes.as_ptr(),
            bytes.len().min(8192) as u32,
            &mut written,
            std::ptr::null_mut(),
        );
        let _ = CloseHandle(h as *mut core::ffi::c_void);
        true
    }
}

#[cfg(not(target_os = "windows"))]
fn try_forward_to_running_instance(_url: Option<&str>) -> bool {
    false
}

#[cfg(target_os = "windows")]
fn spawn_single_instance_listener(proxy: EventLoopProxy<IpcEvent>) {
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateNamedPipeW(
            name: *const u16,
            open_mode: u32,
            pipe_mode: u32,
            max_instances: u32,
            out_buf: u32,
            in_buf: u32,
            timeout: u32,
            sec: *const core::ffi::c_void,
        ) -> isize;
        fn ConnectNamedPipe(handle: isize, overlapped: *mut core::ffi::c_void) -> i32;
        fn DisconnectNamedPipe(handle: isize) -> i32;
        fn ReadFile(
            handle: isize,
            buf: *mut u8,
            len: u32,
            read: *mut u32,
            overlapped: *mut core::ffi::c_void,
        ) -> i32;
        fn CloseHandle(handle: *mut core::ffi::c_void) -> i32;
        fn GetLastError() -> u32;
    }
    const PIPE_ACCESS_INBOUND: u32 = 0x0000_0001;
    const PIPE_TYPE_BYTE: u32 = 0x0000_0000;
    const PIPE_WAIT: u32 = 0x0000_0000;
    const ERROR_PIPE_CONNECTED: u32 = 535;
    const INVALID_HANDLE_VALUE: isize = -1;

    std::thread::spawn(move || {
        let pipe = single_instance_pipe_name();
        let h = unsafe {
            CreateNamedPipeW(
                pipe.as_ptr(),
                PIPE_ACCESS_INBOUND,
                PIPE_TYPE_BYTE | PIPE_WAIT,
                1,
                0,
                8192,
                0,
                std::ptr::null(),
            )
        };
        if h == INVALID_HANDLE_VALUE || h == 0 {
            return;
        }
        let mut buf = [0u8; 8192];
        loop {
            let connected = unsafe {
                ConnectNamedPipe(h, std::ptr::null_mut()) != 0
                    || GetLastError() == ERROR_PIPE_CONNECTED
            };
            if !connected {
                std::thread::sleep(Duration::from_millis(200));
                continue;
            }
            let mut total = 0usize;
            while total < buf.len() {
                let mut n: u32 = 0;
                let ok = unsafe {
                    ReadFile(
                        h,
                        buf[total..].as_mut_ptr(),
                        (buf.len() - total) as u32,
                        &mut n,
                        std::ptr::null_mut(),
                    )
                };
                if ok == 0 || n == 0 {
                    break;
                }
                total += n as usize;
            }
            unsafe {
                let _ = DisconnectNamedPipe(h);
            }
            let url = String::from_utf8_lossy(&buf[..total]).trim().to_string();
            if proxy
                .send_event(IpcEvent::Internal(json!({
                    "op": "__external_open",
                    "url": url
                })))
                .is_err()
            {
                break;
            }
        }
        unsafe {
            let _ = CloseHandle(h as *mut core::ffi::c_void);
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn spawn_single_instance_listener(_proxy: EventLoopProxy<IpcEvent>) {}

fn main() {
    set_app_user_model_id("KASE.Browser");
    let launch_url = extract_launch_url();
    if try_forward_to_running_instance(launch_url.as_deref()) {
        return;
    }
    let _job_guard = win_util::JobGuard::attach_current_process();
    if !ensure_webview2_runtime() {
        return;
    }
    let event_loop = match EventLoop::<IpcEvent>::with_user_event().build() {
        Ok(el) => el,
        Err(e) => {
            win_util::show_error_dialog(
                "KASE — Errore avvio",
                &format!("Impossibile avviare il loop eventi di Windows:\n{e}"),
            );
            return;
        }
    };
    let proxy = event_loop.create_proxy();
    spawn_single_instance_listener(proxy.clone());
    let mut app = KaseApp::new(proxy, launch_url);
    let _ = event_loop.run_app(&mut app);
}
