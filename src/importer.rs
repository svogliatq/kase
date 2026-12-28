//! Importatore multi-browser sicuro (sola lettura su Preferiti, Cronologia e Schede).
//! - Supporta profili multipli (Default, Profile 1, ...) su Brave, Chrome, Edge, Vivaldi + Opera/GX/Firefox
//! - Parser binario SNSS reale per le schede aperte (con fallback automatico se il file più recente è bloccato)
//! - NON accede mai a cookie, password o chiavi cifrate (App-Bound Encryption / DPAPI altrui).

use std::collections::{HashMap, HashSet};
use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::{json, Value};

static TEMP_DB_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Debug)]
pub struct DetectedExtension {
    pub id: String,
    pub name: String,
    pub version: String,
    pub manifest_version: u8,
    pub popup: String,
    pub options: String,
    pub is_vpn: bool,
    pub path: PathBuf,
}

#[derive(Clone, Debug)]
pub struct DetectedBrowser {
    pub id: String,
    pub name: String,
    pub kind: &'static str, // "chromium" | "firefox"
    pub profile: String,
    pub dir: PathBuf,
    pub has_bookmarks: bool,
    pub has_history: bool,
    pub has_tabs: bool,
    pub extensions: Vec<DetectedExtension>,
}

#[derive(Clone, Debug)]
pub struct ImportedEntry {
    pub title: String,
    pub url: String,
    pub at: i64,
}

#[derive(Default, Debug)]
pub struct ImportResult {
    pub browser_name: String,
    pub bookmarks: Vec<ImportedEntry>,
    pub history: Vec<ImportedEntry>,
    pub tabs: Vec<ImportedEntry>,
    pub note: Option<String>,
}

fn env_dir(key: &str) -> Option<PathBuf> {
    std::env::var_os(key).map(PathBuf::from)
}

fn slugify(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_us = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_us = false;
        } else if !prev_us && !out.is_empty() {
            out.push('_');
            prev_us = true;
        }
    }
    while out.ends_with('_') {
        out.pop();
    }
    if out.is_empty() {
        "browser".to_string()
    } else {
        out
    }
}

fn unique_id(base: &str, used_ids: &mut HashSet<String>) -> String {
    if used_ids.insert(base.to_string()) {
        return base.to_string();
    }
    let mut n: u32 = 2;
    loop {
        let candidate = format!("{base}_{n}");
        if used_ids.insert(candidate.clone()) {
            return candidate;
        }
        n = n.saturating_add(1);
    }
}

fn canon_key(dir: &Path) -> PathBuf {
    fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf())
}

fn profile_sort_key(name: &str) -> (u8, u64, String) {
    if name == "Default" {
        return (0, 0, name.to_string());
    }
    if let Some(rest) = name.strip_prefix("Profile ") {
        if let Ok(n) = rest.trim().parse::<u64>() {
            return (1, n, name.to_string());
        }
    }
    (2, u64::MAX, name.to_ascii_lowercase())
}

fn push_chromium_profile(
    dir: PathBuf,
    prof_name: String,
    base_id: &str,
    base_name: &str,
    single_profile: bool,
    require_bm_or_hist: bool,
    seen_dirs: &mut HashSet<PathBuf>,
    used_ids: &mut HashSet<String>,
    out: &mut Vec<DetectedBrowser>,
) {
    if !dir.is_dir() {
        return;
    }
    let has_bookmarks = dir.join("Bookmarks").is_file();
    let has_history = dir.join("History").is_file();
    if require_bm_or_hist && !(has_bookmarks || has_history) {
        return;
    }
    let has_tabs = !list_session_files(&dir).is_empty();
    let extensions = list_browser_extensions(&dir);
    if !(has_bookmarks || has_history || has_tabs || !extensions.is_empty()) {
        return;
    }
    let key = canon_key(&dir);
    if !seen_dirs.insert(key) {
        return;
    }
    let (raw_id, name) = if single_profile || prof_name == "Default" {
        (base_id.to_string(), base_name.to_string())
    } else {
        let suffix = slugify(&prof_name);
        (
            format!("{base_id}_{suffix}"),
            format!("{base_name} ({prof_name})"),
        )
    };
    let id = unique_id(&raw_id, used_ids);
    out.push(DetectedBrowser {
        id,
        name,
        kind: "chromium",
        profile: prof_name,
        dir,
        has_bookmarks,
        has_history,
        has_tabs,
        extensions,
    });
}

fn collect_chromium_profiles(
    root: &Path,
    base_id: &str,
    base_name: &str,
    require_bm_or_hist: bool,
    seen_dirs: &mut HashSet<PathBuf>,
    used_ids: &mut HashSet<String>,
    out: &mut Vec<DetectedBrowser>,
) {
    if !root.is_dir() {
        return;
    }
    let mut prof_dirs: Vec<(String, PathBuf)> = Vec::new();
    let def_dir = root.join("Default");
    if def_dir.is_dir() {
        prof_dirs.push(("Default".to_string(), def_dir));
    }
    if let Ok(entries) = fs::read_dir(root) {
        let mut extras: Vec<(String, PathBuf)> = entries
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                let p = e.path();
                if name.starts_with("Profile ") && p.is_dir() {
                    Some((name, p))
                } else {
                    None
                }
            })
            .collect();
        extras.sort_by(|a, b| profile_sort_key(&a.0).cmp(&profile_sort_key(&b.0)));
        prof_dirs.extend(extras);
    }

    for (prof_name, dir) in prof_dirs {
        push_chromium_profile(
            dir,
            prof_name,
            base_id,
            base_name,
            false,
            require_bm_or_hist,
            seen_dirs,
            used_ids,
            out,
        );
    }
}

fn should_skip_top_dir(name_low: &str) -> bool {
    if name_low.starts_with("kase") {
        return true;
    }
    matches!(
        name_low,
        "temp"
            | "tmp"
            | "packages"
            | "application data"
            | "history"
            | "temporary internet files"
            | "cache"
            | "caches"
            | "crashdumps"
            | "crashpad"
            | "d3dscache"
            | "iconcache"
            | "diagnostics"
            | "elevateddiagnostics"
            | "connecteddevicesplatform"
            | "virtualstore"
            | "comms"
            | "publishers"
            | "peerdistrepub"
            | "assembly"
            | "fontconfig"
            | "pip"
            | "npm"
            | "npm-cache"
            | "cargo"
            | "rustup"
            | "go-build"
            | "nuget"
            | "yarn"
            | "pnpm"
            | "discord"
            | "slack"
            | "spotify"
            | "steam"
            | "epicgameslauncher"
            | "nvidia"
            | "nvidia corporation"
            | "amd"
            | "intel"
            | "adobe"
            | "jetbrains"
            | "programs"
            | "squirreltemp"
            | "squirrel"
            | "updater"
            | "mozilla"
            | "onedrive"
            | "toastnotificationmanagercompat"
    )
}

fn should_skip_nested_dir(parent_low: &str, name_low: &str) -> bool {
    if matches!(
        name_low,
        "temp"
            | "tmp"
            | "cache"
            | "caches"
            | "crashdumps"
            | "crashpad"
            | "gpucache"
            | "code cache"
            | "dawncache"
            | "shadercache"
            | "blob_storage"
            | "indexeddb"
            | "service worker"
            | "extensions"
            | "local storage"
            | "session storage"
            | "application data"
    ) {
        return true;
    }
    if parent_low == "microsoft" {
        return matches!(
            name_low,
            "windows"
                | "windowsapps"
                | "credentials"
                | "crypto"
                | "vault"
                | "protect"
                | "systemcertificates"
                | "clr_optimization"
                | "internet explorer"
                | "edgeupdate"
                | "onedrive"
                | "teams"
                | "vscode"
                | "visual studio"
                | "visualstudio"
                | "installer"
                | "tokenbroker"
                | "inputpersonalization"
                | "gamebar"
                | "xbox"
                | "office"
                | "olk"
                | "outlook"
                | "copilot"
                | "media player"
                | "paint"
                | "notepad"
                | "terminal"
                | "powershell"
                | "clr"
                | "dotnet"
                | "webview"
                | "bing"
                | "clipchamp"
                | "photos"
                | "store"
                | "yourphone"
                | "phonelink"
                | "feedback"
                | "speech"
                | "diagnostics"
                | "penworkspace"
                | "ink"
                | "fonts"
        );
    }
    false
}

fn sorted_child_dirs(root: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_dir() || ft.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        dirs.push((name, entry.path()));
    }
    dirs.sort_by(|a, b| a.0.to_ascii_lowercase().cmp(&b.0.to_ascii_lowercase()));
    dirs
}

fn scan_dynamic_chromium_roots(
    base: &Path,
    seen_dirs: &mut HashSet<PathBuf>,
    used_ids: &mut HashSet<String>,
    out: &mut Vec<DetectedBrowser>,
) {
    if !base.is_dir() {
        return;
    }
    for (n1, d1) in sorted_child_dirs(base) {
        let n1_low = n1.to_ascii_lowercase();
        if should_skip_top_dir(&n1_low) {
            continue;
        }
        if n1_low == "user data" {
            collect_chromium_profiles(&d1, "chromium_extra", "Chromium", true, seen_dirs, used_ids, out);
            continue;
        }
        let ud1 = d1.join("User Data");
        if ud1.is_dir() {
            let base_id = slugify(&n1);
            collect_chromium_profiles(&ud1, &base_id, &n1, true, seen_dirs, used_ids, out);
        } else if d1.join("Bookmarks").is_file() || d1.join("History").is_file() {
            let base_id = slugify(&n1);
            push_chromium_profile(d1.clone(), n1.clone(), &base_id, &n1, true, true, seen_dirs, used_ids, out);
        }

        for (n2, d2) in sorted_child_dirs(&d1) {
            let n2_low = n2.to_ascii_lowercase();
            if n2_low == "user data" || should_skip_nested_dir(&n1_low, &n2_low) {
                continue;
            }
            let ud2 = d2.join("User Data");
            if ud2.is_dir() {
                let base_id = slugify(&n2);
                collect_chromium_profiles(&ud2, &base_id, &n2, true, seen_dirs, used_ids, out);
            } else if d2.join("Bookmarks").is_file() || d2.join("History").is_file() {
                if n2 == "Default" || n2.starts_with("Profile ") {
                    let base_id = slugify(&n1);
                    push_chromium_profile(d2, n2, &base_id, &n1, false, true, seen_dirs, used_ids, out);
                } else {
                    let base_id = slugify(&n2);
                    push_chromium_profile(d2, n2.clone(), &base_id, &n2, true, true, seen_dirs, used_ids, out);
                }
            }
        }
    }
}

pub fn detect_browsers() -> Vec<DetectedBrowser> {
    let mut out = Vec::new();
    let mut seen_dirs: HashSet<PathBuf> = HashSet::new();
    let mut used_ids: HashSet<String> = HashSet::new();
    let local = env_dir("LOCALAPPDATA");
    let roaming = env_dir("APPDATA");

    // Browser Chromium con supporto multi-profilo (Default, Profile 1, Profile 2...)
    let multi_profile_roots: [(&str, &str, Option<PathBuf>); 11] = [
        (
            "brave",
            "Brave",
            local
                .as_ref()
                .map(|p| p.join(r"BraveSoftware\Brave-Browser\User Data")),
        ),
        (
            "chrome",
            "Google Chrome",
            local.as_ref().map(|p| p.join(r"Google\Chrome\User Data")),
        ),
        (
            "edge",
            "Microsoft Edge",
            local.as_ref().map(|p| p.join(r"Microsoft\Edge\User Data")),
        ),
        (
            "vivaldi",
            "Vivaldi",
            local.as_ref().map(|p| p.join(r"Vivaldi\User Data")),
        ),
        (
            "arc",
            "Arc",
            local.as_ref().map(|p| {
                p.join(r"Packages\TheBrowserCompany.Arc_ttt1ap7aakyb4\LocalCache\Local\Arc\User Data")
            }),
        ),
        (
            "arc",
            "Arc",
            local.as_ref().map(|p| p.join(r"Arc\User Data")),
        ),
        (
            "chromium",
            "Chromium",
            local.as_ref().map(|p| p.join(r"Chromium\User Data")),
        ),
        (
            "yandex",
            "Yandex",
            local
                .as_ref()
                .map(|p| p.join(r"Yandex\YandexBrowser\User Data")),
        ),
        (
            "thorium",
            "Thorium",
            local.as_ref().map(|p| p.join(r"Thorium\User Data")),
        ),
        (
            "comet",
            "Comet",
            local
                .as_ref()
                .map(|p| p.join(r"Perplexity\Comet\User Data")),
        ),
        (
            "comet",
            "Comet",
            local.as_ref().map(|p| p.join(r"Comet\User Data")),
        ),
    ];

    for (base_id, base_name, maybe_root) in multi_profile_roots {
        let Some(root) = maybe_root else { continue };
        collect_chromium_profiles(&root, base_id, base_name, false, &mut seen_dirs, &mut used_ids, &mut out);
    }

    // Opera e Opera GX (profilo singolo nella root)
    let opera_specs: [(&str, &str, Option<PathBuf>); 2] = [
        (
            "opera",
            "Opera",
            roaming
                .as_ref()
                .map(|p| p.join(r"Opera Software\Opera Stable")),
        ),
        (
            "operagx",
            "Opera GX",
            roaming
                .as_ref()
                .map(|p| p.join(r"Opera Software\Opera GX Stable")),
        ),
    ];
    for (id, name, maybe_dir) in opera_specs {
        let Some(dir) = maybe_dir else { continue };
        let prof_name = dir
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "Default".to_string());
        push_chromium_profile(
            dir,
            prof_name,
            id,
            name,
            true,
            false,
            &mut seen_dirs,
            &mut used_ids,
            &mut out,
        );
    }

    // Scansione dinamica automatica di %LOCALAPPDATA% e %APPDATA% (profondità 1–2)
    if let Some(ref loc) = local {
        scan_dynamic_chromium_roots(loc, &mut seen_dirs, &mut used_ids, &mut out);
    }
    if let Some(ref roam) = roaming {
        scan_dynamic_chromium_roots(roam, &mut seen_dirs, &mut used_ids, &mut out);
    }

    // Mozilla Firefox (tutti i profili con places.sqlite, ordinati per data modifica decrescente)
    if let Some(roam) = roaming {
        let ff_profiles = roam.join(r"Mozilla\Firefox\Profiles");
        if let Ok(entries) = fs::read_dir(&ff_profiles) {
            let mut found: Vec<(std::time::SystemTime, String, PathBuf)> = Vec::new();
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let places = p.join("places.sqlite");
                if !places.is_file() {
                    continue;
                }
                let mtime = fs::metadata(&places)
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
                let prof_name = entry.file_name().to_string_lossy().to_string();
                found.push((mtime, prof_name, p));
            }
            found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));

            let mut first = true;
            for (_, prof_name, dir) in found {
                let key = canon_key(&dir);
                if !seen_dirs.insert(key) {
                    continue;
                }
                let (raw_id, name) = if first {
                    first = false;
                    ("firefox".to_string(), "Mozilla Firefox".to_string())
                } else {
                    let slug = slugify(&prof_name);
                    (
                        format!("firefox_{slug}"),
                        format!("Mozilla Firefox ({prof_name})"),
                    )
                };
                let id = unique_id(&raw_id, &mut used_ids);
                out.push(DetectedBrowser {
                    id,
                    name,
                    kind: "firefox",
                    profile: prof_name,
                    dir,
                    has_bookmarks: true,
                    has_history: true,
                    has_tabs: false,
                    extensions: Vec::new(),
                });
            }
        }
    }

    out
}

pub fn browsers_to_json(list: &[DetectedBrowser]) -> Vec<Value> {
    list.iter()
        .map(|b| {
            json!({
                "id": b.id,
                "name": b.name,
                "family": b.kind,
                "profile": b.profile,
                "bookmarks": b.has_bookmarks,
                "history": b.has_history,
                "tabs": b.has_tabs,
                "extensions": b.extensions.iter().map(|e| json!({
                    "id": e.id,
                    "name": e.name,
                    "version": e.version,
                    "mv": e.manifest_version,
                    "isVpn": e.is_vpn
                })).collect::<Vec<_>>()
            })
        })
        .collect()
}

fn resolve_ext_message(ext_dir: &Path, raw: &str) -> String {
    let trimmed = raw.trim();
    if !(trimmed.starts_with("__MSG_") && trimmed.ends_with("__") && trimmed.len() > 8) {
        return trimmed.to_string();
    }
    let key = &trimmed[6..trimmed.len() - 2];
    let locales_dir = ext_dir.join("_locales");
    for loc in ["it", "en", "en_US", "en_GB"] {
        let p = locales_dir.join(loc).join("messages.json");
        let Ok(txt) = fs::read_to_string(&p) else {
            continue;
        };
        let Ok(obj) = serde_json::from_str::<Value>(&txt) else {
            continue;
        };
        if let Some(map) = obj.as_object() {
            for (k, v) in map {
                if k.eq_ignore_ascii_case(key) {
                    if let Some(msg) = v.get("message").and_then(|m| m.as_str()) {
                        return msg.trim().to_string();
                    }
                }
            }
        }
    }
    trimmed.to_string()
}

fn parse_extension_dir(ext_id: &str, ver_dir: &Path) -> Option<DetectedExtension> {
    let mp = ver_dir.join("manifest.json");
    let raw = fs::read_to_string(&mp).ok()?;
    let m: Value = serde_json::from_str(&raw).ok()?;
    let mv = m.get("manifest_version").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
    if mv < 2 {
        return None;
    }
    let raw_name = m.get("name").and_then(|v| v.as_str()).unwrap_or(ext_id);
    let name = resolve_ext_message(ver_dir, raw_name);
    let version = m
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let popup = m
        .get("action")
        .or_else(|| m.get("browser_action"))
        .and_then(|a| a.get("default_popup"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim_start_matches('/')
        .to_string();
    let options = m
        .get("options_page")
        .and_then(|v| v.as_str())
        .or_else(|| {
            m.get("options_ui")
                .and_then(|u| u.get("page"))
                .and_then(|v| v.as_str())
        })
        .unwrap_or("")
        .trim_start_matches('/')
        .to_string();

    let perms_str = m
        .get("permissions")
        .and_then(|p| p.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default()
        .to_ascii_lowercase();
    let low_name = name.to_ascii_lowercase();
    let is_vpn = low_name.contains("vpn") || perms_str.contains("proxy");

    Some(DetectedExtension {
        id: ext_id.to_string(),
        name: if name.is_empty() { ext_id.to_string() } else { name },
        version,
        manifest_version: mv,
        popup,
        options,
        is_vpn,
        path: ver_dir.to_path_buf(),
    })
}

pub fn list_browser_extensions(profile_dir: &Path) -> Vec<DetectedExtension> {
    let ext_root = profile_dir.join("Extensions");
    if !ext_root.is_dir() {
        return Vec::new();
    }
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(&ext_root) {
        for entry in entries.flatten() {
            let ext_path = entry.path();
            if !ext_path.is_dir() {
                continue;
            }
            let ext_id = entry.file_name().to_string_lossy().to_string();
            if ext_id.len() != 32 || !ext_id.chars().all(|c| c.is_ascii_lowercase()) {
                continue;
            }
            let mut versions: Vec<PathBuf> = fs::read_dir(&ext_path)
                .ok()
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_dir() && p.join("manifest.json").is_file())
                .collect();
            versions.sort_by(|a, b| {
                let key = |p: &PathBuf| -> Vec<u64> {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .split(|c: char| c == '.' || c == '_' || c == '-')
                        .map(|s| s.parse::<u64>().unwrap_or(0))
                        .collect()
                };
                key(a).cmp(&key(b))
            });
            if let Some(latest) = versions.pop() {
                if let Some(ext) = parse_extension_dir(&ext_id, &latest) {
                    out.push(ext);
                }
            }
        }
    }
    out.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    out
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        let sp = entry.path();
        let dp = dst.join(entry.file_name());
        if ft.is_dir() {
            copy_dir_recursive(&sp, &dp)?;
        } else if ft.is_file() {
            fs::copy(&sp, &dp)?;
        }
    }
    Ok(())
}

pub fn import_selected_extensions(
    browser_id: &str,
    selected_ids: &[String],
    kase_ext_dir: &Path,
) -> Vec<(String, PathBuf)> {
    if selected_ids.is_empty() {
        return Vec::new();
    }
    let Some(found) = detect_browsers().into_iter().find(|b| b.id == browser_id) else {
        return Vec::new();
    };
    let wanted: HashSet<&str> = selected_ids.iter().map(|s| s.as_str()).collect();
    let _ = fs::create_dir_all(kase_ext_dir);
    let mut imported = Vec::new();
    for ext in found.extensions {
        if !wanted.contains(ext.id.as_str()) {
            continue;
        }
        let dst = kase_ext_dir.join(&ext.id);
        let _ = fs::remove_dir_all(&dst);
        if let Some(disabled) = kase_ext_dir
            .parent()
            .map(|r| r.join("ExtensionsDisabled").join(&ext.id))
        {
            let _ = fs::remove_dir_all(&disabled);
        }
        if copy_dir_recursive(&ext.path, &dst).is_ok() {
            imported.push((ext.name, dst));
        }
    }
    imported
}

pub fn list_installed_extensions(data_root: &Path) -> Vec<Value> {
    let mut out = Vec::new();
    for (dir_name, enabled) in [("Extensions", true), ("ExtensionsDisabled", false)] {
        let root = data_root.join(dir_name);
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() || !p.join("manifest.json").is_file() {
                continue;
            }
            let ext_id = entry.file_name().to_string_lossy().to_string();
            if let Some(ext) = parse_extension_dir(&ext_id, &p) {
                let page = if !ext.popup.is_empty() {
                    ext.popup
                } else {
                    ext.options
                };
                out.push(json!({
                    "id": ext.id,
                    "name": ext.name,
                    "version": ext.version,
                    "mv": ext.manifest_version,
                    "page": page,
                    "isVpn": ext.is_vpn,
                    "enabled": enabled
                }));
            }
        }
    }
    out.sort_by(|a, b| {
        let an = a.get("name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
        let bn = b.get("name").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
        an.cmp(&bn)
    });
    out
}

pub fn is_valid_ext_id(id: &str) -> bool {
    id.len() == 32 && id.chars().all(|c| c.is_ascii_lowercase())
}

pub fn toggle_installed_extension(data_root: &Path, ext_id: &str, enable: bool) -> bool {
    if !is_valid_ext_id(ext_id) {
        return false;
    }
    let active_dir = data_root.join("Extensions");
    let disabled_dir = data_root.join("ExtensionsDisabled");
    let _ = fs::create_dir_all(&active_dir);
    let _ = fs::create_dir_all(&disabled_dir);
    let (src, dst) = if enable {
        (disabled_dir.join(ext_id), active_dir.join(ext_id))
    } else {
        (active_dir.join(ext_id), disabled_dir.join(ext_id))
    };
    if !src.is_dir() {
        return false;
    }
    let _ = fs::remove_dir_all(&dst);
    fs::rename(&src, &dst).is_ok()
}

pub fn remove_installed_extension(data_root: &Path, ext_id: &str) -> bool {
    if !is_valid_ext_id(ext_id) {
        return false;
    }
    let mut removed = false;
    for dir_name in ["Extensions", "ExtensionsDisabled"] {
        let p = data_root.join(dir_name).join(ext_id);
        if p.is_dir() && fs::remove_dir_all(&p).is_ok() {
            removed = true;
        }
    }
    removed
}

pub fn run_import(
    browser_id: &str,
    want_bookmarks: bool,
    want_history: bool,
    want_tabs: bool,
) -> Result<ImportResult, String> {
    let found = detect_browsers()
        .into_iter()
        .find(|b| b.id == browser_id)
        .ok_or_else(|| "Browser non trovato su questo PC.".to_string())?;

    let mut res = ImportResult {
        browser_name: found.name.clone(),
        ..Default::default()
    };

    if found.kind == "chromium" {
        if want_bookmarks {
            res.bookmarks = read_chromium_bookmarks(&found.dir);
        }
        if want_history {
            match read_chromium_history(&found.dir) {
                Ok(h) => res.history = h,
                Err(e) => {
                    res.note = Some(format!(
                        "Cronologia non leggibile ({e}). Chiudi {} e riprova.",
                        found.name
                    ));
                }
            }
        }
        if want_tabs {
            let (tabs, used_fallback) = read_chromium_session_tabs(&found.dir);
            res.tabs = tabs;
            if used_fallback && res.note.is_none() {
                res.note = Some(format!(
                    "{} era aperto: ho importato l'ultima sessione salvata disponibile. Se manca una scheda appena aperta, chiudi {} e reimporta.",
                    found.name, found.name
                ));
            }
        }
    } else if found.kind == "firefox" {
        if want_bookmarks || want_history {
            match read_firefox_places(&found.dir, want_bookmarks, want_history) {
                Ok((b, h)) => {
                    res.bookmarks = b;
                    res.history = h;
                }
                Err(e) => {
                    res.note = Some(format!(
                        "Database Firefox non leggibile ({e}). Chiudi Firefox e riprova."
                    ));
                }
            }
        }
    }

    Ok(res)
}

fn is_web_url(url: &str) -> bool {
    let u = url.trim();
    if u.len() > 2048 {
        return false;
    }
    let low = u.to_ascii_lowercase();
    (low.starts_with("https://") || low.starts_with("http://")) && !u.contains('\0')
}

fn read_chromium_bookmarks(dir: &Path) -> Vec<ImportedEntry> {
    let src = dir.join("Bookmarks");
    if !src.is_file() {
        return Vec::new();
    }
    let raw = match copy_temp_file(&src, "bm", false)
        .and_then(|tmp| fs::read_to_string(&tmp.path).map_err(|e| e.to_string()))
    {
        Ok(txt) => txt,
        Err(_) => {
            let Ok(txt) = fs::read_to_string(&src) else {
                return Vec::new();
            };
            txt
        }
    };
    let Ok(root) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    if let Some(roots) = root.get("roots").and_then(|v| v.as_object()) {
        for val in roots.values() {
            collect_bookmark_nodes(val, &mut out, &mut seen);
        }
    }
    out
}

fn collect_bookmark_nodes(node: &Value, out: &mut Vec<ImportedEntry>, seen: &mut HashSet<String>) {
    if out.len() >= 2000 {
        return;
    }
    if let Some(url) = node.get("url").and_then(|v| v.as_str()) {
        if is_web_url(url) && seen.insert(url.to_string()) {
            let title = node
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or(url)
                .trim()
                .chars()
                .take(200)
                .collect::<String>();
            out.push(ImportedEntry {
                title: if title.is_empty() {
                    url.to_string()
                } else {
                    title
                },
                url: url.to_string(),
                at: 0,
            });
        }
    }
    if let Some(children) = node.get("children").and_then(|v| v.as_array()) {
        for child in children {
            collect_bookmark_nodes(child, out, seen);
        }
    }
}

fn list_session_files(dir: &Path) -> Vec<PathBuf> {
    let sessions_dir = dir.join("Sessions");
    if !sessions_dir.is_dir() {
        return Vec::new();
    }
    let mut found: Vec<(bool, std::time::SystemTime, PathBuf)> = Vec::new();
    if let Ok(entries) = fs::read_dir(&sessions_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let is_session = name.starts_with("Session_");
            let is_tabs = name.starts_with("Tabs_");
            if !is_session && !is_tabs {
                continue;
            }
            if let Ok(meta) = fs::metadata(&p) {
                if let Ok(mtime) = meta.modified() {
                    found.push((is_session, mtime, p));
                }
            }
        }
    }
    // Preferisce `Session_*` (più completo) rispetto a `Tabs_*`, ordinati dal più recente.
    found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    found.into_iter().map(|(_, _, p)| p).collect()
}

/// Parser binario SNSS reale per le schede aperte Chromium (`Session_*` / `Tabs_*`).
/// Restituisce `(schede, usato_fallback_per_file_bloccato)`.
fn read_chromium_session_tabs(dir: &Path) -> (Vec<ImportedEntry>, bool) {
    let files = list_session_files(dir);
    let mut skipped_locked = false;
    for path in files {
        let raw = match copy_temp_file(&path, "ses", false)
            .and_then(|tmp| fs::read(&tmp.path).map_err(|e| e.to_string()))
        {
            Ok(bytes) => bytes,
            Err(_) => {
                skipped_locked = true;
                continue;
            }
        };
        let parsed = parse_snss_open_tabs(&raw);
        if !parsed.is_empty() {
            return (parsed, skipped_locked);
        }
    }
    (Vec::new(), skipped_locked)
}

fn read_i32_le(data: &[u8], off: usize) -> Option<i32> {
    let bytes: [u8; 4] = data.get(off..off + 4)?.try_into().ok()?;
    Some(i32::from_le_bytes(bytes))
}

fn read_u32_le(data: &[u8], off: usize) -> Option<u32> {
    let bytes: [u8; 4] = data.get(off..off + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(bytes))
}

fn parse_snss_open_tabs(raw: &[u8]) -> Vec<ImportedEntry> {
    if raw.len() < 12 || &raw[0..4] != b"SNSS" {
        return Vec::new();
    }
    let mut pos: usize = 8;
    let mut order: Vec<i32> = Vec::new();
    let mut navs: HashMap<i32, HashMap<i32, (String, String)>> = HashMap::new();
    let mut tab_win: HashMap<i32, i32> = HashMap::new();
    let mut tab_idx: HashMap<i32, i32> = HashMap::new();
    let mut closed_tabs: HashSet<i32> = HashSet::new();
    let mut closed_wins: HashSet<i32> = HashSet::new();

    while pos + 3 <= raw.len() {
        let size = u16::from_le_bytes([raw[pos], raw[pos + 1]]) as usize;
        pos += 2;
        if size == 0 || pos + size > raw.len() {
            break;
        }
        let cmd_id = raw[pos];
        let payload = &raw[pos + 1..pos + size];
        pos += size;

        match cmd_id {
            // kCommandSetTabWindow (0): window_id, tab_id
            0 if payload.len() >= 8 => {
                if let (Some(wid), Some(tid)) = (read_i32_le(payload, 0), read_i32_le(payload, 4)) {
                    tab_win.insert(tid, wid);
                }
            }
            // kCommandUpdateTabNavigation (6 in Session_*, 1 in Tabs_*)
            6 | 1 if payload.len() >= 16 => {
                let (Some(tid), Some(nidx), Some(ulen_u32)) = (
                    read_i32_le(payload, 4),
                    read_i32_le(payload, 8),
                    read_u32_le(payload, 12),
                ) else {
                    continue;
                };
                let ulen = ulen_u32 as usize;
                if ulen > 0 && ulen <= 4096 && 16 + ulen <= payload.len() {
                    let url = String::from_utf8_lossy(&payload[16..16 + ulen]).into_owned();
                    let mut off = 16 + ((ulen + 3) & !3);
                    let mut title = String::new();
                    if let Some(tchars_u32) = read_u32_le(payload, off) {
                        let tchars = tchars_u32 as usize;
                        off += 4;
                        if tchars > 0 && tchars <= 1024 && off + tchars * 2 <= payload.len() {
                            let u16s: Vec<u16> = payload[off..off + tchars * 2]
                                .chunks_exact(2)
                                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                                .collect();
                            title = String::from_utf16_lossy(&u16s);
                        }
                    }
                    if !navs.contains_key(&tid) {
                        order.push(tid);
                    }
                    navs.entry(tid).or_default().insert(nidx, (url, title));
                }
            }
            // kCommandSetSelectedNavigationIndex (7): tab_id, nav_index
            7 if payload.len() >= 8 => {
                if let (Some(tid), Some(idx)) = (read_i32_le(payload, 0), read_i32_le(payload, 4)) {
                    tab_idx.insert(tid, idx);
                }
            }
            // kCommandTabClosed (16): tab_id
            16 if payload.len() >= 4 => {
                if let Some(tid) = read_i32_le(payload, 0) {
                    closed_tabs.insert(tid);
                }
            }
            // kCommandWindowClosed (17): window_id
            17 if payload.len() >= 4 => {
                if let Some(wid) = read_i32_le(payload, 0) {
                    closed_wins.insert(wid);
                }
            }
            _ => {}
        }
    }

    let mut seen_urls = HashSet::new();
    let mut out = Vec::new();
    for tid in order {
        if closed_tabs.contains(&tid) {
            continue;
        }
        if let Some(wid) = tab_win.get(&tid) {
            if closed_wins.contains(wid) {
                continue;
            }
        }
        let Some(map) = navs.get(&tid) else { continue };
        let best_idx = tab_idx
            .get(&tid)
            .copied()
            .filter(|i| map.contains_key(i))
            .or_else(|| map.keys().max().copied());
        let Some(idx) = best_idx else { continue };
        let Some((url, title)) = map.get(&idx) else { continue };
        if !is_web_url(url) || !seen_urls.insert(url.clone()) {
            continue;
        }
        let clean_title = if title.trim().is_empty() {
            host_from_url(url)
        } else {
            title.trim().chars().take(200).collect()
        };
        out.push(ImportedEntry {
            title: clean_title,
            url: url.clone(),
            at: 0,
        });
        if out.len() >= 100 {
            break;
        }
    }
    out
}

fn host_from_url(url: &str) -> String {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
        .unwrap_or(url);
    rest.split(['/', '?', '#', ':']).next().unwrap_or(rest).to_string()
}

pub fn export_bookmarks_html(items: &[(String, String)], dest: &Path) -> std::io::Result<()> {
    let mut html = String::from(
        "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n\
         <!-- Esportato da KASE Browser -->\n\
         <META HTTP-EQUIV=\"Content-Type\" CONTENT=\"text/html; charset=UTF-8\">\n\
         <TITLE>Preferiti KASE</TITLE>\n\
         <H1>Preferiti KASE</H1>\n\
         <DL><p>\n",
    );
    for (title, url) in items {
        if !is_web_url(url) {
            continue;
        }
        let esc_url = escape_html(url);
        let esc_title = escape_html(if title.is_empty() { url } else { title });
        html.push_str(&format!("    <DT><A HREF=\"{esc_url}\">{esc_title}</A>\n"));
    }
    html.push_str("</DL><p>\n");
    fs::write(dest, html)
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

// ============================================================================
// Lettore SQLite dinamico tramite `winsqlite3.dll` (built-in su Windows 10/11)
// ============================================================================

#[cfg(target_os = "windows")]
mod win_sqlite {
    use super::*;
    use windows_sys::Win32::Foundation::{FreeLibrary, HMODULE};
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    type Sqlite3 = c_void;
    type Sqlite3Stmt = c_void;

    type FnOpenV2 =
        unsafe extern "C" fn(*const c_char, *mut *mut Sqlite3, c_int, *const c_char) -> c_int;
    type FnClose = unsafe extern "C" fn(*mut Sqlite3) -> c_int;
    type FnPrepareV2 = unsafe extern "C" fn(
        *mut Sqlite3,
        *const c_char,
        c_int,
        *mut *mut Sqlite3Stmt,
        *mut *const c_char,
    ) -> c_int;
    type FnStep = unsafe extern "C" fn(*mut Sqlite3Stmt) -> c_int;
    type FnFinalize = unsafe extern "C" fn(*mut Sqlite3Stmt) -> c_int;
    type FnColumnText = unsafe extern "C" fn(*mut Sqlite3Stmt, c_int) -> *const u8;
    type FnColumnInt64 = unsafe extern "C" fn(*mut Sqlite3Stmt, c_int) -> i64;

    const SQLITE_OK: c_int = 0;
    const SQLITE_ROW: c_int = 100;
    const SQLITE_OPEN_READONLY: c_int = 0x0000_0001;

    pub struct SqliteLib {
        module: HMODULE,
        open_v2: FnOpenV2,
        close: FnClose,
        prepare_v2: FnPrepareV2,
        step: FnStep,
        finalize: FnFinalize,
        column_text: FnColumnText,
        column_int64: FnColumnInt64,
    }

    impl SqliteLib {
        pub fn load() -> Result<Self, String> {
            let name: Vec<u16> = "winsqlite3.dll\0".encode_utf16().collect();
            let module = unsafe { LoadLibraryW(name.as_ptr()) };
            if module.is_null() {
                return Err("winsqlite3.dll non disponibile".to_string());
            }
            unsafe {
                macro_rules! sym {
                    ($s:literal, $t:ty) => {{
                        let p = GetProcAddress(module, concat!($s, "\0").as_ptr());
                        let Some(ptr) = p else {
                            FreeLibrary(module);
                            return Err(format!("Simbolo SQLite mancante: {}", $s));
                        };
                        std::mem::transmute::<_, $t>(ptr)
                    }};
                }
                Ok(Self {
                    module,
                    open_v2: sym!("sqlite3_open_v2", FnOpenV2),
                    close: sym!("sqlite3_close", FnClose),
                    prepare_v2: sym!("sqlite3_prepare_v2", FnPrepareV2),
                    step: sym!("sqlite3_step", FnStep),
                    finalize: sym!("sqlite3_finalize", FnFinalize),
                    column_text: sym!("sqlite3_column_text", FnColumnText),
                    column_int64: sym!("sqlite3_column_int64", FnColumnInt64),
                })
            }
        }

        pub fn query_rows(&self, db_path: &Path, sql: &str) -> Result<Vec<(String, String, i64)>, String> {
            let path_str = db_path
                .to_str()
                .ok_or_else(|| "Percorso DB non valido".to_string())?;
            let c_path = CString::new(path_str).map_err(|_| "Percorso DB invalido".to_string())?;
            let c_sql = CString::new(sql).map_err(|_| "Query SQL invalida".to_string())?;

            let mut db: *mut Sqlite3 = std::ptr::null_mut();
            let rc = unsafe {
                (self.open_v2)(c_path.as_ptr(), &mut db, SQLITE_OPEN_READONLY, std::ptr::null())
            };
            if rc != SQLITE_OK || db.is_null() {
                if !db.is_null() {
                    unsafe { (self.close)(db) };
                }
                return Err(format!("sqlite3_open_v2={rc}"));
            }

            let mut stmt: *mut Sqlite3Stmt = std::ptr::null_mut();
            let prep = unsafe {
                (self.prepare_v2)(db, c_sql.as_ptr(), -1, &mut stmt, std::ptr::null_mut())
            };
            if prep != SQLITE_OK || stmt.is_null() {
                unsafe { (self.close)(db) };
                return Err(format!("sqlite3_prepare_v2={prep}"));
            }

            let mut rows = Vec::new();
            unsafe {
                while (self.step)(stmt) == SQLITE_ROW {
                    let c0 = (self.column_text)(stmt, 0);
                    let c1 = (self.column_text)(stmt, 1);
                    let s0 = if c0.is_null() {
                        String::new()
                    } else {
                        CStr::from_ptr(c0 as *const c_char)
                            .to_string_lossy()
                            .into_owned()
                    };
                    let s1 = if c1.is_null() {
                        String::new()
                    } else {
                        CStr::from_ptr(c1 as *const c_char)
                            .to_string_lossy()
                            .into_owned()
                    };
                    let ts = (self.column_int64)(stmt, 2);
                    rows.push((s0, s1, ts));
                }
                (self.finalize)(stmt);
                (self.close)(db);
            }
            Ok(rows)
        }
    }

    impl Drop for SqliteLib {
        fn drop(&mut self) {
            unsafe {
                FreeLibrary(self.module);
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn safe_copy_open_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    use std::os::windows::fs::OpenOptionsExt;
    // FILE_SHARE_READ (0x1) | FILE_SHARE_WRITE (0x2) | FILE_SHARE_DELETE (0x4)
    let mut reader = fs::OpenOptions::new()
        .read(true)
        .share_mode(0x7)
        .open(src)?;
    let mut writer = fs::File::create(dst)?;
    std::io::copy(&mut reader, &mut writer)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn safe_copy_open_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::copy(src, dst)?;
    Ok(())
}

struct TempDbGuard {
    dir: PathBuf,
    path: PathBuf,
}

impl Drop for TempDbGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

fn copy_temp_file(src: &Path, tag: &str, copy_sqlite_siblings: bool) -> Result<TempDbGuard, String> {
    let seq = TEMP_DB_SEQ.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!(
        "kase_imp_{}_{tag}_{seq}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file_name = src
        .file_name()
        .ok_or_else(|| "Nome file non valido".to_string())?;
    let dst = dir.join(file_name);
    if let Err(e) = safe_copy_open_file(src, &dst) {
        let _ = fs::remove_dir_all(&dir);
        return Err(e.to_string());
    }
    if copy_sqlite_siblings {
        for ext in ["-wal", "-shm", "-journal"] {
            let mut s = src.as_os_str().to_os_string();
            s.push(ext);
            let sib_src = PathBuf::from(s);
            if sib_src.is_file() {
                let mut d = dst.as_os_str().to_os_string();
                d.push(ext);
                let _ = safe_copy_open_file(&sib_src, Path::new(&d));
            }
        }
    }
    Ok(TempDbGuard { dir, path: dst })
}

#[cfg(target_os = "windows")]
fn copy_temp_db(src: &Path, tag: &str) -> Result<TempDbGuard, String> {
    copy_temp_file(src, tag, true)
}

#[cfg(target_os = "windows")]
fn read_chromium_history(dir: &Path) -> Result<Vec<ImportedEntry>, String> {
    let hist = dir.join("History");
    if !hist.is_file() {
        return Ok(Vec::new());
    }
    let tmp = copy_temp_db(&hist, "chr")?;
    let lib = win_sqlite::SqliteLib::load()?;
    let rows = lib.query_rows(
        &tmp.path,
        "SELECT url, COALESCE(title, ''), last_visit_time FROM urls \
         WHERE url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT 500",
    )?;
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (url, title, webkit_us) in rows {
        if !is_web_url(&url) || !seen.insert(url.clone()) {
            continue;
        }
        let unix_ms = (webkit_us / 1000).saturating_sub(11_644_473_600_000).max(0);
        let clean_title = if title.trim().is_empty() {
            host_from_url(&url)
        } else {
            title.trim().chars().take(200).collect()
        };
        out.push(ImportedEntry {
            title: clean_title,
            url,
            at: unix_ms,
        });
    }
    Ok(out)
}

#[cfg(not(target_os = "windows"))]
fn read_chromium_history(_dir: &Path) -> Result<Vec<ImportedEntry>, String> {
    Ok(Vec::new())
}

#[cfg(target_os = "windows")]
fn read_firefox_places(
    dir: &Path,
    want_bookmarks: bool,
    want_history: bool,
) -> Result<(Vec<ImportedEntry>, Vec<ImportedEntry>), String> {
    let places = dir.join("places.sqlite");
    if !places.is_file() {
        return Ok((Vec::new(), Vec::new()));
    }
    let tmp = copy_temp_db(&places, "ff")?;
    let lib = win_sqlite::SqliteLib::load()?;

    let mut bookmarks = Vec::new();
    if want_bookmarks {
        let rows = lib.query_rows(
            &tmp.path,
            "SELECT p.url, COALESCE(b.title, p.title, ''), 0 \
             FROM moz_bookmarks b JOIN moz_places p ON b.fk = p.id \
             WHERE b.type = 1 AND p.url LIKE 'http%' LIMIT 2000",
        )?;
        let mut seen = HashSet::new();
        for (url, title, _) in rows {
            if is_web_url(&url) && seen.insert(url.clone()) {
                bookmarks.push(ImportedEntry {
                    title: if title.trim().is_empty() {
                        host_from_url(&url)
                    } else {
                        title.trim().chars().take(200).collect()
                    },
                    url,
                    at: 0,
                });
            }
        }
    }

    let mut history = Vec::new();
    if want_history {
        let rows = lib.query_rows(
            &tmp.path,
            "SELECT url, COALESCE(title, ''), COALESCE(last_visit_date, 0) \
             FROM moz_places WHERE url LIKE 'http%' AND last_visit_date IS NOT NULL \
             ORDER BY last_visit_date DESC LIMIT 500",
        )?;
        let mut seen = HashSet::new();
        for (url, title, us) in rows {
            if is_web_url(&url) && seen.insert(url.clone()) {
                history.push(ImportedEntry {
                    title: if title.trim().is_empty() {
                        host_from_url(&url)
                    } else {
                        title.trim().chars().take(200).collect()
                    },
                    url,
                    at: (us / 1000).max(0),
                });
            }
        }
    }

    Ok((bookmarks, history))
}

#[cfg(not(target_os = "windows"))]
fn read_firefox_places(
    _dir: &Path,
    _want_bookmarks: bool,
    _want_history: bool,
) -> Result<(Vec<ImportedEntry>, Vec<ImportedEntry>), String> {
    Ok((Vec::new(), Vec::new()))
}
