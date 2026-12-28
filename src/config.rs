use std::fs;
use std::path::Path;

use serde_json::{json, Value};

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub fps: String,       // "off" | "15" | "24" | "30" | "60" | "120" | "max"
    pub discard_mins: u32, // 0 (Mai) | 5 | 10 (default) | 30
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            fps: "30".to_string(),
            discard_mins: 10,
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

pub fn load_config(data_root: &Path) -> AppConfig {
    let path = data_root.join("config.json");
    let Ok(raw) = fs::read_to_string(&path) else {
        return AppConfig::default();
    };
    let Ok(v) = serde_json::from_str::<Value>(&raw) else {
        return AppConfig::default();
    };
    let fps = v
        .get("fps")
        .and_then(|x| x.as_str())
        .map(normalize_fps)
        .unwrap_or_else(|| "30".to_string());
    let discard_mins = v
        .get("discardMins")
        .and_then(|x| x.as_u64())
        .map(|n| normalize_discard_mins(n as u32))
        .unwrap_or(10);
    AppConfig { fps, discard_mins }
}

pub fn save_config(data_root: &Path, cfg: &AppConfig) -> bool {
    let _ = fs::create_dir_all(data_root);
    let dst = data_root.join("config.json");
    let tmp = data_root.join("config.json.tmp");
    let payload = json!({
        "fps": normalize_fps(&cfg.fps),
        "discardMins": normalize_discard_mins(cfg.discard_mins),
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
