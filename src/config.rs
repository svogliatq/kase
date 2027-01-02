use std::collections::HashMap;
use std::fs;
use std::path::Path;

use serde_json::{json, Value};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SitePermEntry {
    pub microphone: Option<bool>,
    pub camera: Option<bool>,
}

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub fps: String,                // "off" | "15" | "24" | "30" | "60" | "120" | "max"
    pub discard_mins: u32,          // 0 (Mai) | 5 | 10 (default) | 30
    pub sleep_mins: u32,            // 0 (Mai) | 1 | 5 (default) | 15
    pub sleep_exceptions: Vec<String>,
    pub shield_level: u8,           // 0 = Disattivato | 1 = Standard | 2 = Aggressivo
    pub block_3p_cookies: bool,
    pub hide_cookie_banners: bool,
    pub strip_tracking_params: bool,
    pub anti_fingerprint: bool,
    pub shield_exceptions: Vec<String>,
    pub shield_total_blocked: u64,
    pub oled_black: bool,
    pub download_dir: String,
    pub ask_where_to_save: bool,
    pub auto_update: bool,
    pub secure_dns: bool,
    pub last_update_check_ms: u64,
    pub site_permissions: HashMap<String, SitePermEntry>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            fps: "30".to_string(),
            discard_mins: 10,
            sleep_mins: 5,
            sleep_exceptions: Vec::new(),
            shield_level: 1,
            block_3p_cookies: true,
            hide_cookie_banners: true,
            strip_tracking_params: true,
            anti_fingerprint: true,
            shield_exceptions: Vec::new(),
            shield_total_blocked: 0,
            oled_black: true,
            download_dir: String::new(),
            ask_where_to_save: false,
            auto_update: true,
            secure_dns: false,
            last_update_check_ms: 0,
            site_permissions: HashMap::new(),
        }
    }
}

pub fn normalize_fps(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "off" | "0" => "off".to_string(),
        "15" => "15".to_string(),
        "24" => "24".to_string(),
        "30" => "30".to_string(),
        "60" => "60".to_string(),
        "120" => "120".to_string(),
        "max" => "max".to_string(),
        _ => "30".to_string(),
    }
}

pub fn normalize_discard_mins(mins: u32) -> u32 {
    match mins {
        0 | 5 | 10 | 30 => mins,
        _ => 10,
    }
}

pub fn normalize_sleep_mins(mins: u32) -> u32 {
    match mins {
        0 | 1 | 5 | 15 => mins,
        _ => 5,
    }
}

pub fn normalize_shield_level(level: u8) -> u8 {
    level.min(2)
}

pub fn normalize_domain(raw: &str) -> Option<String> {
    let mut s = raw.trim().to_ascii_lowercase();
    if let Some(rest) = s.strip_prefix("https://") {
        s = rest.to_string();
    } else if let Some(rest) = s.strip_prefix("http://") {
        s = rest.to_string();
    }
    if let Some((host, _)) = s.split_once('/') {
        s = host.to_string();
    }
    if let Some((host, _)) = s.split_once(':') {
        s = host.to_string();
    }
    let trimmed = s.trim_matches('.').strip_prefix("www.").unwrap_or(s.trim_matches('.'));
    if trimmed.is_empty()
        || trimmed.len() > 253
        || (!trimmed.contains('.') && trimmed != "localhost")
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
    {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn normalize_download_dir(raw: &str) -> String {
    let s = raw.trim();
    if s.is_empty()
        || s.len() > 500
        || s.chars().any(|c| c.is_control() || c == '"')
    {
        return String::new();
    }
    s.to_string()
}

pub fn normalize_origin(raw: &str) -> Option<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    let (scheme, rest) = if let Some(r) = trimmed.strip_prefix("https://") {
        ("https://", r)
    } else if let Some(r) = trimmed.strip_prefix("http://") {
        ("http://", r)
    } else {
        return None;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or(rest);
    if authority.is_empty()
        || authority.len() > 255
        || authority.contains('@')
        || authority.bytes().any(|b| b.is_ascii_whitespace() || b.is_ascii_control())
    {
        return None;
    }
    let host_only = if authority.starts_with('[') {
        match authority.find(']') {
            Some(i) => &authority[..=i],
            None => return None,
        }
    } else {
        authority.split(':').next().unwrap_or(authority)
    };
    if host_only.is_empty() {
        return None;
    }
    if scheme == "http://" && !matches!(host_only, "localhost" | "127.0.0.1" | "[::1]") {
        return None;
    }
    Some(format!("{scheme}{authority}"))
}

pub fn parse_perm_state(raw: &str) -> Option<Option<bool>> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "allow" => Some(Some(true)),
        "deny" => Some(Some(false)),
        "ask" | "default" => Some(None),
        _ => None,
    }
}

pub fn perm_state_str(v: Option<bool>) -> &'static str {
    match v {
        Some(true) => "allow",
        Some(false) => "deny",
        None => "ask",
    }
}

pub fn site_permissions_json(map: &HashMap<String, SitePermEntry>) -> Value {
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort();
    let items: Vec<Value> = keys
        .into_iter()
        .filter_map(|origin| {
            let entry = map.get(origin)?;
            if entry.microphone.is_none() && entry.camera.is_none() {
                return None;
            }
            Some(json!({
                "origin": origin,
                "mic": perm_state_str(entry.microphone),
                "camera": perm_state_str(entry.camera)
            }))
        })
        .collect();
    Value::Array(items)
}

fn parse_site_permissions(v: &Value) -> HashMap<String, SitePermEntry> {
    let mut out = HashMap::new();
    let Some(obj) = v.get("sitePermissions").and_then(|x| x.as_object()) else {
        return out;
    };
    for (raw_origin, entry_val) in obj {
        if out.len() >= 256 {
            break;
        }
        let Some(origin) = normalize_origin(raw_origin) else {
            continue;
        };
        let mic = entry_val
            .get("mic")
            .or_else(|| entry_val.get("microphone"))
            .and_then(|x| x.as_str())
            .and_then(parse_perm_state)
            .flatten();
        let cam = entry_val
            .get("camera")
            .and_then(|x| x.as_str())
            .and_then(parse_perm_state)
            .flatten();
        if mic.is_some() || cam.is_some() {
            out.insert(
                origin,
                SitePermEntry {
                    microphone: mic,
                    camera: cam,
                },
            );
        }
    }
    out
}

fn serialize_site_permissions(map: &HashMap<String, SitePermEntry>) -> Value {
    let mut out = serde_json::Map::new();
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort();
    for origin in keys.into_iter().take(256) {
        if let Some(entry) = map.get(origin) {
            if entry.microphone.is_some() || entry.camera.is_some() {
                out.insert(
                    origin.clone(),
                    json!({
                        "mic": perm_state_str(entry.microphone),
                        "camera": perm_state_str(entry.camera)
                    }),
                );
            }
        }
    }
    Value::Object(out)
}

fn parse_domain_list(v: &Value, key: &str) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = v.get(key).and_then(|x| x.as_array()) {
        for item in arr {
            if let Some(s) = item.as_str().and_then(normalize_domain) {
                if !out.contains(&s) && out.len() < 256 {
                    out.push(s);
                }
            }
        }
    }
    out
}

pub fn load_config(data_root: &Path) -> AppConfig {
    let path = data_root.join("config.json");
    let Ok(raw) = fs::read_to_string(&path) else {
        return AppConfig::default();
    };
    let clean = raw.trim_start_matches('\u{feff}');
    let Ok(v) = serde_json::from_str::<Value>(clean) else {
        return AppConfig::default();
    };
    let def = AppConfig::default();
    let fps = v
        .get("fps")
        .and_then(|x| x.as_str())
        .map(normalize_fps)
        .unwrap_or(def.fps);
    let discard_mins = v
        .get("discardMins")
        .and_then(|x| x.as_u64())
        .map(|n| normalize_discard_mins(n as u32))
        .unwrap_or(def.discard_mins);
    let sleep_mins = v
        .get("sleepMins")
        .and_then(|x| x.as_u64())
        .map(|n| normalize_sleep_mins(n as u32))
        .unwrap_or(def.sleep_mins);
    let sleep_exceptions = parse_domain_list(&v, "sleepExceptions");
    let shield_level = v
        .get("shieldLevel")
        .and_then(|x| x.as_u64())
        .map(|n| normalize_shield_level(n as u8))
        .unwrap_or(def.shield_level);
    let block_3p_cookies = v
        .get("block3pCookies")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.block_3p_cookies);
    let hide_cookie_banners = v
        .get("hideCookieBanners")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.hide_cookie_banners);
    let strip_tracking_params = v
        .get("stripTrackingParams")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.strip_tracking_params);
    let anti_fingerprint = v
        .get("antiFingerprint")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.anti_fingerprint);
    let shield_exceptions = parse_domain_list(&v, "shieldExceptions");
    let shield_total_blocked = v
        .get("shieldTotalBlocked")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let oled_black = v
        .get("oledBlack")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.oled_black);
    let download_dir = v
        .get("downloadDir")
        .and_then(|x| x.as_str())
        .map(normalize_download_dir)
        .unwrap_or(def.download_dir);
    let ask_where_to_save = v
        .get("askWhereToSave")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.ask_where_to_save);
    let auto_update = v
        .get("autoUpdate")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.auto_update);
    let secure_dns = v
        .get("secureDns")
        .and_then(|x| x.as_bool())
        .unwrap_or(def.secure_dns);
    let last_update_check_ms = v
        .get("lastUpdateCheckMs")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let site_permissions = parse_site_permissions(&v);

    AppConfig {
        fps,
        discard_mins,
        sleep_mins,
        sleep_exceptions,
        shield_level,
        block_3p_cookies,
        hide_cookie_banners,
        strip_tracking_params,
        anti_fingerprint,
        shield_exceptions,
        shield_total_blocked,
        oled_black,
        download_dir,
        ask_where_to_save,
        auto_update,
        secure_dns,
        last_update_check_ms,
        site_permissions,
    }
}

pub fn save_config(data_root: &Path, cfg: &AppConfig) -> bool {
    let dst = data_root.join("config.json");
    let payload = json!({
        "fps": normalize_fps(&cfg.fps),
        "discardMins": normalize_discard_mins(cfg.discard_mins),
        "sleepMins": normalize_sleep_mins(cfg.sleep_mins),
        "sleepExceptions": cfg.sleep_exceptions,
        "shieldLevel": normalize_shield_level(cfg.shield_level),
        "block3pCookies": cfg.block_3p_cookies,
        "hideCookieBanners": cfg.hide_cookie_banners,
        "stripTrackingParams": cfg.strip_tracking_params,
        "antiFingerprint": cfg.anti_fingerprint,
        "shieldExceptions": cfg.shield_exceptions,
        "shieldTotalBlocked": cfg.shield_total_blocked,
        "oledBlack": cfg.oled_black,
        "downloadDir": normalize_download_dir(&cfg.download_dir),
        "askWhereToSave": cfg.ask_where_to_save,
        "autoUpdate": cfg.auto_update,
        "secureDns": cfg.secure_dns,
        "lastUpdateCheckMs": cfg.last_update_check_ms,
        "sitePermissions": serialize_site_permissions(&cfg.site_permissions),
    });
    let Ok(serialized) = serde_json::to_string_pretty(&payload) else {
        return false;
    };
    crate::win_util::atomic_write_file(&dst, serialized.as_bytes())
}
