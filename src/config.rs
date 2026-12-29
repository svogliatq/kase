use std::fs;
use std::path::Path;

use serde_json::{json, Value};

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
            oled_black: false,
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
    }
}

pub fn save_config(data_root: &Path, cfg: &AppConfig) -> bool {
    let _ = fs::create_dir_all(data_root);
    let dst = data_root.join("config.json");
    let tmp = data_root.join("config.json.tmp");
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
    });
    let Ok(serialized) = serde_json::to_string_pretty(&payload) else {
        return false;
    };
    if fs::write(&tmp, serialized).is_err() {
        let _ = fs::remove_file(&tmp);
        return false;
    }
    if fs::rename(&tmp, &dst).is_err() {
        let _ = fs::remove_file(&tmp);
        return false;
    }
    true
}
