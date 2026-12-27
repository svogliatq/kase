#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! KASE 0.1.0 — Host nativo in Rust (winit + wry / WebView2)
//!
//! - Icona e risorsa PE integrate (scudo nero/bianco `K`)
//! - Finestra Windows 11 borderless con resize nativo, ombre, angoli e Snap Layouts
//! - Protocollo locale `kase://localhost/` con protezione path traversal canonicalizzata
//! - IPC tipizzato in JSON (`serde_json`) con EventLoopProxy a latenza zero
//! - Solo HTTPS sincrono, SmartScreen attivo, permessi camera/microfono/geo nativi
//! - Download nativi con scope incognito, blocco JS reale, fullscreen video HTML5
//! - Mute nativo `IsMuted`, cronologia `CanGoBack`/`CanGoForward`, SPA `SourceChanged`
//! - Nota protetta cifrata via Windows DPAPI, acceleratori tastiera globali

mod importer;
mod updater;

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use http::Response;
use serde_json::{json, Value};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    CreateCoreWebView2EnvironmentWithOptions, GetAvailableCoreWebView2BrowserVersionString,
    ICoreWebView2Controller, ICoreWebView2Deferral, ICoreWebView2Environment,
    ICoreWebView2EnvironmentOptions, ICoreWebView2NavigationCompletedEventArgs2,
    ICoreWebView2PermissionRequestedEventArgs, ICoreWebView2PermissionRequestedEventArgs3,
    ICoreWebView2PermissionRequestedEventHandler, ICoreWebView2Profile4, ICoreWebView2Profile7,
    ICoreWebView2_13, ICoreWebView2_3, ICoreWebView2_8, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
    COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN, COREWEBVIEW2_PERMISSION_KIND_CAMERA,
    COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
    COREWEBVIEW2_PERMISSION_STATE_ALLOW, COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
    COREWEBVIEW2_PERMISSION_STATE_DENY, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
};
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, BrowserExtensionEnableCompletedHandler,
    BrowserExtensionRemoveCompletedHandler, ContainsFullScreenElementChangedEventHandler,
    CoreWebView2EnvironmentOptions, CreateCoreWebView2EnvironmentCompletedHandler,
    FocusChangedEventHandler, NavigationCompletedEventHandler, PermissionRequestedEventHandler,
    ProcessFailedEventHandler, ProfileAddBrowserExtensionCompletedHandler,
    ProfileGetBrowserExtensionsCompletedHandler, SetPermissionStateCompletedHandler,
    SourceChangedEventHandler, TrySuspendCompletedHandler, ZoomFactorChangedEventHandler,
};
use windows::core::{Interface, HSTRING, PCWSTR};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT,
};
use winit::application::ApplicationHandler;
use winit::dpi::{LogicalPosition, LogicalSize, PhysicalPosition, PhysicalSize};
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, EventLoop, EventLoopProxy};
use winit::window::{Fullscreen, Icon, Window, WindowId};
use wry::{
    MemoryUsageLevel, Rect, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
    WebViewExtWindows,
};

const TOOLBAR_HEIGHT: f64 = 94.0;
const MAX_IPC_BYTES: usize = 2 * 1024 * 1024;
const BROWSER_ARGS_BASE: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-component-update --disable-domain-reliability --disable-sync";

thread_local! {
    static PREWARMED_MAIN_ENV: RefCell<Option<ICoreWebView2Environment>> = const { RefCell::new(None) };
}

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
    PENDING_PERMS.with(|cell| {
        let mut map = cell.borrow_mut();
        let keys: Vec<u64> = map
            .iter()
            .filter(|(_, p)| filter_tab.map(|t| p.tab_id == t).unwrap_or(true))
            .map(|(k, _)| *k)
            .collect();
        for k in keys {
            if let Some(perm) = map.remove(&k) {
                unsafe {
                    let _ = perm.args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY);
                    if let Some(def) = perm.deferral {
                        let _ = def.Complete();
                    }
                }
            }
        }
    });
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
    has_media_grant: bool,
}

struct KaseApp {
    window: Option<Window>,
    chrome: Option<WebView>,
    chrome_visible: bool,
    last_chrome_size: PhysicalSize<u32>,
    overlay_window: Option<Window>,
    overlay_webview: Option<WebView>,
    overlay_mode: u8, // 0 = nascosto, 1 = toast, 2 = permessi, 3 = suggerimenti URL
    overlay_perm_seq: Option<u64>,
    overlay_perm_active: Arc<AtomicBool>,
    overlay_ready: bool,
    overlay_pending: Option<Value>,
    overlay_size: (u32, u32),
    overlay_anchor: Option<(i32, i32, u32)>,
    overlay_tone: String,
    overlay_shown_at: Instant,
    tabs: HashMap<u64, TabView>,
    active_tab: u64,
    panel_visible: bool,
    hintbox_open: bool,
    occluded: bool,
    last_sent_occluded: bool,
    last_sent_focused: bool,
    fullscreen_tab: Option<u64>,
    was_maximized_before_fs: bool,
    only_https: Arc<AtomicBool>,
    protection_level: Arc<AtomicU8>,
    block_scripts: bool,
    memory_mode: u8, // 0 = off, 1 = 5 min, 2 = 1 min
    ui_dir: PathBuf,
    data_root: PathBuf,
    extensions_dir: PathBuf,
    browser_args_main: String,
    browser_args_tcp: String,
    extensions_loaded: bool,
    normal_env: Option<ICoreWebView2Environment>,
    chrome_ctx: Option<WebContext>,
    normal_ctx: Option<WebContext>,
    private_ctx: Option<WebContext>,
    compat_ctx: Option<WebContext>,
    proxy: EventLoopProxy<IpcEvent>,
    perm_seq: Arc<AtomicU64>,
    dl_seq: Arc<AtomicU64>,
    downloads: Arc<Mutex<Vec<DownloadItem>>>,
    reimport_brave_on_ready: bool,
}

impl KaseApp {
    fn new(proxy: EventLoopProxy<IpcEvent>) -> Self {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(PathBuf::from))
            .unwrap_or_else(|| PathBuf::from("."));

        let candidates = [
            exe_dir.join("ui"),
            PathBuf::from("ui"),
            exe_dir.join("../ui"),
            exe_dir.join("../../ui"),
        ];
        let ui_dir = candidates
            .into_iter()
            .find(|p| p.join("index.html").is_file())
            .unwrap_or_else(|| PathBuf::from("ui"));

        let data_root = local_data_dir().join("KASE.Web");
        let extensions_dir = data_root.join("Extensions");
        let _ = fs::create_dir_all(&data_root);
        let _ = fs::create_dir_all(&extensions_dir);
        // Pulizia residui di sessioni temporanee precedenti prima di inizializzare WebView2.
        let _ = fs::remove_dir_all(data_root.join("Private"));
        let _ = fs::remove_dir_all(data_root.join("CompatTcp"));

        // Profilo UI Chrome dedicato in %LOCALAPPDATA%\KASE.Web\Chrome (funziona anche in Program Files).
        // Migra una tantum l'eventuale profilo legacy <exe_dir>\KASE.exe.WebView2 per non perdere schede/dati.
        let chrome_dir = data_root.join("Chrome");
        if !chrome_dir.exists() {
            let legacy = exe_dir.join("KASE.exe.WebView2");
            if legacy.is_dir() {
                let _ = copy_dir_simple(&legacy, &chrome_dir);
            }
        }

        // Timer leggero ogni 30s per mettere in risparmio memoria (WebView2 Low) le schede inattive.
        let mem_proxy = proxy.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(30));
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

        Self {
            window: None,
            chrome: None,
            chrome_visible: true,
            last_chrome_size: PhysicalSize::new(0, 0),
            overlay_window: None,
            overlay_webview: None,
            overlay_mode: 0,
            overlay_perm_seq: None,
            overlay_perm_active: Arc::new(AtomicBool::new(false)),
            overlay_ready: false,
            overlay_pending: None,
            overlay_size: (380, 68),
            overlay_anchor: None,
            overlay_tone: "moon".to_string(),
            overlay_shown_at: Instant::now(),
            tabs: HashMap::new(),
            active_tab: 0,
            panel_visible: false,
            hintbox_open: false,
            occluded: false,
            last_sent_occluded: false,
            last_sent_focused: true,
            fullscreen_tab: None,
            was_maximized_before_fs: false,
            only_https: Arc::new(AtomicBool::new(true)),
            protection_level: Arc::new(AtomicU8::new(1)),
            block_scripts: false,
            memory_mode: 1,
            ui_dir,
            browser_args_main,
            browser_args_tcp,
            extensions_loaded: false,
            normal_env: None,
            chrome_ctx: Some(WebContext::new(Some(chrome_dir))),
            normal_ctx: Some(WebContext::new(Some(data_root.join("Main")))),
            private_ctx: Some(WebContext::new(Some(data_root.join("Private")))),
            compat_ctx: Some(WebContext::new(Some(data_root.join("CompatTcp")))),
            extensions_dir,
            data_root,
            proxy,
            perm_seq: Arc::new(AtomicU64::new(1)),
            dl_seq: Arc::new(AtomicU64::new(1)),
            downloads: Arc::new(Mutex::new(Vec::new())),
            reimport_brave_on_ready: std::env::args().any(|a| a == "--reimport-brave"),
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
        if main_size.width == 0 || main_size.height == 0 || self.occluded || self.overlay_mode == 0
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
                let max_w = (main_size.width as i32 - (16.0 * scale).round() as i32).max(200);
                let w = ((aw as f64) * scale).round() as i32 + shadow_pad * 2;
                let w = w.clamp((220.0 * scale).round() as i32, max_w);
                let top_px = ((ay as f64) * scale).round() as i32;
                let max_h = (main_size.height as i32 - top_px - (12.0 * scale).round() as i32)
                    .max((80.0 * scale).round() as i32);
                let h = ((self.overlay_size.1 as f64) * scale).round() as i32;
                let h = h.clamp((64.0 * scale).round() as i32, max_h);
                let x = main_pos.x + ((ax as f64) * scale).round() as i32 - shadow_pad;
                let y = main_pos.y + top_px - shadow_pad;
                (x, y, w, h)
            } else {
                return;
            }
        } else {
            let max_w = (main_size.width as i32 - (32.0 * scale).round() as i32).max(200);
            let max_h = (main_size.height as i32 - (48.0 * scale).round() as i32).max(52);
            let w = ((self.overlay_size.0 as f64) * scale).round() as i32;
            let h = ((self.overlay_size.1 as f64) * scale).round() as i32;
            let w = w.clamp((180.0 * scale).round() as i32, max_w);
            let h = h.clamp((52.0 * scale).round() as i32, max_h);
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
        place_overlay_native(ov_w, x, y, w, h, show_now);
        if show_now {
            let _ = ov_wv.set_visible(true);
        }
    }

    fn hide_overlay(&mut self) {
        let was_open = self.overlay_mode != 0;
        self.overlay_mode = 0;
        self.overlay_perm_seq = None;
        self.overlay_anchor = None;
        self.overlay_perm_active.store(false, Ordering::Relaxed);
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

    fn show_overlay_toast(&mut self, text: &str) {
        // La pillola permessi e i suggerimenti URL attivi non vengono sovrascritti dai Toast.
        if self.overlay_mode == 2 || self.overlay_mode == 3 {
            return;
        }
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        if sz.width == 0 || sz.height == 0 || self.occluded {
            return;
        }
        self.overlay_mode = 1;
        self.overlay_perm_seq = None;
        self.overlay_anchor = None;
        self.overlay_perm_active.store(false, Ordering::Relaxed);
        // Dimensione iniziale stimata, raffinata subito da overlay-resize.
        let est_w = (text.chars().count() as u32 * 8 + 76).clamp(180, 480);
        self.overlay_size = (est_w, 68);
        if let Some(ov_w) = &self.overlay_window {
            configure_overlay_exstyle(ov_w, true, true);
        }
        self.position_overlay(true);
        self.send_overlay_json(json!({
            "op": "toast",
            "text": text
        }));
    }

    fn show_overlay_suggest(&mut self, left: i32, top: i32, width: u32, payload: Value) {
        if self.overlay_mode == 2 {
            return;
        }
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        if sz.width == 0 || sz.height == 0 || self.occluded {
            return;
        }
        let was_suggest = self.overlay_mode == 3;
        let new_anchor = Some((left, top, width));
        let anchor_changed = self.overlay_anchor != new_anchor;
        self.overlay_mode = 3;
        self.overlay_perm_seq = None;
        self.overlay_perm_active.store(true, Ordering::Relaxed);
        self.overlay_anchor = new_anchor;
        if !was_suggest {
            self.overlay_size = (width.max(240) + 28, 220);
            if let Some(ov_w) = &self.overlay_window {
                configure_overlay_exstyle(ov_w, true, false);
            }
            self.position_overlay(true);
        } else if anchor_changed {
            self.position_overlay(false);
        }
        self.send_overlay_json(payload);
    }

    fn show_overlay_perm(&mut self, payload: Value) {
        let Some(main_w) = &self.window else {
            return;
        };
        let sz = main_w.inner_size();
        if sz.width == 0 || sz.height == 0 || self.occluded {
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
        let seq = payload.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
        self.overlay_mode = 2;
        self.overlay_perm_seq = Some(seq);
        self.overlay_anchor = None;
        self.overlay_perm_active.store(true, Ordering::Relaxed);
        self.overlay_shown_at = Instant::now();
        self.overlay_size = (560, 76);
        if let Some(ov_w) = &self.overlay_window {
            configure_overlay_exstyle(ov_w, false, false);
        }
        self.position_overlay(true);
        self.send_overlay_json(payload);
        if let Some(ov_w) = &self.overlay_window {
            ov_w.focus_window();
        }
        if let Some(ov_wv) = &self.overlay_webview {
            let _ = ov_wv.focus();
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
                let tone = self.overlay_tone.clone();
                self.send_overlay_json(json!({ "op": "tone", "tone": tone }));
                if let Some(pending) = self.overlay_pending.take() {
                    self.send_overlay_json(pending);
                }
            }
            "overlay-resize" => {
                if self.overlay_mode != 0 {
                    let w = v.get("w").and_then(|x| x.as_u64()).unwrap_or(320) as u32;
                    let h = v.get("h").and_then(|x| x.as_u64()).unwrap_or(68) as u32;
                    let max_h = if self.overlay_mode == 3 { 520 } else { 160 };
                    let next = (w.clamp(160, 1100), h.clamp(52, max_h));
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
                if action == "open" && self.overlay_mode == 3 {
                    self.hide_overlay();
                }
                self.send_json(json!({
                    "op": "overlay-suggest-action",
                    "index": index,
                    "action": action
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

    fn tab_bounds(&self) -> Rect {
        let Some(window) = &self.window else {
            return Rect::default();
        };
        let scale = window.scale_factor();
        let size = window.inner_size();
        let top = if self.fullscreen_tab.is_some() {
            0
        } else {
            (TOOLBAR_HEIGHT * scale).round() as i32
        };
        let height = (size.height as i32 - top).max(0) as u32;
        Rect {
            position: PhysicalPosition::new(0, top).into(),
            size: PhysicalSize::new(size.width, height).into(),
        }
    }

    fn update_layout(&mut self, mark_inactive_dirty: bool) {
        let Some(window) = &self.window else {
            return;
        };
        let size = window.inner_size();
        let hidden_win = size.width == 0 || size.height == 0 || self.occluded;
        if hidden_win != self.last_sent_occluded {
            self.last_sent_occluded = hidden_win;
            self.send_json(json!({ "op": "window-occluded", "occluded": hidden_win }));
        }
        if let Some(chrome) = &self.chrome {
            let want_chrome = !hidden_win;
            if want_chrome != self.chrome_visible {
                let _ = chrome.set_visible(want_chrome);
                self.chrome_visible = want_chrome;
            }
            if want_chrome && size != self.last_chrome_size {
                let _ = chrome.set_bounds(Rect {
                    position: PhysicalPosition::new(0, 0).into(),
                    size: size.into(),
                });
                self.last_chrome_size = size;
            }
        }
        let bounds = self.tab_bounds();
        let show_active = !hidden_win
            && self.active_tab != 0
            && (self.fullscreen_tab.is_some() || (!self.panel_visible && !self.hintbox_open));

        for (&id, tab) in &mut self.tabs {
            let is_active = id == self.active_tab;
            if is_active {
                if !hidden_win && (mark_inactive_dirty || tab.dirty_bounds) {
                    let _ = tab.webview.set_bounds(bounds);
                    tab.dirty_bounds = false;
                }
                if tab.visible != show_active {
                    let _ = tab.webview.set_visible(show_active);
                    tab.visible = show_active;
                }
            } else {
                if mark_inactive_dirty {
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
            } else if self.overlay_mode != 0 {
                self.hide_overlay();
            }
        } else if self.overlay_mode != 0 {
            self.position_overlay(false);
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
        let Some(rest) = low.strip_prefix("http://") else {
            return false;
        };
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        host == "localhost"
            || host.starts_with("localhost:")
            || host == "127.0.0.1"
            || host.starts_with("127.0.0.1:")
            || host == "[::1]"
            || host.starts_with("[::1]:")
    }

    fn is_oauth_popup_url(url: &str) -> bool {
        let low = url.trim().to_ascii_lowercase();
        if low == "about:blank" {
            return true;
        }
        low.starts_with("https://accounts.google.com/")
            || low.starts_with("https://accounts.youtube.com/")
            || low.starts_with("https://login.live.com/")
            || low.starts_with("https://login.microsoftonline.com/")
            || low.starts_with("https://appleid.apple.com/")
            || low.starts_with("https://github.com/login")
            || low.starts_with("https://discord.com/oauth2")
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

    fn open_or_navigate_tab(&mut self, id: u64, url: String, private: bool, compat_tcp: bool) {
        if !Self::is_allowed_web_url(&url) {
            self.send_json(json!({ "op": "error", "id": id }));
            return;
        }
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
        }

        if self.tabs.contains_key(&id) {
            self.activate_tab(id);
            if let Some(existing) = self.tabs.get_mut(&id) {
                existing.url = url.clone();
                existing.busy = true;
                let _ = existing.webview.load_url(&url);
            }
            self.send_tab_state(id, 0, true);
            return;
        }

        if self.window.is_none() {
            return;
        }
        // Recupera l'environment pre-riscaldato se pronto (elimina 400-1200ms di cold-start).
        if self.normal_env.is_none() {
            let warm = PREWARMED_MAIN_ENV.with(|c| c.borrow_mut().take());
            if warm.is_some() {
                self.normal_env = warm;
            }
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
        let dl_seq = self.dl_seq.clone();
        let downloads_start = self.downloads.clone();
        let downloads_done = self.downloads.clone();
        let dl_scope = if private || compat_tcp { id } else { 0 };
        let initial_url = url.clone();

        let window = self.window.as_ref().unwrap();
        let reuse_env = if !compat_tcp {
            self.normal_env.clone()
        } else {
            None
        };
        let ctx = if compat_tcp {
            self.compat_ctx.as_mut()
        } else if private {
            self.private_ctx.as_mut()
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

        builder = builder
            .with_bounds(bounds)
            .with_background_color((2, 2, 4, 255))
            .with_additional_browser_args(browser_args)
            .with_browser_extensions_enabled(enable_ext)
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
                // Consenti popup nativi OAuth/2FA (preserva window.opener e profilo) per target vuoto,
                // endpoint OAuth noti o popup JS espliciti con dimensioni/posizione (non <a target="_blank">).
                let is_js_popup = features.size.is_some() || features.position.is_some();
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
                let mut target_dir = downloads_dir();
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
                target_dir.push(&safe_name);
                *dest_path = target_dir.clone();

                let dl_id = dl_seq.fetch_add(1, Ordering::Relaxed);
                if let Ok(mut list) = downloads_start.lock() {
                    list.push(DownloadItem {
                        id: dl_id,
                        scope: dl_scope,
                        state: 0,
                        got: 0,
                        total: 0,
                        path: target_dir,
                        name: safe_name,
                    });
                    if list.len() > 96 {
                        list.remove(0);
                    }
                }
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
                // Applica blocco JS iniziale e registra handler nativi WebView2.
                apply_script_setting(&webview, !self.block_scripts);
                attach_webview2_handlers(
                    id,
                    &webview,
                    self.proxy.clone(),
                    self.only_https.clone(),
                    self.protection_level.clone(),
                    self.perm_seq.clone(),
                    self.overlay_perm_active.clone(),
                );
                self.tabs.insert(
                    id,
                    TabView {
                        webview,
                        url: initial_url,
                        title: String::new(),
                        private,
                        compat_tcp,
                        zoom: 1.0,
                        muted: false,
                        busy: true,
                        visible: true,
                        can_back: false,
                        can_next: false,
                        dirty_bounds: false,
                        last_active: Instant::now(),
                        low_memory: false,
                        suspended: false,
                        has_media_grant: false,
                    },
                );
                self.activate_tab(id);
                self.send_tab_state(id, 0, true);
            }
            Err(_) => {
                self.send_json(json!({ "op": "error", "id": id }));
            }
        }
    }

    fn register_extension_live(&self, ext_dir: &Path) {
        if !ext_dir.is_dir() {
            return;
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
                            let _ = p7.AddBrowserExtension(&hs, &handler);
                        }
                    }
                }
            }
        }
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
                w.set_fullscreen(None);
                if self.was_maximized_before_fs {
                    w.set_maximized(true);
                }
            }
            self.update_layout(true);
        }
    }

    fn wipe_temp_profiles(&mut self) {
        self.private_ctx = None;
        self.compat_ctx = None;
        let _ = fs::remove_dir_all(self.data_root.join("Private"));
        let _ = fs::remove_dir_all(self.data_root.join("CompatTcp"));
    }

    fn handle_downloads_cmd(&self, scope: u64, action: u64, target_id: u64) {
        let list = self.downloads.lock().ok();
        let Some(mut items) = list else {
            self.send_json(json!({ "op": "transfer-end", "scope": scope }));
            return;
        };
        if action == 1 || action == 2 {
            if let Some(item) = items.iter().find(|x| x.id == target_id && x.scope == scope) {
                if item.path.is_file() {
                    if action == 1 {
                        if !open_file_default(&item.path) {
                            self.send_json(json!({ "op": "file-error" }));
                        }
                    } else {
                        reveal_in_explorer(&item.path);
                    }
                } else {
                    self.send_json(json!({ "op": "file-error" }));
                }
            }
            return;
        }
        if action == 3 {
            if let Some(item) = items.iter_mut().find(|x| x.id == target_id && x.scope == scope) {
                item.state = 2;
            }
        }
        let records: Vec<Value> = items
            .iter()
            .filter(|x| x.scope == scope)
            .map(|x| {
                let can_open = is_safe_open_ext(&x.path);
                json!([x.id, x.state, x.got, x.total, if can_open { 1 } else { 0 }, x.name])
            })
            .collect();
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
                self.hide_overlay();
                self.overlay_webview = None;
                self.overlay_window = None;
                drain_pending_perms(None);
                self.tabs.clear();
                self.wipe_temp_profiles();
                event_loop.exit();
            }
            "drag" => {
                if let Some(w) = &self.window {
                    let _ = w.drag_window();
                }
            }
            "go" | "private" | "compat" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                let url = v.get("url").and_then(|x| x.as_str()).unwrap_or("");
                if id > 0 && !url.is_empty() {
                    self.open_or_navigate_tab(id, url.to_string(), cmd == "private", cmd == "compat");
                }
            }
            "activate" | "show" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                self.activate_tab(id);
            }
            "close" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if self.fullscreen_tab == Some(id) {
                    self.exit_fullscreen_if_active();
                }
                if self.active_tab == id && self.overlay_mode == 2 {
                    self.dismiss_overlay_perm(false);
                }
                drain_pending_perms(Some(id));
                self.tabs.remove(&id);
                if self.active_tab == id {
                    self.active_tab = 0;
                }
                self.update_layout(false);
            }
            "back" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if let Some(tab) = self.tabs.get_mut(&id) {
                    Self::resume_tab_if_needed(tab);
                    unsafe {
                        let _ = tab.webview.webview().GoBack();
                    }
                }
            }
            "next" => {
                let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
                if let Some(tab) = self.tabs.get_mut(&id) {
                    Self::resume_tab_if_needed(tab);
                    unsafe {
                        let _ = tab.webview.webview().GoForward();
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
                } else if self.overlay_mode == 3 {
                    self.hide_overlay();
                }
                self.panel_visible = true;
                self.update_layout(false);
            }
            "panel-close" => {
                self.panel_visible = false;
                self.update_layout(false);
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
                self.exit_fullscreen_if_active();
                self.hide_overlay();
                drain_pending_perms(None);
                for tab in self.tabs.values() {
                    let _ = tab.webview.clear_all_browsing_data();
                }
                self.tabs.clear();
                self.active_tab = 0;
                self.normal_env = None;
                self.extensions_loaded = false;
                PREWARMED_MAIN_ENV.with(|c| *c.borrow_mut() = None);
                self.normal_ctx = None;
                self.private_ctx = None;
                self.compat_ctx = None;

                let data_root = self.data_root.clone();
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let mut ok = true;
                    for dir in ["Main", "Private", "CompatTcp", "Favicons"] {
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
                self.show_overlay_suggest(
                    left,
                    top,
                    width,
                    json!({
                        "op": "suggest",
                        "title": title,
                        "items": items,
                        "pick": pick
                    }),
                );
            }
            "overlay-suggest-pick" => {
                if self.overlay_mode == 3 {
                    let pick = v.get("pick").and_then(|x| x.as_i64()).unwrap_or(-1);
                    self.send_overlay_json(json!({
                        "op": "suggest-pick",
                        "pick": pick
                    }));
                }
            }
            "overlay-hide" => {
                let kind = v.get("kind").and_then(|x| x.as_str()).unwrap_or("all");
                if kind == "all"
                    || (kind == "perm" && self.overlay_mode == 2)
                    || (kind == "toast" && self.overlay_mode == 1)
                    || (kind == "suggest" && self.overlay_mode == 3)
                {
                    self.hide_overlay();
                }
            }
            "overlay-tone" => {
                let tone = v.get("tone").and_then(|x| x.as_str()).unwrap_or("moon");
                if matches!(tone, "moon" | "ice" | "iris" | "rose") {
                    self.overlay_tone = tone.to_string();
                    if self.overlay_ready {
                        self.send_overlay_json(json!({ "op": "tone", "tone": tone }));
                    }
                }
            }
            "copy-text" => {
                let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("");
                if !text.is_empty() && text.len() <= 16_384 {
                    let _ = copy_text_to_clipboard(text);
                }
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
                let ok = importer::toggle_installed_extension(&self.data_root, id, enable);
                let mut live_ok = false;
                if ok {
                    if enable {
                        let path = self.extensions_dir.join(id);
                        self.register_extension_live(&path);
                        live_ok = self.sync_extension_live(id, &ext_name, false, true);
                    } else {
                        live_ok = self.sync_extension_live(id, &ext_name, false, false);
                    }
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
                let source = v.get("source").and_then(|x| x.as_str()).unwrap_or("").to_string();
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let info = updater::check_for_updates(&source);
                    let _ = proxy.send_event(IpcEvent::Internal(json!({
                        "op": "__update_forward",
                        "payload": info
                    })));
                });
            }
            "update-install" => {
                let url = v.get("url").and_then(|x| x.as_str()).unwrap_or("").to_string();
                let sha = v.get("sha256").and_then(|x| x.as_str()).unwrap_or("").to_string();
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
            "default-check" => self.send_json(json!({ "op": "default-status", "state": "none" })),
            "default-apps" => {
                if !open_uri("ms-settings:defaultapps") {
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
            "login?" => self.send_json(json!({ "op": "login", "state": "0" })),
            "login-on" | "login-off" => self.send_json(json!({ "op": "login", "state": "error" })),
            "ready" => {
                self.send_json(json!({ "op": "app-version", "version": updater::CURRENT_VERSION }));
                if self.reimport_brave_on_ready {
                    self.reimport_brave_on_ready = false;
                    let proxy = self.proxy.clone();
                    std::thread::spawn(move || {
                        if let Ok(res) = importer::run_import("brave", true, true, true) {
                            let _ = proxy.send_event(IpcEvent::Internal(json!({
                                "op": "__import_result",
                                "ok": true,
                                "auto": true,
                                "browser": res.browser_name,
                                "bookmarks": res.bookmarks.into_iter().map(|e| json!({"title": e.title, "url": e.url})).collect::<Vec<_>>(),
                                "history": res.history.into_iter().map(|e| json!({"title": e.title, "url": e.url, "at": e.at})).collect::<Vec<_>>(),
                                "tabs": res.tabs.into_iter().map(|e| json!({"title": e.title, "url": e.url})).collect::<Vec<_>>(),
                                "note": res.note
                            })));
                        }
                    });
                }
            }
            "memory-0" => {
                self.memory_mode = 0;
                for tab in self.tabs.values_mut() {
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
            "memory-1" => self.memory_mode = 1,
            "memory-2" => self.memory_mode = 2,
            "tray-on" | "tray-off" | "tray-it" | "tray-en" | "tray-ru" | "mini-on" | "mini-off" => {}
            _ => {}
        }
    }

    fn handle_internal(&mut self, event_loop: &ActiveEventLoop, v: Value) {
        let Some(op) = v.get("op").and_then(|x| x.as_str()) else {
            return;
        };
        let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);

        match op {
            "__import_browsers" => {
                self.send_json(json!({
                    "op": "import-browsers",
                    "browsers": v.get("browsers").cloned().unwrap_or_else(|| json!([]))
                }));
            }
            "__mem_tick" => {
                let threshold_secs: u64 = match self.memory_mode {
                    2 => 60,
                    1 => 300,
                    _ => return,
                };
                let now = Instant::now();
                let active = self.active_tab;
                for (&id, tab) in &mut self.tabs {
                    if id == active
                        || tab.low_memory
                        || tab.suspended
                        || tab.busy
                        || tab.has_media_grant
                    {
                        continue;
                    }
                    // Esclude le schede con audio in riproduzione (YouTube/musica in background).
                    let playing_audio = unsafe {
                        tab.webview
                            .webview()
                            .cast::<ICoreWebView2_8>()
                            .and_then(|w8| {
                                let mut playing = windows::core::BOOL(0);
                                w8.IsDocumentPlayingAudio(&mut playing)?;
                                Ok(playing.as_bool())
                            })
                            .unwrap_or(false)
                    };
                    if playing_audio {
                        continue;
                    }
                    if now.duration_since(tab.last_active).as_secs() >= threshold_secs {
                        if tab.webview.set_memory_usage_level(MemoryUsageLevel::Low).is_ok() {
                            tab.low_memory = true;
                        }
                        if !tab.suspended {
                            let ok_suspend = unsafe {
                                tab.webview
                                    .webview()
                                    .cast::<ICoreWebView2_3>()
                                    .and_then(|w3| {
                                        let h = TrySuspendCompletedHandler::create(Box::new(
                                            |_, _| Ok(()),
                                        ));
                                        w3.TrySuspend(&h)
                                    })
                                    .is_ok()
                            };
                            if ok_suspend {
                                tab.suspended = true;
                            }
                        }
                    }
                }
            }
            "__import_result" => {
                if let Some(paths) = v.get("extensionPaths").and_then(|x| x.as_array()) {
                    for p in paths {
                        if let Some(ps) = p.as_str() {
                            self.register_extension_live(Path::new(ps));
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
                    self.send_json(payload.clone());
                }
            }
            "__update_apply_exit" => {
                self.tabs.clear();
                self.wipe_temp_profiles();
                event_loop.exit();
            }
            "__clear_done" => {
                let ok = v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false);
                self.normal_ctx = Some(WebContext::new(Some(self.data_root.join("Main"))));
                self.private_ctx = Some(WebContext::new(Some(self.data_root.join("Private"))));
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
            "__nav" => {
                if let Some(raw_url) = v.get("url").and_then(|x| x.as_str()) {
                    let url: String = raw_url.chars().take(8192).collect();
                    if let Some(tab) = self.tabs.get_mut(&id) {
                        tab.url = url;
                        tab.busy = true;
                    }
                    self.send_tab_state(id, 0, true);
                }
            }
            "__source" => {
                if let Some(raw_url) = v.get("url").and_then(|x| x.as_str()) {
                    let url: String = raw_url.chars().take(8192).collect();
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
                    // Ignora 0 (HTTP 4xx/5xx come Cloudflare 403/503 o 404), 9 (ConnectionAborted) e 14 (OperationCanceled).
                    if success || reason == 0 || reason == 9 || reason == 14 || http_status >= 400 {
                        self.send_tab_state(id, 1, true);
                    } else {
                        self.send_json(json!({
                            "op": "network",
                            "id": id,
                            "reason": reason,
                            "url": url
                        }));
                    }
                }
            }
            "__chrome_crashed" => {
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
                drain_pending_perms(Some(id));
                self.tabs.remove(&id);
                if self.active_tab == id {
                    self.active_tab = 0;
                }
                self.update_layout(false);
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
            "__dl_blocked" => {
                self.send_json(json!({ "op": "download-blocked" }));
            }
            "__dl_done" => {
                self.send_json(json!({ "op": "transfer-dirty" }));
            }
            "__fullscreen" => {
                let on = v.get("on").and_then(|x| x.as_bool()).unwrap_or(false);
                if on && self.fullscreen_tab.is_none() && id == self.active_tab {
                    if self.overlay_mode == 3 {
                        self.hide_overlay();
                        self.send_json(json!({ "op": "overlay-suggest-close" }));
                    } else if self.overlay_mode == 1 {
                        self.hide_overlay();
                    }
                    if let Some(w) = &self.window {
                        self.was_maximized_before_fs = w.is_maximized();
                        w.set_fullscreen(Some(Fullscreen::Borderless(None)));
                    }
                    self.fullscreen_tab = Some(id);
                    self.update_layout(true);
                } else if !on && self.fullscreen_tab == Some(id) {
                    self.exit_fullscreen_if_active();
                }
            }
            "__tab_got_focus" => {
                if self.overlay_mode == 3 {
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
        let icon = load_window_icon();
        let mut attrs = Window::default_attributes()
            .with_title("KASE")
            .with_decorations(false)
            .with_inner_size(LogicalSize::new(1280.0, 800.0))
            .with_min_inner_size(LogicalSize::new(640.0, 480.0));
        if let Some(ic) = icon {
            attrs = attrs.with_window_icon(Some(ic));
        }

        let window = event_loop
            .create_window(attrs)
            .expect("impossibile creare la finestra KASE");

        apply_native_win11_frame(&window);

        let ui_dir = self.ui_dir.clone();
        let canon_ui = fs::canonicalize(&ui_dir).unwrap_or_else(|_| ui_dir.clone());
        let canon_ui_ov = canon_ui.clone();
        let fav_dir = self.data_root.join("Favicons");
        let _ = fs::create_dir_all(&fav_dir);
        let fav_limiter = Arc::new((Mutex::new(0usize), Condvar::new()));
        let fav_mem: Arc<Mutex<HashMap<String, Option<Vec<u8>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let proxy = self.proxy.clone();
        let proxy_key = self.proxy.clone();
        let size = window.inner_size();

        let proxy_chrome_crash = self.proxy.clone();
        let chrome_args = self.browser_args_main.clone();
        let chrome_builder = match self.chrome_ctx.as_mut() {
            Some(ctx) => WebViewBuilder::new_with_web_context(ctx),
            None => WebViewBuilder::new(),
        };
        let chrome = chrome_builder
            .with_bounds(Rect {
                position: LogicalPosition::new(0.0, 0.0).into(),
                size: PhysicalSize::new(size.width, size.height).into(),
            })
            .with_background_color((2, 2, 4, 255))
            .with_additional_browser_args(&chrome_args)
            .with_browser_accelerator_keys(false)
            .with_asynchronous_custom_protocol("kase".into(), move |_id, req, responder| {
                let raw_path = req.uri().path();
                if raw_path == "/favicon" {
                    let host = req
                        .uri()
                        .query()
                        .and_then(|q| {
                            q.split('&').find_map(|kv| kv.strip_prefix("host="))
                        })
                        .map(percent_decode)
                        .unwrap_or_default()
                        .to_ascii_lowercase();
                    if !is_safe_host(&host) {
                        responder.respond(
                            Response::builder()
                                .status(400)
                                .body(Cow::Owned(Vec::new()))
                                .unwrap(),
                        );
                        return;
                    }
                    // Cache in RAM (0 I/O disco su hit + negative-cache su 404 per non rispawnare curl.exe).
                    if let Ok(mem) = fav_mem.lock() {
                        if let Some(cached) = mem.get(&host) {
                            match cached {
                                Some(bytes) => responder.respond(
                                    Response::builder()
                                        .status(200)
                                        .header("Content-Type", "image/png")
                                        .header("Cache-Control", "public, max-age=604800")
                                        .body(Cow::Owned(bytes.clone()))
                                        .unwrap(),
                                ),
                                None => responder.respond(
                                    Response::builder()
                                        .status(404)
                                        .header("Cache-Control", "public, max-age=3600")
                                        .body(Cow::Owned(Vec::new()))
                                        .unwrap(),
                                ),
                            }
                            return;
                        }
                    }
                    let cache_path = fav_dir.join(format!("{host}.png"));
                    if let Ok(bytes) = fs::read(&cache_path) {
                        if !bytes.is_empty() {
                            if let Ok(mut mem) = fav_mem.lock() {
                                if mem.len() < 512 {
                                    mem.insert(host.clone(), Some(bytes.clone()));
                                }
                            }
                            responder.respond(
                                Response::builder()
                                    .status(200)
                                    .header("Content-Type", "image/png")
                                    .header("Cache-Control", "public, max-age=604800")
                                    .body(Cow::Owned(bytes))
                                    .unwrap(),
                            );
                            return;
                        }
                    }
                    let limiter = fav_limiter.clone();
                    let mem_bg = fav_mem.clone();
                    std::thread::spawn(move || {
                        let (lock, cvar) = &*limiter;
                        let mut active = lock.lock().unwrap();
                        while *active >= 6 {
                            active = cvar.wait(active).unwrap();
                        }
                        *active += 1;
                        drop(active);

                        let fetched = fetch_favicon_png(&host, &cache_path);

                        let mut active = lock.lock().unwrap();
                        *active = active.saturating_sub(1);
                        cvar.notify_one();
                        drop(active);

                        if let Ok(mut mem) = mem_bg.lock() {
                            if mem.len() < 512 {
                                mem.insert(host, fetched.clone());
                            }
                        }

                        match fetched {
                            Some(bytes) => responder.respond(
                                Response::builder()
                                    .status(200)
                                    .header("Content-Type", "image/png")
                                    .header("Cache-Control", "public, max-age=604800")
                                    .body(Cow::Owned(bytes))
                                    .unwrap(),
                            ),
                            None => responder.respond(
                                Response::builder()
                                    .status(404)
                                    .header("Cache-Control", "public, max-age=3600")
                                    .body(Cow::Owned(Vec::new()))
                                    .unwrap(),
                            ),
                        }
                    });
                    return;
                }

                let decoded = percent_decode(raw_path);
                let rel = decoded.trim_start_matches('/');
                let rel = if rel.is_empty() { "index.html" } else { rel };
                if !is_safe_rel_path(rel) {
                    responder.respond(
                        Response::builder()
                            .status(403)
                            .body(Cow::Owned(Vec::new()))
                            .unwrap(),
                    );
                    return;
                }
                let candidate = canon_ui.join(rel);
                let Ok(real) = fs::canonicalize(&candidate) else {
                    responder.respond(
                        Response::builder()
                            .status(404)
                            .body(Cow::Owned(Vec::new()))
                            .unwrap(),
                    );
                    return;
                };
                if !real.starts_with(&canon_ui) {
                    responder.respond(
                        Response::builder()
                            .status(403)
                            .body(Cow::Owned(Vec::new()))
                            .unwrap(),
                    );
                    return;
                }
                match fs::read(&real) {
                    Ok(bytes) => responder.respond(
                        Response::builder()
                            .status(200)
                            .header("Content-Type", content_type(rel))
                            .body(Cow::Owned(bytes))
                            .unwrap(),
                    ),
                    Err(_) => responder.respond(
                        Response::builder()
                            .status(404)
                            .body(Cow::Owned(Vec::new()))
                            .unwrap(),
                    ),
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
                    let _ = proxy.send_event(IpcEvent::FromUi(body.to_string()));
                }
            })
            .with_url("kase://localhost/index.html")
            .build_as_child(&window)
            .expect("impossibile creare il WebView2 dell'interfaccia KASE");

        // Acceleratori tastiera anche quando ha il focus l'interfaccia chrome.
        attach_accelerator_handler(
            &chrome.controller(),
            proxy_key,
            true,
            self.overlay_perm_active.clone(),
        );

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

        // Finestra overlay nativa owned dalla finestra principale (riusa chrome.environment(), 0% CPU/GPU a riposo).
        let chrome_env = chrome.environment();
        let (overlay_window, overlay_webview) =
            self.create_overlay_surface(event_loop, &window, &canon_ui_ov, chrome_env);

        // Pre-riscalda in modo asincrono l'environment WebView2 del profilo Main (elimina il cold-start sulla 1ª ricerca/scheda).
        prewarm_main_env(&self.data_root.join("Main"), &self.browser_args_main);

        self.last_chrome_size = size;
        self.chrome_visible = true;
        self.window = Some(window);
        self.chrome = Some(chrome);
        self.overlay_window = overlay_window;
        self.overlay_webview = overlay_webview;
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
                WindowEvent::Focused(false) => {
                    if self.overlay_mode == 2
                        && self.overlay_shown_at.elapsed() > Duration::from_millis(200)
                    {
                        self.dismiss_overlay_perm(false);
                    }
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
                self.hide_overlay();
                self.overlay_webview = None;
                self.overlay_window = None;
                drain_pending_perms(None);
                self.tabs.clear();
                self.wipe_temp_profiles();
                event_loop.exit();
            }
            WindowEvent::Resized(_) => {
                self.update_layout(true);
            }
            WindowEvent::ScaleFactorChanged { .. } => {
                self.update_layout(true);
                self.notify_position_changed();
            }
            WindowEvent::Moved(_) => {
                self.notify_position_changed();
            }
            WindowEvent::Occluded(occ) => {
                self.occluded = occ;
                self.update_layout(false);
            }
            WindowEvent::Focused(focused) => {
                if focused != self.last_sent_focused {
                    self.last_sent_focused = focused;
                    self.send_json(json!({ "op": "window-focused", "focused": focused }));
                }
                if focused {
                    if self.overlay_mode == 2
                        && self.overlay_shown_at.elapsed() > Duration::from_millis(200)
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

        let ui_dir = canon_ui.to_path_buf();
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
                let rel = decoded.trim_start_matches('/');
                let rel = if rel.is_empty() { "overlay.html" } else { rel };
                if !is_safe_rel_path(rel) {
                    respond(403, None, Vec::new());
                    return;
                }
                let candidate = ui_dir.join(rel);
                let Ok(real) = fs::canonicalize(&candidate) else {
                    respond(404, None, Vec::new());
                    return;
                };
                if !real.starts_with(&ui_dir) {
                    respond(403, None, Vec::new());
                    return;
                }
                match fs::read(&real) {
                    Ok(bytes) => respond(200, Some(content_type(rel)), bytes),
                    Err(_) => respond(404, None, Vec::new()),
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
    overlay_perm_active: Arc<AtomicBool>,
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
                (false, false, false, 0x1B) if overlay_perm_active.load(Ordering::Relaxed) => {
                    Some("__overlay_esc")
                }
                (true, false, false, 0x54) => Some("new"),       // Ctrl+T
                (true, false, false, 0x57) => Some("close"),     // Ctrl+W
                (true, false, false, 0x4C) => Some("focus"),     // Ctrl+L
                (true, false, false, 0x4B) if is_chrome => Some("focus"), // Ctrl+K solo su chrome (libero per Discord/Docs)
                (false, false, true, 0x44) => Some("focus"),     // Alt+D
                (true, true, false, 0x43) => Some("copy-url"),   // Ctrl+Shift+C
                (true, false, false, 0x52)
                | (true, true, false, 0x52)
                | (false, false, false, 0x74)
                | (true, false, false, 0x74) => Some("reload"),  // Ctrl+R / Ctrl+Shift+R / F5 / Ctrl+F5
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

fn attach_webview2_handlers(
    id: u64,
    webview: &WebView,
    proxy: EventLoopProxy<IpcEvent>,
    _only_https: Arc<AtomicBool>,
    protect: Arc<AtomicU8>,
    perm_seq: Arc<AtomicU64>,
    overlay_perm_active: Arc<AtomicBool>,
) {
    let wv = webview.webview();
    let ctrl = webview.controller();
    attach_accelerator_handler(&ctrl, proxy.clone(), false, overlay_perm_active);

    let mut token = 0i64;

    // GotFocus: chiude istantaneamente i suggerimenti barra indirizzi quando l'utente clicca sulla pagina web.
    let p_focus = proxy.clone();
    let focus_handler = FocusChangedEventHandler::create(Box::new(move |_sender, _args| {
        let _ = p_focus.send_event(IpcEvent::Internal(json!({ "op": "__tab_got_focus" })));
        Ok(())
    }));
    unsafe {
        let _ = ctrl.add_GotFocus(&focus_handler, &mut token);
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

    // NavigationCompleted (successo reale / errori TLS & rete; preserva pagine HTTP 4xx/5xx e Cloudflare)
    let p_done = proxy.clone();
    let done_handler = NavigationCompletedEventHandler::create(Box::new(move |_sender, args| {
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
                let _ = p_done.send_event(IpcEvent::Internal(json!({
                    "op": "__completed",
                    "id": id,
                    "ok": ok.as_bool(),
                    "reason": status.0,
                    "http": http_code
                })));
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

fn is_safe_host(host: &str) -> bool {
    if host.is_empty() || host.len() > 253 || host.contains("..") || !host.contains('.') {
        return false;
    }
    host.bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
}

fn fetch_favicon_png(host: &str, cache_path: &Path) -> Option<Vec<u8>> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let url = format!("https://www.google.com/s2/favicons?domain={host}&sz=32");
    let out = Command::new("curl.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--fail",
            "--silent",
            "--location",
            "--proto",
            "=https",
            "--max-time",
            "5",
            &url,
        ])
        .output()
        .ok()?;
    if !out.status.success() || out.stdout.len() < 32 || out.stdout.len() > 131_072 {
        return None;
    }
    let b = &out.stdout;
    let is_img = b.starts_with(b"\x89PNG\r\n\x1a\n")
        || b.starts_with(b"\x00\x00\x01\x00")
        || b.starts_with(b"GIF8")
        || b.starts_with(b"\xFF\xD8\xFF")
        || (b.len() >= 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP");
    if !is_img {
        return None;
    }
    // Scrittura atomica su file temporaneo + rename per evitare race tra schede sullo stesso host.
    let tmp = cache_path.with_extension(format!("{:?}.tmp", std::thread::current().id()));
    if fs::write(&tmp, b).is_ok() {
        let _ = fs::rename(&tmp, cache_path);
        let _ = fs::remove_file(&tmp);
    }
    Some(out.stdout)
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
        "download".to_string()
    } else {
        trimmed.chars().take(180).collect()
    }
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

fn prewarm_main_env(main_dir: &Path, browser_args: &str) {
    let opts = CoreWebView2EnvironmentOptions::default();
    unsafe {
        opts.set_additional_browser_arguments(browser_args.to_string());
        opts.set_are_browser_extensions_enabled(true);
    }
    let env_opts: ICoreWebView2EnvironmentOptions = opts.into();
    let user_data = HSTRING::from(main_dir);
    let handler = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(|err, env| {
        if err.is_ok() {
            if let Some(e) = env {
                PREWARMED_MAIN_ENV.with(|c| {
                    *c.borrow_mut() = Some(e);
                });
            }
        }
        Ok(())
    }));
    unsafe {
        let _ = CreateCoreWebView2EnvironmentWithOptions(
            PCWSTR::null(),
            &user_data,
            &env_opts,
            &handler,
        );
    }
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
fn place_overlay_native(window: &Window, x: i32, y: i32, w: i32, h: i32, show_now: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SWP_SHOWWINDOW,
    };
    let Some(raw) = get_window_hwnd(window) else {
        return;
    };
    let hwnd = raw as *mut core::ffi::c_void;
    let mut flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    if show_now {
        flags |= SWP_SHOWWINDOW;
    } else {
        flags |= SWP_NOZORDER;
    }
    unsafe {
        let _ = SetWindowPos(hwnd, std::ptr::null_mut(), x, y, w, h, flags);
    }
}

#[cfg(not(target_os = "windows"))]
fn place_overlay_native(_window: &Window, _x: i32, _y: i32, _w: i32, _h: i32, _show_now: bool) {}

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
fn apply_native_win11_frame(window: &Window) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_THICKFRAME,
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

fn copy_dir_simple(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        let target = dst.join(entry.file_name());
        if ft.is_dir() {
            let _ = copy_dir_simple(&entry.path(), &target);
        } else if ft.is_file() {
            let _ = fs::copy(entry.path(), &target);
        }
    }
    Ok(())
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

fn main() {
    if !ensure_webview2_runtime() {
        return;
    }
    let event_loop = EventLoop::<IpcEvent>::with_user_event()
        .build()
        .expect("impossibile avviare il loop eventi");
    let proxy = event_loop.create_proxy();
    let mut app = KaseApp::new(proxy);
    let _ = event_loop.run_app(&mut app);
}
