//! KASE Shield — motore nativo anti-ads, anti-tracker, anti-redirect, privacy e anti-fingerprinting.
//!
//! Progettato per zero dipendenze esterne, lookup in memoria a bassa latenza e 0 `.unwrap()`/`.expect()`.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

const SHIELD_LISTS_TTL_SECS: u64 = 86_400; // 24 ore
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const HAGEZI_LISTS: &[(&str, &str, &str)] = &[
    (
        "hagezi_multi.txt",
        "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/multi-onlydomains.txt",
        "https://gitlab.com/hagezi/mirror/-/raw/main/dns-blocklists/wildcard/multi-onlydomains.txt",
    ),
    (
        "hagezi_popupads.txt",
        "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/popupads-onlydomains.txt",
        "https://gitlab.com/hagezi/mirror/-/raw/main/dns-blocklists/wildcard/popupads-onlydomains.txt",
    ),
];

use serde_json::{json, Value};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, ICoreWebView2Environment, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
};
use webview2_com::{
    take_pwstr, AddScriptToExecuteOnDocumentCreatedCompletedHandler,
    WebResourceRequestedEventHandler,
};
use windows::core::{HSTRING, PCWSTR, PWSTR};

use crate::config::{self, AppConfig};

#[derive(Clone, Debug)]
pub struct ShieldSettings {
    pub level: u8, // 0 = Disattivato, 1 = Standard, 2 = Aggressivo
    pub block_3p_cookies: bool,
    pub hide_cookie_banners: bool,
    pub strip_tracking_params: bool,
    pub anti_fingerprint: bool,
    pub excluded_domains: HashSet<String>,
}

impl ShieldSettings {
    pub fn from_config(cfg: &AppConfig) -> Self {
        Self {
            level: cfg.shield_level.min(2),
            block_3p_cookies: cfg.block_3p_cookies,
            hide_cookie_banners: cfg.hide_cookie_banners,
            strip_tracking_params: cfg.strip_tracking_params,
            anti_fingerprint: cfg.anti_fingerprint,
            excluded_domains: cfg.shield_exceptions.iter().cloned().collect(),
        }
    }

    pub fn is_excluded(&self, host: &str) -> bool {
        is_host_excluded_set(&self.excluded_domains, host)
    }

    pub fn to_json(&self, total_blocked: u64) -> Value {
        let mut list: Vec<&String> = self.excluded_domains.iter().collect();
        list.sort();
        json!({
            "level": self.level,
            "block3pCookies": self.block_3p_cookies,
            "hideCookieBanners": self.hide_cookie_banners,
            "stripTrackingParams": self.strip_tracking_params,
            "antiFingerprint": self.anti_fingerprint,
            "exceptions": list,
            "totalBlocked": total_blocked
        })
    }
}

pub struct ShieldEngine {
    settings: RwLock<ShieldSettings>,
    level_fast: AtomicU8,
    tab_hosts: RwLock<HashMap<u64, String>>,
    tab_private: RwLock<HashMap<u64, bool>>,
    private_excluded: RwLock<HashMap<u64, HashSet<String>>>,
    tab_counts: Mutex<HashMap<u64, u64>>,
    last_emit: Mutex<HashMap<u64, Instant>>,
    total_blocked: AtomicU64,
    session_seed: u32,
    private_seed_seq: AtomicU64,
    dynamic_domains: RwLock<HashSet<String>>,
    dynamic_count: AtomicU64,
    dynamic_parse_ms: AtomicU64,
}

fn is_host_excluded_set(set: &HashSet<String>, host: &str) -> bool {
    let norm = normalize_host_fast(host);
    if norm.is_empty() || set.is_empty() {
        return false;
    }
    if set.contains(norm) {
        return true;
    }
    let mut cur = norm;
    while let Some((_, rest)) = cur.split_once('.') {
        if set.contains(rest) {
            return true;
        }
        cur = rest;
    }
    false
}

fn h_cookie() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Cookie"))
}

fn h_referer() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Referer"))
}

fn h_sec_fetch_dest() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Sec-Fetch-Dest"))
}

fn h_sec_fetch_mode() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Sec-Fetch-Mode"))
}

fn is_cache_stale(path: &Path, ttl_secs: u64) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return true;
    };
    if meta.len() < 1024 {
        return true;
    }
    let Ok(modified) = meta.modified() else {
        return true;
    };
    SystemTime::now()
        .duration_since(modified)
        .map(|age| age.as_secs() >= ttl_secs)
        .unwrap_or(true)
}

fn download_blocklist_file(primary_url: &str, mirror_url: &str, dest: &Path) -> bool {
    for url in [primary_url, mirror_url] {
        let tmp = dest.with_extension("tmp");
        let _ = fs::remove_file(&tmp);
        let mut cmd = Command::new("curl.exe");
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let ok = cmd
            .args([
                "--compressed",
                "--fail",
                "--silent",
                "--location",
                "--proto",
                "=https",
                "--max-time",
                "30",
                "-H",
                "User-Agent: KASE-Shield/0.7.1",
                "-o",
            ])
            .arg(&tmp)
            .arg(url)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            let _ = fs::remove_file(&tmp);
            continue;
        }
        let valid = fs::read_to_string(&tmp)
            .map(|txt| {
                let head = txt.chars().take(256).collect::<String>().to_ascii_lowercase();
                !head.contains("<html") && !head.contains("<!doctype") && txt.lines().count() >= 100
            })
            .unwrap_or(false);
        if valid {
            if let Ok(bytes) = fs::read(&tmp) {
                let _ = fs::remove_file(&tmp);
                if crate::win_util::atomic_write_file(dest, &bytes) {
                    return true;
                }
            }
        }
        let _ = fs::remove_file(&tmp);
    }
    false
}

fn is_essential_video_or_google_host(host: &str) -> bool {
    let h = normalize_host_fast(host);
    matches!(
        h,
        "vixcloud.cc"
            | "vixcloud.co"
            | "vixsrc.to"
            | "google.com"
            | "googleapis.com"
            | "gstatic.com"
            | "googleusercontent.com"
            | "googlevideo.com"
            | "youtube.com"
            | "ytimg.com"
    ) || h.ends_with(".vixcloud.cc")
        || h.ends_with(".vixcloud.co")
        || h.ends_with(".vixsrc.to")
        || h.ends_with(".google.com")
        || h.ends_with(".googleapis.com")
        || h.ends_with(".gstatic.com")
        || h.ends_with(".googleusercontent.com")
        || h.ends_with(".googlevideo.com")
        || h.ends_with(".youtube.com")
        || h.ends_with(".ytimg.com")
}

fn is_download_cdn_host(host: &str) -> bool {
    let h = normalize_host_fast(host);
    matches!(
        h,
        "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
            | "codeload.github.com"
    ) || h.ends_with(".r2.cloudflarestorage.com")
}

fn h_block_reason() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Blocked by KASE Shield"))
}

fn h_block_headers() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| {
        HSTRING::from(
            "Content-Type: text/plain\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *",
        )
    })
}

impl ShieldEngine {
    pub fn new(cfg: &AppConfig, data_root: PathBuf) -> Arc<Self> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0x5A17_C0DE);
        let pid = std::process::id();
        let seed = (nanos ^ pid.wrapping_mul(0x9E37_79B9)) | 1;
        let initial_level = cfg.shield_level.min(2);
        let engine = Arc::new(Self {
            settings: RwLock::new(ShieldSettings::from_config(cfg)),
            level_fast: AtomicU8::new(initial_level),
            tab_hosts: RwLock::new(HashMap::new()),
            tab_private: RwLock::new(HashMap::new()),
            private_excluded: RwLock::new(HashMap::new()),
            tab_counts: Mutex::new(HashMap::new()),
            last_emit: Mutex::new(HashMap::new()),
            total_blocked: AtomicU64::new(cfg.shield_total_blocked),
            session_seed: seed,
            private_seed_seq: AtomicU64::new(1),
            dynamic_domains: RwLock::new(HashSet::new()),
            dynamic_count: AtomicU64::new(0),
            dynamic_parse_ms: AtomicU64::new(0),
        });
        let bg_engine = Arc::clone(&engine);
        let lists_dir = data_root.join("shield_lists");
        let _ = std::thread::Builder::new()
            .name("kase-shield-lists".to_string())
            .spawn(move || {
                bg_engine.sync_and_load_blocklists(&lists_dir);
            });
        engine
    }

    fn sync_and_load_blocklists(&self, dir: &Path) {
        let _ = fs::create_dir_all(dir);
        // 1. Carica subito eventuale cache locale già presente (zero attesa di rete)
        let had_cache = self.reload_cached_blocklists(dir);
        // 2. Aggiorna in background le liste mancanti o più vecchie di 24 ore
        let mut updated_any = false;
        for (file_name, primary_url, mirror_url) in HAGEZI_LISTS {
            let target = dir.join(file_name);
            if !is_cache_stale(&target, SHIELD_LISTS_TTL_SECS) {
                continue;
            }
            if download_blocklist_file(primary_url, mirror_url, &target) {
                updated_any = true;
            }
        }
        // 3. Se almeno una lista è stata scaricata/aggiornata (o non era ancora caricata), ricarica in memoria
        if updated_any || !had_cache {
            let _ = self.reload_cached_blocklists(dir);
        }
    }

    fn reload_cached_blocklists(&self, dir: &Path) -> bool {
        let t0 = Instant::now();
        let mut merged = HashSet::with_capacity(262_144);
        let mut any_file = false;
        for (file_name, _, _) in HAGEZI_LISTS {
            let path = dir.join(file_name);
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            any_file = true;
            for raw_line in content.lines() {
                let line = raw_line.trim();
                if line.is_empty() || line.starts_with('#') || line.starts_with('!') {
                    continue;
                }
                let dom = line
                    .strip_prefix("*.")
                    .unwrap_or(line)
                    .trim_end_matches('.')
                    .to_ascii_lowercase();
                if dom.len() >= 4
                    && dom.len() <= 253
                    && dom.contains('.')
                    && !dom.contains(' ')
                    && !dom.contains('/')
                {
                    merged.insert(dom);
                }
            }
        }
        if !any_file || merged.is_empty() {
            return false;
        }
        let count = merged.len() as u64;
        let parse_ms = t0.elapsed().as_millis() as u64;
        if let Ok(mut guard) = self.dynamic_domains.write() {
            *guard = merged;
        }
        self.dynamic_count.store(count, Ordering::Relaxed);
        self.dynamic_parse_ms.store(parse_ms, Ordering::Relaxed);
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let meta = json!({
            "updatedAt": now_secs,
            "domains": count,
            "parseMs": parse_ms
        });
        if let Ok(bytes) = serde_json::to_vec_pretty(&meta) {
            let _ = crate::win_util::atomic_write_file(&dir.join("meta.json"), &bytes);
        }
        true
    }

    pub fn is_dynamic_blocked(&self, host: &str) -> bool {
        let norm = normalize_host_fast(host);
        if norm.is_empty()
            || is_auth_or_captcha_host(norm)
            || is_essential_video_or_google_host(norm)
        {
            return false;
        }
        let Ok(set) = self.dynamic_domains.read() else {
            return false;
        };
        if set.is_empty() {
            return false;
        }
        if set.contains(norm) {
            return true;
        }
        let mut cur = norm;
        while let Some((_, rest)) = cur.split_once('.') {
            if !rest.contains('.') {
                break;
            }
            if set.contains(rest) {
                return true;
            }
            cur = rest;
        }
        false
    }

    pub fn snapshot(&self) -> ShieldSettings {
        self.settings
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|e| e.into_inner().clone())
    }

    pub fn total_blocked(&self) -> u64 {
        self.total_blocked.load(Ordering::Relaxed)
    }

    pub fn tab_blocked(&self, tab_id: u64) -> u64 {
        self.tab_counts
            .lock()
            .ok()
            .and_then(|m| m.get(&tab_id).copied())
            .unwrap_or(0)
    }

    pub fn update_from_config(&self, cfg: &AppConfig) {
        self.level_fast
            .store(cfg.shield_level.min(2), Ordering::Relaxed);
        if let Ok(mut g) = self.settings.write() {
            *g = ShieldSettings::from_config(cfg);
        }
    }

    pub fn register_tab(&self, tab_id: u64, is_private: bool) {
        if let Ok(mut m) = self.tab_private.write() {
            m.insert(tab_id, is_private);
        }
    }

    pub fn is_tab_private(&self, tab_id: u64) -> bool {
        self.tab_private
            .read()
            .ok()
            .and_then(|m| m.get(&tab_id).copied())
            .unwrap_or(false)
    }

    pub fn toggle_private_site_exception(&self, tab_id: u64, raw_host: &str) -> Option<(String, bool)> {
        let domain = config::normalize_domain(raw_host)?;
        let mut map = self.private_excluded.write().ok()?;
        let set = map.entry(tab_id).or_default();
        let is_currently_excluded = is_host_excluded_set(set, &domain);
        let now_excluded = if is_currently_excluded {
            set.retain(|ex| domain != *ex && !domain.ends_with(&format!(".{ex}")));
            false
        } else {
            if set.len() < 128 {
                set.insert(domain.clone());
            }
            true
        };
        Some((domain, now_excluded))
    }

    fn is_private_excluded(&self, tab_id: u64, host: &str) -> bool {
        if !self.is_tab_private(tab_id) {
            return false;
        }
        self.private_excluded
            .read()
            .ok()
            .and_then(|m| m.get(&tab_id).map(|set| is_host_excluded_set(set, host)))
            .unwrap_or(false)
    }

    pub fn check_request_policy(&self, tab_id: u64, page_host: &str) -> Option<(u8, bool)> {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return None;
        }
        if self.is_private_excluded(tab_id, page_host) {
            return None;
        }
        let guard = self.settings.read().ok()?;
        if guard.level == 0 || is_host_excluded_set(&guard.excluded_domains, page_host) {
            return None;
        }
        Some((guard.level, guard.block_3p_cookies))
    }

    fn next_private_seed(&self, tab_id: u64) -> u32 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos() as u64)
            .unwrap_or(0xA5A5_5A5A);
        let seq = self.private_seed_seq.fetch_add(1, Ordering::Relaxed);
        let mix = nanos
            ^ tab_id.wrapping_mul(0x9E37_79B9_7F4A_7C15)
            ^ seq.wrapping_mul(0xBF58_476D_1CE4_E5B9);
        ((mix ^ (mix >> 32)) as u32) | 1
    }

    pub fn set_tab_url(&self, tab_id: u64, url: &str) {
        let host = extract_host(url).unwrap_or_default();
        let changed = if let Ok(mut map) = self.tab_hosts.write() {
            let prev = map.insert(tab_id, host.clone());
            prev.as_deref() != Some(host.as_str())
        } else {
            false
        };
        if changed {
            if let Ok(mut counts) = self.tab_counts.lock() {
                counts.insert(tab_id, 0);
            }
        }
    }

    pub fn tab_host(&self, tab_id: u64) -> String {
        self.tab_hosts
            .read()
            .ok()
            .and_then(|m| m.get(&tab_id).cloned())
            .unwrap_or_default()
    }

    pub fn remove_tab(&self, tab_id: u64) {
        if let Ok(mut m) = self.tab_hosts.write() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.tab_private.write() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.private_excluded.write() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.tab_counts.lock() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.last_emit.lock() {
            m.remove(&tab_id);
        }
    }

    pub fn record_block(&self, tab_id: u64) -> (u64, u64, bool) {
        let total = if self.is_tab_private(tab_id) {
            self.total_blocked.load(Ordering::Relaxed)
        } else {
            self.total_blocked.fetch_add(1, Ordering::Relaxed) + 1
        };
        let tab_count = if let Ok(mut m) = self.tab_counts.lock() {
            let e = m.entry(tab_id).or_insert(0);
            *e += 1;
            *e
        } else {
            1
        };
        let should_emit = if let Ok(mut m) = self.last_emit.lock() {
            let now = Instant::now();
            match m.get(&tab_id) {
                Some(prev) if now.duration_since(*prev) < Duration::from_millis(220) => false,
                _ => {
                    m.insert(tab_id, now);
                    true
                }
            }
        } else {
            true
        };
        (tab_count, total, should_emit)
    }

    pub fn toggle_site_exception(&self, raw_host: &str) -> Option<(String, bool)> {
        let domain = config::normalize_domain(raw_host)?;
        let mut g = self.settings.write().ok()?;
        let is_currently_excluded = is_host_excluded_set(&g.excluded_domains, &domain);
        let now_excluded = if is_currently_excluded {
            g.excluded_domains
                .retain(|ex| domain != *ex && !domain.ends_with(&format!(".{ex}")));
            false
        } else {
            if g.excluded_domains.len() < 256 {
                g.excluded_domains.insert(domain.clone());
            }
            true
        };
        Some((domain, now_excluded))
    }

    pub fn is_active_for_host_tab(&self, tab_id: u64, host: &str) -> (bool, u8) {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return (false, 0);
        }
        if self.is_private_excluded(tab_id, host) {
            return (false, self.level_fast.load(Ordering::Relaxed));
        }
        self.is_active_for_host(host)
    }

    pub fn is_active_for_host(&self, host: &str) -> (bool, u8) {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return (false, 0);
        }
        let Ok(guard) = self.settings.read() else {
            return (false, 0);
        };
        if guard.level == 0 || is_host_excluded_set(&guard.excluded_domains, host) {
            (false, guard.level)
        } else {
            (true, guard.level)
        }
    }

    pub fn should_block_popup(&self, tab_id: u64, target_url: &str, _is_js_popup: bool) -> bool {
        let source_host = self.tab_host(tab_id);
        let (active, _level) = self.is_active_for_host_tab(tab_id, &source_host);
        if !active {
            return false;
        }
        let Some(target_host) = extract_host(target_url) else {
            return false;
        };
        if is_auth_or_captcha_host(&target_host) || is_essential_video_or_google_host(&target_host)
        {
            return false;
        }
        // Policy universale: blocca solo domini in blocklist (HaGeZi + built-in popunder/ad-network)
        // o URL cross-site con path popunder noti; consenti sempre tutti i domini legittimi.
        if self.is_dynamic_blocked(&target_host)
            || host_matches_list(&target_host, POPUNDER_CASINO_HOSTS)
            || host_matches_list(&target_host, AD_TRACKER_HOSTS)
        {
            return true;
        }
        let cross_site = !source_host.is_empty()
            && registrable_domain(&source_host) != registrable_domain(&target_host);
        if cross_site && has_popunder_path(target_url) {
            return true;
        }
        false
    }

    pub fn should_block_redirect(&self, tab_id: u64, target_url: &str) -> bool {
        let source_host = self.tab_host(tab_id);
        let (active, level) = self.is_active_for_host_tab(tab_id, &source_host);
        if !active || source_host.is_empty() {
            return false;
        }
        let Some(target_host) = extract_host(target_url) else {
            return false;
        };
        if is_auth_or_captcha_host(&target_host) || is_essential_video_or_google_host(&target_host)
        {
            return false;
        }
        let cross_site = registrable_domain(&source_host) != registrable_domain(&target_host);
        if !cross_site {
            return false;
        }
        if self.is_dynamic_blocked(&target_host)
            || host_matches_list(&target_host, POPUNDER_CASINO_HOSTS)
        {
            return true;
        }
        if has_popunder_path(target_url) {
            return true;
        }
        if level >= 2 && host_matches_list(&target_host, AD_TRACKER_HOSTS) {
            return true;
        }
        false
    }

    pub fn strip_url_for_tab(&self, tab_id: u64, url: &str) -> Option<String> {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return None;
        }
        let s = self.settings.read().ok()?;
        if s.level == 0 || !s.strip_tracking_params {
            return None;
        }
        if let Some(host) = extract_host(url) {
            if self.is_private_excluded(tab_id, &host) || s.is_excluded(&host) {
                return None;
            }
        }
        strip_tracking_url(url)
    }

    pub fn build_document_start_script(&self, tab_id: u64, is_private: bool) -> String {
        let s = self.snapshot();
        let mut excluded: Vec<String> = s.excluded_domains.iter().cloned().collect();
        if is_private {
            if let Ok(map) = self.private_excluded.read() {
                if let Some(priv_set) = map.get(&tab_id) {
                    for d in priv_set {
                        if !excluded.iter().any(|x| x == d) {
                            excluded.push(d.clone());
                        }
                    }
                }
            }
        }
        let excluded_json = serde_json::to_string(&excluded).unwrap_or_else(|_| "[]".to_string());
        let seed = if is_private {
            self.next_private_seed(tab_id)
        } else {
            self.session_seed
        };
        format!(
            r#"(function(){{
'use strict';
if(window.__kaseShieldInit)return;
window.__kaseShieldInit=true;
const CFG={{level:{level},banners:{banners},antiFp:{anti_fp},seed:{seed},excluded:{excluded}}};
const host=(location.hostname||'').toLowerCase().replace(/^www\./,'');
if(!host||location.protocol==='kase:'||location.protocol==='about:'||CFG.level===0)return;
for(let i=0;i<CFG.excluded.length;i++){{const ex=CFG.excluded[i];if(host===ex||host.endsWith('.'+ex))return;}}
const BLOCK_RE=/(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adnxs\.com|criteo\.(com|net)|outbrain\.com|taboola\.com|popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|exoclick\.com|exosrv\.com|juicyads\.com|trafficjunky\.net|adsterra\.com|highcpmgate\.com|effectivegatecpm\.com|profitableratecpm\.com|clickadu\.com|hilltopads\.net|admaven\.com|monetag\.com|galaksion\.com|onclickalgo\.com|onclickmax\.com|onclasrv\.com|realsrv\.com|tsyndicate\.com|magsrv\.com|mgid\.com|revcontent\.com|scorecardresearch\.com|quantserve\.com|hotjar\.com|clarity\.ms|mixpanel\.com|segment\.(io|com)|amplitude\.com|spbgc\.com|1xbet\.com|melbet\.com|mostbet\.com|22bet\.com|vavada\.com)$/i;
const isGoogleApp=host==='google.com'||host.endsWith('.google.com');
const isBankingOrAuthHost=/(^|\.)(revolut\.com|enablebanking\.com|traderepublic\.com|stripe\.com|paypal\.com)$/i.test(host);
const SAFE_FLOW_RE=/accounts\.|oauth|login|auth|authorize|consent|\/sca\b|sso|signin|spid|cie\.gov|3ds|3dsecure|acs\.|checkout|pay\.|stripe\.|paypal\.|revolut\.com|enablebanking\.com|traderepublic\.com|openbanking|psd2|bank|banca/i;
const PATH_RE=/\/(pagead|adserver|popunder|pop\.js|tag\.min\.js|zone\.min\.js|casinogames|vast\.xml|vpaid|prebid|beacon|telemetry|g\/collect|j\/collect)\b|[?&](mppartner|zoneid|adzone|click_id)=/i;
function isBlockedUrl(u){{
  try{{
    const p=new URL(u,location.href);
    const h=p.hostname.toLowerCase();
    if(BLOCK_RE.test(h))return true;
    if(h!==location.hostname.toLowerCase()&&PATH_RE.test(p.pathname+p.search))return true;
  }}catch(_e){{}}
  return false;
}}
function isCrossHost(u){{
  try{{
    const p=new URL(u,location.href);
    if(p.protocol!=='http:'&&p.protocol!=='https:')return false;
    const h=p.hostname.toLowerCase().replace(/^www\./,'');
    return !!h&&h!==host&&!h.endsWith('.'+host)&&!host.endsWith('.'+h);
  }}catch(_e){{return false;}}
}}
// 1. Guardia generale anti-popunder / click-hijack (window.open + <a target=_blank>.click() sintetico)
// Esclusi ecosistema Google e flussi OAuth/pagamenti per zero falsi positivi.
let lastGesture=0,lastRealAnchor=null,lastRealSameOrigin=false;
const markPointer=e=>{{
  if(e&&e.isTrusted===false)return;
  lastGesture=Date.now();
  const a=e&&e.target&&typeof e.target.closest==='function'?e.target.closest('a[href]'):null;
  lastRealAnchor=a;
  lastRealSameOrigin=!!(a&&a.href&&!isCrossHost(a.href));
}};
const markKey=e=>{{if(!e||e.isTrusted!==false)lastGesture=Date.now();}};
window.addEventListener('pointerdown',markPointer,{{capture:true,passive:true}});
window.addEventListener('click',markPointer,{{capture:true,passive:true}});
window.addEventListener('keydown',markKey,{{capture:true,passive:true}});
if(!isGoogleApp&&!isBankingOrAuthHost){{
  const origOpen=window.open;
  if(typeof origOpen==='function'){{
    window.open=function(u,t,f){{
      const urlStr=typeof u==='string'?u:'';
      if(urlStr&&isBlockedUrl(urlStr))return null;
      if(urlStr&&SAFE_FLOW_RE.test(urlStr))return origOpen.apply(this,arguments);
      const recent=(Date.now()-lastGesture)<3000;
      if(!recent&&urlStr)return null;
      if(urlStr&&isCrossHost(urlStr)&&lastRealSameOrigin){{
        // Se l'utente ha cliccato un link same-origin reale (es. "Altre info"), blocca popunder cross-origin simultanei.
        return null;
      }}
      return origOpen.apply(this,arguments);
    }};
  }}
  const origAnchorClick=HTMLAnchorElement.prototype.click;
  if(typeof origAnchorClick==='function'){{
    HTMLAnchorElement.prototype.click=function(){{
      try{{
        const href=this.getAttribute('href')||'';
        const isBlank=(this.getAttribute('target')||'').toLowerCase()==='_blank';
        if(href&&!this.hasAttribute('download')&&!SAFE_FLOW_RE.test(href)){{
          if(isBlockedUrl(href))return;
          if(isBlank&&isCrossHost(href)&&(!this.isConnected||this!==lastRealAnchor))return;
        }}
      }}catch(_e){{}}
      return origAnchorClick.apply(this,arguments);
    }};
  }}
}}
// 2. Filtro navigator.sendBeacon verso tracker noti
if(navigator&&typeof navigator.sendBeacon==='function'){{
  const origBeacon=navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon=function(url,data){{
    if(typeof url==='string'&&isBlockedUrl(url))return true;
    return origBeacon(url,data);
  }};
}}
// 3. Filtro cosmetico leggero + player video + banner cookie (zero loop continui)
const baseCss=[
  'ins.adsbygoogle,.adsbygoogle,[id^="google_ads_iframe"],[id^="div-gpt-ad"],[data-ad-slot],[data-ad-client],.ad-slot,.ad-banner,.ad-container,.sponsored-ad,.ad-wrapper',
  '.ytp-ad-module,.ytp-ad-overlay-container,.ytp-ad-player-overlay,.ytp-ad-image-overlay,.ytp-ad-text-overlay,#player-ads,ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytd-display-ad-renderer,ytd-banner-promo-renderer,ytd-in-feed-ad-layout-renderer,ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]'
].join(',')+'{{display:none!important;}}';
// Non nascondere via CSS i dialoghi consenso su *.google.com (es. Gemini): nascondere il contenuto
// dentro mat-dialog-container lascia attivo .cdk-overlay-backdrop bloccando tutti i clic sulla pagina.
const cookieCss=(CFG.banners&&!isGoogleApp)?[
  '#onetrust-banner-sdk,#onetrust-consent-sdk,#CybotCookiebotDialog,#CybotCookiebotDialogBodyUnderlay,.cc-window,.qc-cmp2-container,#didomi-host,.fc-consent-root,[id^="sp_message_container"],[class*="cookie-banner"],[id*="cookie-banner"],[class*="cookie-consent"],[id*="cookie-consent"]'
].join(',')+'{{display:none!important;pointer-events:none!important;}}':'';
function injectCss(){{
  if(document.getElementById('__kase_shield_css'))return;
  const parent=document.head||document.documentElement;
  if(!parent)return;
  const st=document.createElement('style');
  st.id='__kase_shield_css';
  st.textContent=baseCss+cookieCss;
  parent.appendChild(st);
}}
injectCss();
// Neutralizza link/overlay trasparenti trappola sopra i player video (esecuzione mirata, zero polling)
function cleanPlayerTraps(){{
  try{{
    if(CFG.banners){{
      if(document.documentElement&&getComputedStyle(document.documentElement).overflow==='hidden'){{
        if(document.querySelector('#onetrust-banner-sdk,#CybotCookiebotDialog,.qc-cmp2-container,#didomi-host,.fc-consent-root')){{
          document.documentElement.style.setProperty('overflow','auto','important');
          if(document.body)document.body.style.setProperty('overflow','auto','important');
        }}
      }}
    }}
    if(isGoogleApp)return;
    const hasVideo=document.querySelectorAll('video').length>0;
    const vw=window.innerWidth||1,vh=window.innerHeight||1;
    const anchors=document.querySelectorAll('a[target="_blank"],div[style*="z-index"]');
    for(let i=0;i<anchors.length&&i<120;i++){{
      const el=anchors[i];
      if(el.querySelector('video,form,input,button,dialog,[role="dialog"]'))continue;
      const cs=getComputedStyle(el);
      const z=parseInt(cs.zIndex,10)||0;
      const minZ=hasVideo?50:999999;
      if(z<minZ)continue;
      const r=el.getBoundingClientRect();
      const covers=(r.width*r.height)/(vw*vh);
      const minCov=hasVideo?0.45:0.70;
      const invisible=parseFloat(cs.opacity)<0.05||(cs.backgroundColor==='rgba(0, 0, 0, 0)'&&(el.textContent||'').trim()==='');
      if(covers>minCov&&invisible&&(cs.position==='fixed'||cs.position==='absolute')){{
        el.style.setProperty('pointer-events','none','important');
        el.style.setProperty('display','none','important');
      }}
    }}
  }}catch(_e){{}}
}}
if(document.readyState==='loading'){{
  document.addEventListener('DOMContentLoaded',()=>{{injectCss();setTimeout(cleanPlayerTraps,350);}},{{once:true}});
}}else{{
  setTimeout(cleanPlayerTraps,250);
}}
// 3b. Mitigazione leggera pre-roll YouTube (solo MutationObserver, zero setInterval)
if(host==='youtube.com'||host.endsWith('.youtube.com')){{
  let ytPlayer=null,ytObs=null,ytWaitObs=null,ytAdActive=false,ytSavedMuted=null;
  const checkYtAd=()=>{{
    try{{
      const p=ytPlayer||document.getElementById('movie_player');
      if(!p)return;
      const isAd=p.classList.contains('ad-showing')||p.classList.contains('ad-interrupting');
      const v=p.querySelector('video');
      if(isAd){{
        if(!ytAdActive){{
          ytAdActive=true;
          if(v)ytSavedMuted=!!v.muted;
        }}
        if(v){{
          if(!v.muted)v.muted=true;
          const d=v.duration;
          if(Number.isFinite(d)&&d>0&&v.currentTime<d-0.1){{
            try{{v.currentTime=d;}}catch(_e){{}}
          }}
        }}
        const skip=p.querySelector('.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern');
        if(skip&&typeof skip.click==='function')skip.click();
      }}else if(ytAdActive){{
        ytAdActive=false;
        if(v&&ytSavedMuted!==null)v.muted=ytSavedMuted;
        ytSavedMuted=null;
      }}
    }}catch(_e){{}}
  }};
  const attachYtPlayer=()=>{{
    const p=document.getElementById('movie_player');
    if(!p)return false;
    if(p===ytPlayer)return true;
    if(ytObs)ytObs.disconnect();
    ytPlayer=p;
    ytObs=new MutationObserver(checkYtAd);
    ytObs.observe(p,{{attributes:true,attributeFilter:['class'],childList:true,subtree:true}});
    checkYtAd();
    return true;
  }};
  const watchYtMount=()=>{{
    if(attachYtPlayer())return;
    if(ytWaitObs)return;
    const root=document.documentElement||document;
    ytWaitObs=new MutationObserver(()=>{{
      if(attachYtPlayer()&&ytWaitObs){{
        ytWaitObs.disconnect();
        ytWaitObs=null;
      }}
    }});
    ytWaitObs.observe(root,{{childList:true,subtree:true}});
  }};
  if(document.readyState==='loading'){{
    document.addEventListener('DOMContentLoaded',watchYtMount,{{once:true}});
  }}else{{
    watchYtMount();
  }}
  window.addEventListener('yt-navigate-finish',()=>{{
    if(!attachYtPlayer())watchYtMount();
  }});
}}
// 4. Anti-fingerprinting conservativo e non distruttivo (esclusi domini Google/auth per attestazione WAA/BotGuard)
if(CFG.antiFp&&!isGoogleApp){{
  let h=CFG.seed|0;
  for(let i=0;i<host.length;i++){{h=Math.imul(h^host.charCodeAt(i),0x01000193);}}
  const noiseBit=(h&1)?1:-1;
  const noiseIdx=(Math.abs(h)%29)+1;
  try{{
    const origGetImageData=CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData=function(sx,sy,sw,sh){{
      const img=origGetImageData.apply(this,arguments);
      if(img&&img.data&&sw>=16&&sh>=16&&sw<=1024&&sh<=1024&&img.data.length>noiseIdx*4+2){{
        const p=noiseIdx*4;
        img.data[p]=Math.max(0,Math.min(255,img.data[p]+noiseBit));
      }}
      return img;
    }};
  }}catch(_e){{}}
  try{{
    const touched=new WeakSet();
    const origChan=AudioBuffer.prototype.getChannelData;
    AudioBuffer.prototype.getChannelData=function(c){{
      const arr=origChan.apply(this,arguments);
      if(arr&&arr.length>8&&!touched.has(arr)){{
        touched.add(arr);
        arr[0]+=noiseBit*1e-7;
      }}
      return arr;
    }};
  }}catch(_e){{}}
}}
}})();"#,
            level = s.level,
            banners = if s.hide_cookie_banners { "true" } else { "false" },
            anti_fp = if s.anti_fingerprint { "true" } else { "false" },
            seed = seed,
            excluded = excluded_json
        )
    }
}

/// Collega filtro rete (`WebResourceRequested`) e script `document_start` su una scheda WebView2.
pub fn attach_tab_shield<F>(
    tab_id: u64,
    is_private: bool,
    webview: &ICoreWebView2,
    env: Option<ICoreWebView2Environment>,
    engine: Arc<ShieldEngine>,
    script_id_slot: Arc<Mutex<Option<String>>>,
    on_block: F,
) where
    F: Fn(u64, u64, u64) + Send + Sync + 'static,
{
    engine.register_tab(tab_id, is_private);
    update_tab_document_script(tab_id, is_private, webview, &script_id_slot, &engine);

    let filter_http = HSTRING::from("http://*");
    let filter_https = HSTRING::from("https://*");
    unsafe {
        let _ = webview.AddWebResourceRequestedFilter(
            PCWSTR(filter_http.as_ptr()),
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        );
        let _ = webview.AddWebResourceRequestedFilter(
            PCWSTR(filter_https.as_ptr()),
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        );
    }

    let on_block_arc = Arc::new(on_block);
    let handler = WebResourceRequestedEventHandler::create(Box::new(move |sender, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let mut page_host = engine.tab_host(tab_id);
        let Some((level, block_3p_cookies)) = engine.check_request_policy(tab_id, &page_host)
        else {
            return Ok(());
        };
        unsafe {
            let Ok(req) = args.Request() else {
                return Ok(());
            };
            let mut uri_ptr = PWSTR::null();
            if req.Uri(&mut uri_ptr).is_err() || uri_ptr.is_null() {
                return Ok(());
            }
            let req_url = take_pwstr(uri_ptr);
            let Some(req_host) = extract_host(&req_url) else {
                return Ok(());
            };

            let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
            let _ = args.ResourceContext(&mut ctx);
            let is_doc_ctx = ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT;
            let req_headers = req.Headers().ok();
            let mut is_nav_mode = false;
            let mut is_doc_dest = false;
            if let Some(ref headers) = req_headers {
                let mut mode_ptr = PWSTR::null();
                if headers
                    .GetHeader(PCWSTR(h_sec_fetch_mode().as_ptr()), &mut mode_ptr)
                    .is_ok()
                    && !mode_ptr.is_null()
                {
                    let mode = take_pwstr(mode_ptr);
                    is_nav_mode = mode.eq_ignore_ascii_case("navigate");
                }
                let mut dest_ptr = PWSTR::null();
                if headers
                    .GetHeader(PCWSTR(h_sec_fetch_dest().as_ptr()), &mut dest_ptr)
                    .is_ok()
                    && !dest_ptr.is_null()
                {
                    let dest = take_pwstr(dest_ptr);
                    is_doc_dest = dest.eq_ignore_ascii_case("document");
                }
            }
            let is_download_bypass = is_nav_mode || is_doc_dest || is_download_cdn_host(&req_host);
            let is_top_level_doc = if is_download_bypass {
                true
            } else if is_doc_ctx {
                page_host.is_empty() || req_host == page_host
            } else {
                false
            };
            // Fix race condition: aggiorna sincronicamente page_host su navigazioni top-level
            // o interroga w.Source() se stantio, evitando strip errato di cookie first-party.
            if is_top_level_doc && is_doc_ctx && !is_download_cdn_host(&req_host) {
                engine.set_tab_url(tab_id, &req_url);
                page_host = req_host.clone();
            } else if page_host.is_empty() {
                if let Some(wv) = sender.as_ref() {
                    let mut src_ptr = PWSTR::null();
                    if wv.Source(&mut src_ptr).is_ok() && !src_ptr.is_null() {
                        let live_src = take_pwstr(src_ptr);
                        if let Some(live_host) = extract_host(&live_src) {
                            page_host = live_host;
                        }
                    }
                }
            }
            let page_reg = registrable_domain(&page_host);
            let req_reg = registrable_domain(&req_host);
            let third_party = !page_host.is_empty()
                && page_reg != req_reg
                && !is_same_first_party_ecosystem(page_reg, req_reg);

            // 1. Blocco richieste di rete (HaGeZi + ads, tracker, iframe pubblicitari, popunder, telemetria) prima del download
            let is_media_stream = {
                let low = req_url.to_ascii_lowercase();
                let path_only = low.split(['?', '#']).next().unwrap_or(&low);
                path_only.ends_with(".m3u8") || path_only.ends_with(".ts") || path_only.ends_with(".mp4")
            };
            if !is_top_level_doc
                && !is_download_bypass
                && !is_media_stream
                && !is_auth_or_captcha_host(&req_host)
                && !is_essential_video_or_google_host(&req_host)
            {
                let mut block = engine.is_dynamic_blocked(&req_host)
                    || host_matches_list(&req_host, AD_TRACKER_HOSTS)
                    || host_matches_list(&req_host, POPUNDER_CASINO_HOSTS);
                if !block && level >= 2 && third_party {
                    block = host_matches_list(&req_host, AGGRESSIVE_HOSTS);
                }
                if !block && third_party && has_blocked_subresource_path(&req_url, level >= 2) {
                    block = true;
                }
                if block {
                    if let Some(ref e) = env {
                        if let Ok(resp) = e.CreateWebResourceResponse(
                            None,
                            204,
                            PCWSTR(h_block_reason().as_ptr()),
                            PCWSTR(h_block_headers().as_ptr()),
                        ) {
                            let _ = args.SetResponse(&resp);
                            let (tab_c, tot_c, emit) = engine.record_block(tab_id);
                            if emit {
                                on_block_arc(tab_id, tab_c, tot_c);
                            }
                            return Ok(());
                        }
                    }
                }
            }

            // 2. Cookie di terze parti e Referrer pulito (strict-origin-when-cross-origin)
            if let Some(headers) = req_headers {
                if block_3p_cookies
                    && !is_top_level_doc
                    && !is_download_bypass
                    && third_party
                    && !is_auth_or_captcha_host(&req_host)
                {
                    let _ = headers.RemoveHeader(PCWSTR(h_cookie().as_ptr()));
                }

                if third_party && !is_auth_or_captcha_host(&req_host) {
                    let h_ref = h_referer();
                    let mut ref_ptr = PWSTR::null();
                    if headers
                        .GetHeader(PCWSTR(h_ref.as_ptr()), &mut ref_ptr)
                        .is_ok()
                        && !ref_ptr.is_null()
                    {
                        let ref_val = take_pwstr(ref_ptr);
                        if let Some(clean_ref) = sanitize_referrer(&ref_val, &req_url) {
                            if clean_ref.is_empty() {
                                let _ = headers.RemoveHeader(PCWSTR(h_ref.as_ptr()));
                            } else if clean_ref != ref_val {
                                let val_h = HSTRING::from(clean_ref);
                                let _ = headers
                                    .SetHeader(PCWSTR(h_ref.as_ptr()), PCWSTR(val_h.as_ptr()));
                            }
                        }
                    }
                }
            }
        }
        Ok(())
    }));

    let mut token = 0i64;
    unsafe {
        let _ = webview.add_WebResourceRequested(&handler, &mut token);
    }
}

/// Rimuove il precedente script `document_start` (se presente) e registra quello aggiornato.
pub fn update_tab_document_script(
    tab_id: u64,
    is_private: bool,
    webview: &ICoreWebView2,
    script_id_slot: &Arc<Mutex<Option<String>>>,
    engine: &ShieldEngine,
) {
    if let Ok(mut guard) = script_id_slot.lock() {
        if let Some(old_id) = guard.take() {
            let old_h = HSTRING::from(old_id);
            unsafe {
                let _ = webview.RemoveScriptToExecuteOnDocumentCreated(PCWSTR(old_h.as_ptr()));
            }
        }
    }
    let script = engine.build_document_start_script(tab_id, is_private);
    let script_h = HSTRING::from(script);
    let slot = script_id_slot.clone();
    let script_cb = AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(
        move |err, id| {
            if err.is_ok() && !id.is_empty() {
                if let Ok(mut guard) = slot.lock() {
                    *guard = Some(id);
                }
            }
            Ok(())
        },
    ));
    unsafe {
        let _ = webview.AddScriptToExecuteOnDocumentCreated(PCWSTR(script_h.as_ptr()), &script_cb);
    }
}

/// Rimuove i parametri di tracciamento noti da un URL HTTP/HTTPS senza alterare i parametri legittimi.
pub fn strip_tracking_url(url: &str) -> Option<String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return None;
    }
    let q_idx = url.find('?')?;
    let base = &url[..q_idx];
    let after_q = &url[q_idx + 1..];
    let (query, frag) = match after_q.find('#') {
        Some(f) => (&after_q[..f], &after_q[f..]),
        None => (after_q, ""),
    };
    if query.is_empty() {
        return None;
    }
    // Non toccare endpoint OAuth/SSO/login
    let lower_base = base.to_ascii_lowercase();
    if lower_base.contains("/oauth")
        || lower_base.contains("/authorize")
        || lower_base.contains("/signin")
        || lower_base.contains("/login")
        || lower_base.contains("accounts.google.com")
        || lower_base.contains("login.microsoftonline.com")
    {
        return None;
    }

    let host = extract_host(url).unwrap_or_default();
    let mut kept: Vec<&str> = Vec::new();
    let mut removed = false;
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let key = pair.split('=').next().unwrap_or("").to_ascii_lowercase();
        if is_tracking_param(&key, &host) {
            removed = true;
        } else {
            kept.push(pair);
        }
    }
    if !removed {
        return None;
    }
    let mut out = String::with_capacity(url.len());
    out.push_str(base);
    if !kept.is_empty() {
        out.push('?');
        out.push_str(&kept.join("&"));
    }
    out.push_str(frag);
    Some(out)
}

fn is_tracking_param(key: &str, host: &str) -> bool {
    if key.starts_with("utm_") {
        return true;
    }
    if key == "si" {
        return host == "youtube.com"
            || host.ends_with(".youtube.com")
            || host == "youtu.be"
            || host == "open.spotify.com";
    }
    matches!(
        key,
        "fbclid"
            | "gclid"
            | "dclid"
            | "gbraid"
            | "wbraid"
            | "msclkid"
            | "yclid"
            | "mc_cid"
            | "mc_eid"
            | "igshid"
            | "twclid"
            | "ttclid"
            | "li_fat_id"
            | "epik"
            | "mkt_tok"
            | "vero_id"
            | "_hsenc"
            | "_hsmi"
            | "oly_enc_id"
            | "oly_anon_id"
            | "ref_src"
            | "ref_url"
            | "spm"
    )
}

fn sanitize_referrer(referer: &str, target_url: &str) -> Option<String> {
    let ref_is_https = referer.starts_with("https://");
    let target_is_http = target_url.starts_with("http://");
    if ref_is_https && target_is_http {
        return Some(String::new());
    }
    let ref_origin = extract_origin_str(referer)?;
    let target_origin = extract_origin_str(target_url)?;
    if ref_origin.eq_ignore_ascii_case(&target_origin) {
        None
    } else {
        Some(format!("{ref_origin}/"))
    }
}

fn extract_origin_str(url: &str) -> Option<&str> {
    let scheme_end = url.find("://")?;
    let rest = &url[scheme_end + 3..];
    let host_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    if host_end == 0 {
        return None;
    }
    Some(&url[..scheme_end + 3 + host_end])
}

pub fn extract_host(url: &str) -> Option<String> {
    let scheme_end = url.find("://")?;
    let rest = &url[scheme_end + 3..];
    let authority = rest.split(['/', '?', '#']).next()?;
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        match host_port.find(']') {
            Some(i) => &host_port[..=i],
            None => host_port,
        }
    } else {
        host_port.split(':').next().unwrap_or(host_port)
    };
    let clean = host.trim_matches('.').to_ascii_lowercase();
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn normalize_host_fast(host: &str) -> &str {
    let h = host.trim().trim_matches('.');
    h.strip_prefix("www.").unwrap_or(h)
}

pub fn registrable_domain(host: &str) -> &str {
    let h = normalize_host_fast(host);
    if h == "localhost"
        || h.trim_matches(|c| c == '[' || c == ']')
            .parse::<std::net::IpAddr>()
            .is_ok()
    {
        return h;
    }
    let mut dots = h.rmatch_indices('.');
    let Some((last_dot, _)) = dots.next() else {
        return h;
    };
    let tld = &h[last_dot + 1..];
    if let Some((prev_dot, _)) = dots.next() {
        let sld = &h[prev_dot + 1..last_dot];
        // Gestione semplice di eTLD composti comuni (.co.uk, .com.au, .co.jp, .com.br, ecc.)
        if tld.len() == 2
            && matches!(
                sld,
                "co" | "com" | "org" | "net" | "gov" | "ac" | "edu" | "ne" | "or" | "go"
            )
        {
            if let Some((third_dot, _)) = dots.next() {
                return &h[third_dot + 1..];
            }
            return h;
        }
        return &h[prev_dot + 1..];
    }
    h
}

fn ecosystem_group(reg: &str) -> Option<u8> {
    match reg {
        "google.com"
        | "google.it"
        | "google.co.uk"
        | "google.de"
        | "google.fr"
        | "google.es"
        | "googleapis.com"
        | "googleusercontent.com"
        | "gstatic.com"
        | "youtube.com"
        | "ytimg.com"
        | "ggpht.com"
        | "googlevideo.com" => Some(1),
        "amazon.it"
        | "amazon.com"
        | "amazon.co.uk"
        | "amazon.de"
        | "amazon.fr"
        | "amazon.es"
        | "media-amazon.com"
        | "ssl-images-amazon.com"
        | "a2z.com" => Some(2),
        "github.com" | "githubusercontent.com" | "githubassets.com" => Some(3),
        "microsoft.com"
        | "live.com"
        | "office.com"
        | "microsoftonline.com"
        | "msftauth.net" => Some(4),
        "facebook.com" | "fbcdn.net" | "instagram.com" | "cdninstagram.com" => Some(5),
        "reddit.com" | "redd.it" | "redditstatic.com" | "redditmedia.com" => Some(6),
        "discord.com" | "discordapp.com" | "discordapp.net" => Some(7),
        "x.com" | "twitter.com" | "twimg.com" => Some(8),
        "apple.com" | "mzstatic.com" => Some(9),
        "wikipedia.org" | "wikimedia.org" => Some(10),
        _ => None,
    }
}

fn is_same_first_party_ecosystem(page_reg: &str, req_reg: &str) -> bool {
    match (ecosystem_group(page_reg), ecosystem_group(req_reg)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

fn host_matches_list(host: &str, sorted_list: &[&str]) -> bool {
    let mut cur = host.trim_matches('.');
    loop {
        if sorted_list.binary_search(&cur).is_ok() {
            return true;
        }
        match cur.split_once('.') {
            Some((_, rest)) => cur = rest,
            None => return false,
        }
    }
}

fn is_auth_or_captcha_host(host: &str) -> bool {
    host_matches_list(host, AUTH_CAPTCHA_SAFE_HOSTS)
}

fn has_popunder_path(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("/popunder")
        || lower.contains("/clickunder")
        || lower.contains("pop_under")
        || lower.contains("/afu.php")
        || lower.contains("/redirect/ad")
        || lower.contains("/casinogames")
        || lower.contains("/casino/")
        || lower.contains("mppartner=")
        || lower.contains("zoneid=")
        || lower.contains("adzone=")
}

fn has_blocked_subresource_path(url: &str, aggressive: bool) -> bool {
    let lower = url.to_ascii_lowercase();
    if lower.contains("/pagead/")
        || lower.contains("/adserver/")
        || lower.contains("/popunder")
        || lower.contains("/pop.js")
        || lower.contains("/tag.min.js")
        || lower.contains("/zone.min.js")
        || lower.contains("/popunder.js")
        || lower.contains("/vast.xml")
        || lower.contains("/vpaid")
        || lower.contains("/g/collect")
        || lower.contains("/j/collect")
    {
        return true;
    }
    if aggressive
        && (lower.contains("/telemetry")
            || lower.contains("/prebid")
            || lower.contains("/beacon?")
            || lower.contains("/pixel?"))
    {
        return true;
    }
    false
}

/// Host di autenticazione, SSO e CAPTCHA mai bloccati né privati dei cookie.
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const AUTH_CAPTCHA_SAFE_HOSTS: &[&str] = &[
    "accounts.google.com",
    "accounts.youtube.com",
    "auth0.com",
    "challenges.cloudflare.com",
    "clients6.google.com",
    "discord.com",
    "enablebanking.com",
    "gemini.google.com",
    "github.com",
    "googleapis.com",
    "googleusercontent.com",
    "gstatic.com",
    "hcaptcha.com",
    "id.twitch.tv",
    "identitytoolkit.googleapis.com",
    "login.live.com",
    "login.microsoftonline.com",
    "media-amazon.com",
    "ogs.google.com",
    "okta.com",
    "passport.twitch.tv",
    "paypal.com",
    "play.google.com",
    "recaptcha.net",
    "revolut.com",
    "signin.aws.amazon.com",
    "ssl-images-amazon.com",
    "stripe.com",
    "traderepublic.com",
];

/// Domini di ads, tracker e telemetria noti (livello Standard e Aggressivo).
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const AD_TRACKER_HOSTS: &[&str] = &[
    "33across.com",
    "a-ads.com",
    "adform.net",
    "adjust.com",
    "adnxs.com",
    "adroll.com",
    "ads.pinterest.com",
    "ads.reddit.com",
    "ads.tiktok.com",
    "ads.twitter.com",
    "adsafeprotected.com",
    "adservice.google.com",
    "adsrvr.org",
    "advertising.com",
    "alb.reddit.com",
    "amazon-adsystem.com",
    "amplitude.com",
    "analytics.google.com",
    "analytics.tiktok.com",
    "analytics.twitter.com",
    "appsflyer.com",
    "bat.bing.com",
    "bidswitch.net",
    "bitmedia.io",
    "bluekai.com",
    "branch.io",
    "bugsnag.com",
    "casalemedia.com",
    "chartbeat.com",
    "chartbeat.net",
    "clarity.ms",
    "coinzilla.com",
    "crazyegg.com",
    "criteo.com",
    "criteo.net",
    "ct.pinterest.com",
    "demdex.net",
    "doubleclick.net",
    "doubleverify.com",
    "events.redditmedia.com",
    "flashtalking.com",
    "fullstory.com",
    "google-analytics.com",
    "googleadservices.com",
    "googlesyndication.com",
    "heap.io",
    "heapanalytics.com",
    "hotjar.com",
    "indexww.com",
    "innovid.com",
    "kissmetrics.com",
    "kochava.com",
    "krxd.net",
    "lijit.com",
    "media.net",
    "mgid.com",
    "mixpanel.com",
    "moatads.com",
    "mouseflow.com",
    "newrelic.com",
    "nr-data.net",
    "omtrdc.net",
    "openx.net",
    "outbrain.com",
    "pagead2.googlesyndication.com",
    "parsely.com",
    "pubmatic.com",
    "px.ads.linkedin.com",
    "quantserve.com",
    "revcontent.com",
    "rlcdn.com",
    "rubiconproject.com",
    "sc-static.net",
    "scorecardresearch.com",
    "segment.com",
    "segment.io",
    "serving-sys.com",
    "sharethrough.com",
    "singular.net",
    "smartadserver.com",
    "sovrn.com",
    "spotxchange.com",
    "springserve.com",
    "stats.g.doubleclick.net",
    "taboola.com",
    "teads.tv",
    "tr.snapchat.com",
    "tremorhub.com",
    "triplelift.com",
    "turn.com",
    "yieldmo.com",
    "zedo.com",
];

/// Domini aggiuntivi bloccati in livello Aggressivo (solo su subrisorse di terze parti).
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const AGGRESSIVE_HOSTS: &[&str] = &[
    "connect.facebook.net",
    "googletagmanager.com",
    "googletagservices.com",
    "sentry.io",
];

/// Domini di popunder, redirect streaming e circuiti casino/betting invasivi.
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const POPUNDER_CASINO_HOSTS: &[&str] = &[
    "1xbet.com",
    "22bet.com",
    "acint.net",
    "acscdn.com",
    "ad-maven.com",
    "admaven.com",
    "adskeeper.co.uk",
    "adsterra.com",
    "adxpansion.com",
    "alwingulla.com",
    "alwingullo.com",
    "bidgear.com",
    "clickadu.com",
    "clickaine.com",
    "dolohen.com",
    "effectivegatecpm.com",
    "ero-advertising.com",
    "evadav.com",
    "exoclick.com",
    "exosrv.com",
    "galaksion.com",
    "glizauvo.net",
    "highcpmgate.com",
    "hilltopads.net",
    "in-page-push.com",
    "itzelf.com",
    "juicyads.com",
    "landing-sisalpartner.sisal.it",
    "magsrv.com",
    "melbet.com",
    "monetag.com",
    "mostbet.com",
    "notifpush.com",
    "onclasrv.com",
    "onclickalgo.com",
    "onclickmax.com",
    "ouphouch.com",
    "pin-up.casino",
    "plugrush.com",
    "popads.net",
    "popcash.net",
    "profitableratecpm.com",
    "propellerads.com",
    "propellerclick.com",
    "pushame.com",
    "pushub.net",
    "pushwhy.com",
    "realsrv.com",
    "richpush.co",
    "rollerads.com",
    "spbgc.com",
    "thaudray.com",
    "trafficfactory.biz",
    "trafficjunky.net",
    "trafficstars.com",
    "tsyndicate.com",
    "vavada.com",
    "zeropark.com",
];
