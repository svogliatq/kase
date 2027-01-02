use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const MAX_FAVICON_BYTES: usize = 256 * 1024;
const MAX_ENTRIES: usize = 300;
const DEBOUNCE_MS: u64 = 1200;
const INDEX_VERSION: u64 = 2;
const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
const JPEG_MAGIC: &[u8] = b"\xFF\xD8\xFF";
const ICO_MAGIC: &[u8] = b"\x00\x00\x01\x00";
const GIF87_MAGIC: &[u8] = b"GIF87a";
const GIF89_MAGIC: &[u8] = b"GIF89a";

pub fn normalize_host(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    let s = trimmed.trim_end_matches('.');
    if let Some(rest) = s.strip_prefix("www.") {
        if rest.contains('.') {
            return rest.to_string();
        }
    }
    s.to_string()
}

/// Mappa alias per domini CDN/asset noti che non espongono favicon proprie.
pub fn cdn_favicon_alias(raw_host: &str) -> Option<&'static str> {
    let host = normalize_host(raw_host);
    const ALIASES: &[(&str, &str)] = &[
        ("githubusercontent.com", "github.com"),
        ("githubassets.com", "github.com"),
        ("googleusercontent.com", "google.com"),
        ("ggpht.com", "google.com"),
        ("gstatic.com", "google.com"),
        ("twimg.com", "x.com"),
        ("ytimg.com", "youtube.com"),
        ("googlevideo.com", "youtube.com"),
        ("redd.it", "reddit.com"),
        ("redditmedia.com", "reddit.com"),
        ("redditstatic.com", "reddit.com"),
        ("fbcdn.net", "facebook.com"),
        ("cdninstagram.com", "instagram.com"),
        ("discordapp.com", "discord.com"),
        ("discordapp.net", "discord.com"),
        ("wikimedia.org", "wikipedia.org"),
        ("media-amazon.com", "amazon.com"),
        ("ssl-images-amazon.com", "amazon.com"),
        ("sstatic.net", "stackoverflow.com"),
        ("mzstatic.com", "apple.com"),
        ("nflxext.com", "netflix.com"),
        ("scdn.co", "spotify.com"),
        ("twitchcdn.net", "twitch.tv"),
        ("steamstatic.com", "steampowered.com"),
    ];
    for &(suffix, target) in ALIASES {
        if host == suffix
            || (host.len() > suffix.len()
                && host.ends_with(suffix)
                && host.as_bytes().get(host.len() - suffix.len() - 1) == Some(&b'.'))
        {
            return Some(target);
        }
    }
    None
}

/// True per localhost, indirizzi IP, host senza punto o TLD locali/intranet.
pub fn is_local_or_private_host(raw_host: &str) -> bool {
    let host = normalize_host(raw_host);
    if host.is_empty() || host == "localhost" || host.ends_with(".localhost") || !host.contains('.')
    {
        return true;
    }
    let ip_cand = host.trim_matches(|c| c == '[' || c == ']');
    if ip_cand.parse::<std::net::IpAddr>().is_ok() {
        return true;
    }
    const LOCAL_SUFFIXES: &[&str] = &[
        ".local",
        ".lan",
        ".home",
        ".home.arpa",
        ".internal",
        ".intranet",
        ".corp",
        ".localdomain",
        ".invalid",
        ".test",
        ".example",
    ];
    LOCAL_SUFFIXES.iter().any(|suf| host.ends_with(suf))
}

/// Restituisce il dominio radice registrabile (eTLD+1), sicuro per IP e TLD composti.
pub fn registrable_root(raw_host: &str) -> String {
    let h = normalize_host(raw_host);
    if is_local_or_private_host(&h) {
        return h;
    }
    let mut dots = h.rmatch_indices('.');
    let Some((last_dot, _)) = dots.next() else {
        return h;
    };
    let tld = &h[last_dot + 1..];
    if let Some((prev_dot, _)) = dots.next() {
        let sld = &h[prev_dot + 1..last_dot];
        if tld.len() == 2
            && matches!(
                sld,
                "co" | "com" | "org" | "net" | "gov" | "ac" | "edu" | "ne" | "or" | "go"
            )
        {
            if let Some((third_dot, _)) = dots.next() {
                return h[third_dot + 1..].to_string();
            }
            return h;
        }
        return h[prev_dot + 1..].to_string();
    }
    h
}

pub fn is_safe_host(host: &str) -> bool {
    if host == "localhost" || host == "127.0.0.1" || host == "[::1]" {
        return true;
    }
    if host.is_empty() || host.len() > 253 || host.contains("..") || !host.contains('.') {
        return false;
    }
    host.bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
}

pub fn safe_filename(host: &str) -> String {
    host.chars()
        .map(|c| match c {
            ':' | '[' | ']' => '_',
            _ => c,
        })
        .collect()
}

fn is_allowed_ext(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "ico" => Some("image/x-icon"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn canonical_ext(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("png"),
        "webp" => Some("webp"),
        "jpg" | "jpeg" => Some("jpg"),
        "ico" => Some("ico"),
        "gif" => Some("gif"),
        _ => None,
    }
}

pub fn detect_safe_raster(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.is_empty() || bytes.len() > MAX_FAVICON_BYTES {
        return None;
    }
    // Reject text/XML/SVG/HTML/script signatures even if padded with whitespace or BOM.
    let mut head = bytes;
    if head.starts_with(&[0xEF, 0xBB, 0xBF]) {
        head = &head[3..];
    }
    let trim_start = head
        .iter()
        .position(|b| !b.is_ascii_whitespace())
        .unwrap_or(head.len());
    let sample_end = (trim_start + 32).min(head.len());
    let lower_sample = head[trim_start..sample_end].to_ascii_lowercase();
    for bad in [
        b"<svg".as_slice(),
        b"<?xml".as_slice(),
        b"<!doc".as_slice(),
        b"<html".as_slice(),
        b"<script".as_slice(),
        b"javascript:".as_slice(),
    ] {
        if lower_sample.starts_with(bad) {
            return None;
        }
    }

    if bytes.starts_with(PNG_MAGIC) {
        return Some(("image/png", "png"));
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    if bytes.starts_with(JPEG_MAGIC) {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.starts_with(ICO_MAGIC) {
        return Some(("image/x-icon", "ico"));
    }
    if bytes.starts_with(GIF87_MAGIC) || bytes.starts_with(GIF89_MAGIC) {
        return Some(("image/gif", "gif"));
    }
    None
}

/// Validates both safe raster signature and non-degenerate dimensions (`>= 8x8`).
pub fn is_valid_favicon_raster(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    let (mime, ext) = detect_safe_raster(bytes)?;
    if let Some((w, h)) = raster_dimensions(bytes) {
        if w < 8 || h < 8 {
            return None;
        }
    }
    Some((mime, ext))
}

fn read_u16_le(bytes: &[u8], off: usize) -> Option<u32> {
    let b0 = *bytes.get(off)? as u32;
    let b1 = *bytes.get(off + 1)? as u32;
    Some(b0 | (b1 << 8))
}

fn read_u16_be(bytes: &[u8], off: usize) -> Option<u32> {
    let b0 = *bytes.get(off)? as u32;
    let b1 = *bytes.get(off + 1)? as u32;
    Some((b0 << 8) | b1)
}

fn read_u32_be(bytes: &[u8], off: usize) -> Option<u32> {
    let b0 = *bytes.get(off)? as u32;
    let b1 = *bytes.get(off + 1)? as u32;
    let b2 = *bytes.get(off + 2)? as u32;
    let b3 = *bytes.get(off + 3)? as u32;
    Some((b0 << 24) | (b1 << 16) | (b2 << 8) | b3)
}

/// Extracts nominal `(width, height)` from a validated raster icon without decoding pixels.
pub fn raster_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.starts_with(PNG_MAGIC) {
        let w = read_u32_be(bytes, 16)?;
        let h = read_u32_be(bytes, 20)?;
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.starts_with(ICO_MAGIC) {
        let count = read_u16_le(bytes, 4)?.min(32) as usize;
        let mut best: (u32, u32) = (0, 0);
        for i in 0..count {
            let off = 6 + i * 16;
            let raw_w = *bytes.get(off)? as u32;
            let raw_h = *bytes.get(off + 1)? as u32;
            let w = if raw_w == 0 { 256 } else { raw_w };
            let h = if raw_h == 0 { 256 } else { raw_h };
            if w.max(h) > best.0.max(best.1) {
                best = (w, h);
            }
        }
        return (best.0 > 0 && best.1 > 0).then_some(best);
    }
    if bytes.starts_with(GIF87_MAGIC) || bytes.starts_with(GIF89_MAGIC) {
        let w = read_u16_le(bytes, 6)?;
        let h = read_u16_le(bytes, 8)?;
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.len() >= 30 && bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        let chunk = bytes.get(12..16)?;
        if chunk == b"VP8X" {
            let w = 1
                + ((*bytes.get(24)? as u32)
                    | ((*bytes.get(25)? as u32) << 8)
                    | ((*bytes.get(26)? as u32) << 16));
            let h = 1
                + ((*bytes.get(27)? as u32)
                    | ((*bytes.get(28)? as u32) << 8)
                    | ((*bytes.get(29)? as u32) << 16));
            return (w > 0 && h > 0).then_some((w, h));
        }
        if chunk == b"VP8L" && bytes.get(20) == Some(&0x2F) {
            let b0 = *bytes.get(21)? as u32;
            let b1 = *bytes.get(22)? as u32;
            let b2 = *bytes.get(23)? as u32;
            let b3 = *bytes.get(24)? as u32;
            let bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
            let w = (bits & 0x3FFF) + 1;
            let h = ((bits >> 14) & 0x3FFF) + 1;
            return (w > 0 && h > 0).then_some((w, h));
        }
        if chunk == b"VP8 " && bytes.get(23..26) == Some(&[0x9D, 0x01, 0x2A]) {
            let w = read_u16_le(bytes, 26)? & 0x3FFF;
            let h = read_u16_le(bytes, 28)? & 0x3FFF;
            return (w > 0 && h > 0).then_some((w, h));
        }
    }
    if bytes.starts_with(JPEG_MAGIC) {
        let mut i = 2usize;
        while i + 4 <= bytes.len() {
            if *bytes.get(i)? != 0xFF {
                break;
            }
            while i < bytes.len() && *bytes.get(i)? == 0xFF {
                i += 1;
            }
            let marker = *bytes.get(i)?;
            i += 1;
            if marker == 0xD9 || marker == 0xDA {
                break;
            }
            let seg_len = read_u16_be(bytes, i)? as usize;
            if seg_len < 2 || i + seg_len > bytes.len() {
                break;
            }
            if matches!(marker, 0xC0..=0xC3) {
                let h = read_u16_be(bytes, i + 3)?;
                let w = read_u16_be(bytes, i + 5)?;
                return (w > 0 && h > 0).then_some((w, h));
            }
            i += seg_len;
        }
    }
    None
}

fn unix_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Clone)]
struct IndexEntry {
    ext: &'static str,
    mime: &'static str,
    at: u64,
}

#[derive(Clone)]
struct RamEntry {
    bytes: Vec<u8>,
    mime: &'static str,
    at: u64,
}

struct FaviconCacheInner {
    index: HashMap<String, IndexEntry>,
    ram: HashMap<String, RamEntry>,
    dirty_hosts: HashSet<String>,
    pending_deletes: HashSet<String>,
    index_dirty: bool,
    generation: u64,
    flusher_running: bool,
}

pub struct FaviconCache {
    fav_dir: PathBuf,
    inner: Arc<Mutex<FaviconCacheInner>>,
}

fn atomic_write(path: &Path, data: &[u8]) -> bool {
    let Some(parent) = path.parent() else {
        return false;
    };
    if fs::create_dir_all(parent).is_err() {
        return false;
    }
    let tmp_name = match path.file_name().and_then(|n| n.to_str()) {
        Some(name) => format!("{name}.tmp.{}", std::process::id()),
        None => return false,
    };
    let tmp_path = parent.join(tmp_name);
    if fs::write(&tmp_path, data).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return false;
    }
    if fs::rename(&tmp_path, path).is_err() {
        let _ = fs::remove_file(path);
        if fs::rename(&tmp_path, path).is_err() {
            let _ = fs::remove_file(&tmp_path);
            return false;
        }
    }
    true
}

fn evict_index_lru(inner: &mut FaviconCacheInner) {
    while inner.index.len() > MAX_ENTRIES {
        let oldest = inner
            .index
            .iter()
            .min_by_key(|(_, e)| e.at)
            .map(|(k, e)| (k.clone(), e.ext));
        let Some((host, ext)) = oldest else {
            break;
        };
        inner.index.remove(&host);
        inner.ram.remove(&host);
        inner.dirty_hosts.remove(&host);
        inner
            .pending_deletes
            .insert(format!("{}.{}", safe_filename(&host), ext));
        inner.index_dirty = true;
    }
}

fn evict_ram_lru(ram: &mut HashMap<String, RamEntry>) {
    while ram.len() > MAX_ENTRIES {
        let oldest = ram
            .iter()
            .min_by_key(|(_, e)| e.at)
            .map(|(k, _)| k.clone());
        let Some(host) = oldest else {
            break;
        };
        ram.remove(&host);
    }
}

fn flush_inner(fav_dir: &Path, inner_arc: &Arc<Mutex<FaviconCacheInner>>) {
    let (to_write, to_delete, index_bytes) = {
        let Ok(mut inner) = inner_arc.lock() else {
            return;
        };
        if inner.dirty_hosts.is_empty() && inner.pending_deletes.is_empty() && !inner.index_dirty {
            return;
        }
        let mut writes: Vec<(String, Vec<u8>)> = Vec::new();
        let dirty: Vec<String> = inner.dirty_hosts.drain().collect();
        for host in dirty {
            if let (Some(idx), Some(ram)) = (inner.index.get(&host), inner.ram.get(&host)) {
                let fname = format!("{}.{}", safe_filename(&host), idx.ext);
                writes.push((fname, ram.bytes.clone()));
            }
        }
        let deletes: Vec<String> = inner.pending_deletes.drain().collect();
        let idx_json = if inner.index_dirty {
            let mut entries_map = serde_json::Map::with_capacity(inner.index.len());
            for (h, e) in &inner.index {
                entries_map.insert(
                    h.clone(),
                    json!({
                        "ext": e.ext,
                        "mime": e.mime,
                        "at": e.at
                    }),
                );
            }
            inner.index_dirty = false;
            serde_json::to_vec(&json!({
                "version": INDEX_VERSION,
                "entries": Value::Object(entries_map)
            }))
            .ok()
        } else {
            None
        };
        (writes, deletes, idx_json)
    };

    if !to_write.is_empty() || index_bytes.is_some() {
        let _ = fs::create_dir_all(fav_dir);
    }
    for (fname, bytes) in to_write {
        let path = fav_dir.join(&fname);
        let _ = atomic_write(&path, &bytes);
    }
    for fname in to_delete {
        let path = fav_dir.join(&fname);
        let _ = fs::remove_file(path);
    }
    if let Some(bytes) = index_bytes {
        let idx_path = fav_dir.join("index.json");
        let _ = atomic_write(&idx_path, &bytes);
    }
}

impl FaviconCache {
    pub fn load(data_root: PathBuf) -> Self {
        let fav_dir = data_root.join("Favicons");
        let mut index: HashMap<String, IndexEntry> = HashMap::new();
        let mut version: u64 = 0;

        let idx_path = fav_dir.join("index.json");
        if let Ok(raw) = fs::read_to_string(&idx_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                version = val.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
                if version >= INDEX_VERSION {
                    if let Some(obj) = val.get("entries").and_then(|v| v.as_object()) {
                        for (k, entry) in obj {
                            let host = normalize_host(k);
                            if !is_safe_host(&host) {
                                continue;
                            }
                            let raw_ext = entry.get("ext").and_then(|v| v.as_str()).unwrap_or("");
                            let Some(ext) = canonical_ext(raw_ext) else {
                                continue;
                            };
                            let Some(mime) = is_allowed_ext(ext) else {
                                continue;
                            };
                            let at = entry.get("at").and_then(|v| v.as_u64()).unwrap_or(0);
                            index.insert(host, IndexEntry { ext, mime, at });
                        }
                    }
                }
            }
        }

        // Migrazione pulita cache v1 -> v2: elimina vecchi file pre-fix che potevano contenere
        // il globo predefinito 16x16 di Chromium, poi marca subito index.json come v2.
        let mut migrated = false;
        if version < INDEX_VERSION {
            if let Ok(entries) = fs::read_dir(&fav_dir) {
                for ent in entries.flatten() {
                    let p = ent.path();
                    if p.is_file() {
                        let ext_low = p
                            .extension()
                            .and_then(|e| e.to_str())
                            .map(|s| s.to_ascii_lowercase())
                            .unwrap_or_default();
                        if matches!(
                            ext_low.as_str(),
                            "png" | "webp" | "jpg" | "jpeg" | "ico" | "gif"
                        ) {
                            let _ = fs::remove_file(&p);
                            migrated = true;
                        }
                    }
                }
            }
            if fav_dir.exists() {
                migrated = true;
            }
        }

        let mut inner = FaviconCacheInner {
            index,
            ram: HashMap::new(),
            dirty_hosts: HashSet::new(),
            pending_deletes: HashSet::new(),
            index_dirty: migrated,
            generation: 0,
            flusher_running: false,
        };
        let needs_flush = if inner.index.len() > MAX_ENTRIES {
            evict_index_lru(&mut inner);
            true
        } else {
            migrated
        };

        let cache = Self {
            fav_dir,
            inner: Arc::new(Mutex::new(inner)),
        };
        if needs_flush {
            cache.flush_now();
        }
        cache
    }

    pub fn get(&self, raw_host: &str) -> Option<(Vec<u8>, &'static str)> {
        let host = normalize_host(raw_host);
        if !is_safe_host(&host) {
            return None;
        }
        // Livello 1: alias CDN -> host esatto
        if let Some(alias) = cdn_favicon_alias(&host) {
            if let Some(hit) = self.get_direct(alias) {
                return Some(hit);
            }
        }
        if let Some(hit) = self.get_direct(&host) {
            return Some(hit);
        }
        // Livello 2: risalita automatica al dominio radice (eTLD+1)
        let root = registrable_root(&host);
        if !root.is_empty() && !root.eq_ignore_ascii_case(&host) && is_safe_host(&root) {
            if let Some(hit) = self.get_direct(&root) {
                return Some(hit);
            }
        }
        None
    }

    fn get_direct(&self, host: &str) -> Option<(Vec<u8>, &'static str)> {
        let now = unix_now_ms();
        let disk_candidates: Vec<(String, &'static str, bool, bool)> = {
            let Ok(mut inner) = self.inner.lock() else {
                return None;
            };
            if let Some(hit) = inner.ram.get_mut(host) {
                hit.at = now;
                let out = (hit.bytes.clone(), hit.mime);
                if let Some(idx) = inner.index.get_mut(host) {
                    idx.at = now;
                }
                return Some(out);
            }
            let mut cands = Vec::with_capacity(3);
            let safe_name = safe_filename(host);
            if let Some(idx) = inner.index.get(host) {
                cands.push((format!("{}.{}", safe_name, idx.ext), idx.mime, true, false));
            }
            // Legacy cache fallback for pre-index `<host>.png` files.
            let legacy_name = format!("{}.png", safe_name);
            if !cands.iter().any(|(n, _, _, _)| n == &legacy_name) {
                cands.push((legacy_name, "image/png", false, false));
            }
            // Legacy cache fallback for pre-normalization `www.<host>.png` files.
            if !host.starts_with("www.")
                && host != "localhost"
                && host != "127.0.0.1"
                && host != "[::1]"
            {
                let www_name = format!("www.{}.png", safe_name);
                if !cands.iter().any(|(n, _, _, _)| n == &www_name) {
                    cands.push((www_name, "image/png", false, true));
                }
            }
            cands
        };

        for (fname, _expected_mime, in_index, is_legacy_www) in disk_candidates {
            let path = self.fav_dir.join(&fname);
            let Ok(bytes) = fs::read(&path) else {
                continue;
            };
            let Some((mime, ext)) = is_valid_favicon_raster(&bytes) else {
                let _ = fs::remove_file(&path);
                if in_index {
                    if let Ok(mut inner) = self.inner.lock() {
                        inner.index.remove(host);
                        inner.index_dirty = true;
                        inner.generation = inner.generation.wrapping_add(1);
                    }
                }
                continue;
            };
            let should_spawn = if let Ok(mut inner) = self.inner.lock() {
                inner.ram.insert(
                    host.to_string(),
                    RamEntry {
                        bytes: bytes.clone(),
                        mime,
                        at: now,
                    },
                );
                evict_ram_lru(&mut inner.ram);
                if in_index {
                    if let Some(idx) = inner.index.get_mut(host) {
                        idx.at = now;
                    }
                    false
                } else {
                    inner.index.insert(
                        host.to_string(),
                        IndexEntry { ext, mime, at: now },
                    );
                    if is_legacy_www {
                        inner.dirty_hosts.insert(host.to_string());
                        inner.pending_deletes.insert(fname);
                    }
                    inner.index_dirty = true;
                    inner.generation = inner.generation.wrapping_add(1);
                    evict_index_lru(&mut inner);
                    if inner.flusher_running {
                        false
                    } else {
                        inner.flusher_running = true;
                        true
                    }
                }
            } else {
                false
            };
            if should_spawn {
                self.spawn_flusher();
            }
            return Some((bytes, mime));
        }
        None
    }

    fn spawn_flusher(&self) {
        let fav_dir = self.fav_dir.clone();
        let inner_arc = self.inner.clone();
        std::thread::spawn(move || {
            loop {
                let seen_gen = match inner_arc.lock() {
                    Ok(inner) => inner.generation,
                    Err(_) => return,
                };
                std::thread::sleep(Duration::from_millis(DEBOUNCE_MS));
                let changed = match inner_arc.lock() {
                    Ok(inner) => inner.generation != seen_gen,
                    Err(_) => return,
                };
                if changed {
                    continue;
                }
                flush_inner(&fav_dir, &inner_arc);
                match inner_arc.lock() {
                    Ok(mut inner) => {
                        if inner.dirty_hosts.is_empty()
                            && inner.pending_deletes.is_empty()
                            && !inner.index_dirty
                        {
                            inner.flusher_running = false;
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });
    }

    pub fn put(&self, raw_host: &str, bytes: Vec<u8>) -> Option<&'static str> {
        let host = normalize_host(raw_host);
        if !is_safe_host(&host) {
            return None;
        }
        let (mime, ext) = is_valid_favicon_raster(&bytes)?;
        let now = unix_now_ms();
        let should_spawn = {
            let Ok(mut inner) = self.inner.lock() else {
                return None;
            };
            let keep_existing_mime = if let Some(existing_ram) = inner.ram.get_mut(&host) {
                if existing_ram.bytes == bytes && existing_ram.mime == mime {
                    existing_ram.at = now;
                    Some((mime, true))
                } else {
                    // Non degradare mai un'icona ad alta risoluzione già in cache con una miniatura 16×16.
                    let old_dim = raster_dimensions(&existing_ram.bytes)
                        .map(|(w, h)| w.max(h))
                        .unwrap_or(0);
                    let new_dim = raster_dimensions(&bytes)
                        .map(|(w, h)| w.max(h))
                        .unwrap_or(0);
                    if old_dim >= 32 && new_dim > 0 && new_dim < old_dim {
                        existing_ram.at = now;
                        Some((existing_ram.mime, false))
                    } else {
                        None
                    }
                }
            } else {
                None
            };
            if let Some((kept_mime, require_index)) = keep_existing_mime {
                if let Some(idx) = inner.index.get_mut(&host) {
                    idx.at = now;
                    return Some(kept_mime);
                } else if !require_index {
                    return Some(kept_mime);
                }
            }
            let prev_ext = inner.index.get(&host).map(|p| p.ext);
            if let Some(pe) = prev_ext {
                if pe != ext {
                    inner
                        .pending_deletes
                        .insert(format!("{}.{}", safe_filename(&host), pe));
                }
            }
            inner.index.insert(
                host.clone(),
                IndexEntry { ext, mime, at: now },
            );
            inner.ram.insert(
                host.clone(),
                RamEntry {
                    bytes,
                    mime,
                    at: now,
                },
            );
            inner.dirty_hosts.insert(host);
            inner.index_dirty = true;
            inner.generation = inner.generation.wrapping_add(1);
            evict_index_lru(&mut inner);
            evict_ram_lru(&mut inner.ram);
            if inner.flusher_running {
                false
            } else {
                inner.flusher_running = true;
                true
            }
        };

        if should_spawn {
            self.spawn_flusher();
        }

        Some(mime)
    }

    pub fn flush_now(&self) {
        flush_inner(&self.fav_dir, &self.inner);
    }

    pub fn clear(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.index.clear();
            inner.ram.clear();
            inner.dirty_hosts.clear();
            inner.pending_deletes.clear();
            inner.index_dirty = false;
            inner.generation = inner.generation.wrapping_add(1);
        }
    }
}

#[cfg(target_os = "windows")]
const CHROMIUM_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

#[cfg(target_os = "windows")]
fn fetch_https_raw(url: &str, accept: &str, max_bytes: usize) -> Option<(Vec<u8>, String)> {
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;

    let trimmed = url.trim();
    if trimmed.len() > 2048 || !trimmed.to_ascii_lowercase().starts_with("https://") {
        return None;
    }
    if trimmed.bytes().any(|b| b.is_ascii_control() || b.is_ascii_whitespace()) {
        return None;
    }
    let rest = &trimmed[8..];
    let (authority, path_and_query) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    let authority = authority.split(['?', '#']).next().unwrap_or(authority);
    let authority = authority.rsplit('@').next().unwrap_or(authority);
    let (host, port) = if authority.starts_with('[') {
        let end = authority.find(']')?;
        let h = &authority[..=end];
        let p = authority
            .get(end + 1..)
            .and_then(|s| s.strip_prefix(':'))
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(443);
        (h, p)
    } else if let Some((h, p_str)) = authority.split_once(':') {
        (h, p_str.parse::<u16>().ok()?)
    } else {
        (authority, 443)
    };
    if host.is_empty() || host.len() > 253 {
        return None;
    }
    let path_clean = path_and_query.split('#').next().unwrap_or("/");
    let path_clean = if path_clean.is_empty() { "/" } else { path_clean };

    #[link(name = "winhttp")]
    extern "system" {
        fn WinHttpOpen(
            psz_agent_w: *const u16,
            dw_access_type: u32,
            psz_proxy_w: *const u16,
            psz_proxy_bypass_w: *const u16,
            dw_flags: u32,
        ) -> *mut c_void;
        fn WinHttpSetTimeouts(
            h_internet: *mut c_void,
            n_resolve_timeout: i32,
            n_connect_timeout: i32,
            n_send_timeout: i32,
            n_receive_timeout: i32,
        ) -> i32;
        fn WinHttpConnect(
            h_session: *mut c_void,
            pswz_server_name: *const u16,
            n_server_port: u16,
            dw_reserved: u32,
        ) -> *mut c_void;
        fn WinHttpOpenRequest(
            h_connect: *mut c_void,
            pwsz_verb: *const u16,
            pwsz_object_name: *const u16,
            pwsz_version: *const u16,
            pwsz_referrer: *const u16,
            ppwsz_accept_types: *const *const u16,
            dw_flags: u32,
        ) -> *mut c_void;
        fn WinHttpSendRequest(
            h_request: *mut c_void,
            lpsz_headers: *const u16,
            dw_headers_length: u32,
            lp_optional: *const c_void,
            dw_optional_length: u32,
            dw_total_length: u32,
            dw_context: usize,
        ) -> i32;
        fn WinHttpReceiveResponse(h_request: *mut c_void, lp_reserved: *mut c_void) -> i32;
        fn WinHttpQueryHeaders(
            h_request: *mut c_void,
            dw_info_level: u32,
            pwsz_name: *const u16,
            lp_buffer: *mut c_void,
            lpdw_buffer_length: *mut u32,
            lpdw_index: *mut u32,
        ) -> i32;
        fn WinHttpQueryOption(
            h_internet: *mut c_void,
            dw_option: u32,
            lp_buffer: *mut c_void,
            lpdw_buffer_length: *mut u32,
        ) -> i32;
        fn WinHttpQueryDataAvailable(
            h_request: *mut c_void,
            lpdw_number_of_bytes_available: *mut u32,
        ) -> i32;
        fn WinHttpReadData(
            h_request: *mut c_void,
            lp_buffer: *mut c_void,
            dw_number_of_bytes_to_read: u32,
            lpdw_number_of_bytes_read: *mut u32,
        ) -> i32;
        fn WinHttpCloseHandle(h_internet: *mut c_void) -> i32;
    }

    struct WinHttpHandle(*mut c_void);
    impl Drop for WinHttpHandle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let _ = WinHttpCloseHandle(self.0);
                }
            }
        }
    }

    const WINHTTP_ACCESS_TYPE_DEFAULT_PROXY: u32 = 0;
    const WINHTTP_FLAG_SECURE: u32 = 0x0080_0000;
    const WINHTTP_QUERY_STATUS_CODE: u32 = 19;
    const WINHTTP_QUERY_FLAG_NUMBER: u32 = 0x2000_0000;
    const WINHTTP_OPTION_URL: u32 = 34;

    let wide = |s: &str| -> Vec<u16> { OsStr::new(s).encode_wide().chain(Some(0)).collect() };
    let ua = wide(CHROMIUM_UA);
    let host_w = wide(host);
    let verb_w = wide("GET");
    let path_w = wide(path_clean);
    let headers_str = format!("Accept: {accept}\r\nAccept-Language: it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7\r\n");
    let headers_w = wide(&headers_str);

    let session = WinHttpHandle(unsafe {
        WinHttpOpen(
            ua.as_ptr(),
            WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        )
    });
    if session.0.is_null() {
        return None;
    }
    unsafe {
        let _ = WinHttpSetTimeouts(session.0, 2500, 2500, 2500, 2500);
    }

    let connect = WinHttpHandle(unsafe {
        WinHttpConnect(session.0, host_w.as_ptr(), port, 0)
    });
    if connect.0.is_null() {
        return None;
    }

    let request = WinHttpHandle(unsafe {
        WinHttpOpenRequest(
            connect.0,
            verb_w.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        )
    });
    if request.0.is_null() {
        return None;
    }

    let sent = unsafe {
        WinHttpSendRequest(
            request.0,
            headers_w.as_ptr(),
            (headers_w.len().saturating_sub(1)) as u32,
            std::ptr::null(),
            0,
            0,
            0,
        )
    };
    if sent == 0 {
        return None;
    }
    if unsafe { WinHttpReceiveResponse(request.0, std::ptr::null_mut()) } == 0 {
        return None;
    }

    let mut status_code: u32 = 0;
    let mut status_len: u32 = std::mem::size_of::<u32>() as u32;
    let ok_status = unsafe {
        WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut status_code as *mut u32 as *mut c_void,
            &mut status_len,
            std::ptr::null_mut(),
        )
    };
    if ok_status == 0 || !(200..=299).contains(&status_code) {
        return None;
    }

    // Risolve l'URL finale (dopo eventuali redirect HTTPS) per risolvere href relativi.
    let mut final_url = trimmed.to_string();
    let mut url_buf = vec![0u16; 1024];
    let mut url_bytes = (url_buf.len() * 2) as u32;
    if unsafe {
        WinHttpQueryOption(
            request.0,
            WINHTTP_OPTION_URL,
            url_buf.as_mut_ptr() as *mut c_void,
            &mut url_bytes,
        )
    } != 0
    {
        let chars = (url_bytes as usize / 2).min(url_buf.len());
        let trimmed_w = match url_buf[..chars].iter().position(|&c| c == 0) {
            Some(z) => &url_buf[..z],
            None => &url_buf[..chars],
        };
        let resolved = String::from_utf16_lossy(trimmed_w);
        if resolved.to_ascii_lowercase().starts_with("https://") {
            final_url = resolved;
        }
    }

    let mut out = Vec::with_capacity(8192.min(max_bytes));
    loop {
        let mut avail: u32 = 0;
        if unsafe { WinHttpQueryDataAvailable(request.0, &mut avail) } == 0 {
            break;
        }
        if avail == 0 {
            break;
        }
        let remaining = max_bytes.saturating_sub(out.len());
        if remaining == 0 {
            break;
        }
        let chunk_len = (avail as usize).min(16_384).min(remaining);
        let start = out.len();
        out.resize(start + chunk_len, 0);
        let mut read: u32 = 0;
        if unsafe {
            WinHttpReadData(
                request.0,
                out[start..].as_mut_ptr() as *mut c_void,
                chunk_len as u32,
                &mut read,
            )
        } == 0
        {
            out.truncate(start);
            break;
        }
        out.truncate(start + read as usize);
        if read == 0 {
            break;
        }
    }
    if out.is_empty() {
        return None;
    }
    Some((out, final_url))
}

#[cfg(target_os = "windows")]
pub fn fetch_favicon_https(url: &str) -> Option<Vec<u8>> {
    let (bytes, _) = fetch_https_raw(
        url,
        "image/png,image/webp,image/x-icon,image/jpeg,image/gif,*/*;q=0.5",
        MAX_FAVICON_BYTES,
    )?;
    let _ = is_valid_favicon_raster(&bytes)?;
    Some(bytes)
}

#[cfg(not(target_os = "windows"))]
pub fn fetch_favicon_https(_url: &str) -> Option<Vec<u8>> {
    None
}

fn resolve_https_href(href: &str, base_url: &str) -> Option<String> {
    let clean = href.trim().replace("&amp;", "&");
    if clean.is_empty() || clean.len() > 1500 {
        return None;
    }
    let lower = clean.to_ascii_lowercase();
    if lower.starts_with("javascript:") || lower.starts_with("data:") || lower.starts_with("http://") {
        return None;
    }
    if lower.starts_with("https://") {
        return Some(clean);
    }
    if clean.starts_with("//") {
        return Some(format!("https:{clean}"));
    }
    // Estrae origin (https://host[:port]) e directory base da base_url
    let rest = base_url.strip_prefix("https://").or_else(|| base_url.strip_prefix("HTTPS://"))?;
    let (authority, path_part) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, "/"),
    };
    let authority = authority.split(['?', '#']).next().unwrap_or(authority);
    if authority.is_empty() {
        return None;
    }
    if clean.starts_with('/') {
        return Some(format!("https://{authority}{clean}"));
    }
    let path_only = path_part.split(['?', '#']).next().unwrap_or("/");
    let dir = match path_only.rfind('/') {
        Some(i) => &path_only[..=i],
        None => "/",
    };
    Some(format!("https://{authority}{dir}{clean}"))
}

fn extract_attr(tag_orig: &str, tag_lower: &str, name: &str) -> Option<String> {
    let bytes = tag_lower.as_bytes();
    let nbytes = name.as_bytes();
    let mut pos = 0usize;
    while pos + nbytes.len() < bytes.len() {
        let found = tag_lower[pos..].find(name)?;
        let idx = pos + found;
        let before_ok = idx == 0 || bytes[idx - 1].is_ascii_whitespace() || bytes[idx - 1] == b'<';
        let after = idx + nbytes.len();
        pos = after;
        if !before_ok {
            continue;
        }
        let mut i = after;
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            continue;
        }
        i += 1;
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            return None;
        }
        let q = bytes[i];
        if q == b'"' || q == b'\'' {
            let start = i + 1;
            let rel_end = tag_orig.get(start..)?.find(q as char)?;
            return Some(tag_orig[start..start + rel_end].trim().to_string());
        }
        let start = i;
        let mut end = start;
        while end < bytes.len()
            && !bytes[end].is_ascii_whitespace()
            && bytes[end] != b'>'
            && bytes[end] != b'/'
        {
            end += 1;
        }
        return tag_orig.get(start..end).map(|s| s.trim().to_string());
    }
    None
}

pub fn extract_html_icon_urls(html: &[u8], base_url: &str) -> Vec<String> {
    let slice_len = html.len().min(96 * 1024);
    let text = String::from_utf8_lossy(&html[..slice_len]);
    let lower = text.to_ascii_lowercase();
    let head_limit = lower.find("</head>").unwrap_or(lower.len());
    let scan_orig = &text[..head_limit];
    let scan_lower = &lower[..head_limit];

    let mut ranked: Vec<(u8, String)> = Vec::new();
    let mut cursor = 0usize;
    while let Some(rel_start) = scan_lower[cursor..].find("<link") {
        let start = cursor + rel_start;
        let after_kw = start + 5;
        let next_b = scan_lower.as_bytes().get(after_kw).copied().unwrap_or(b' ');
        cursor = after_kw;
        if !next_b.is_ascii_whitespace() && next_b != b'>' && next_b != b'/' {
            continue;
        }
        let Some(rel_end) = scan_lower[start..].find('>') else {
            break;
        };
        let end = start + rel_end + 1;
        cursor = end;
        if end - start > 2048 {
            continue;
        }
        let tag_orig = &scan_orig[start..end];
        let tag_lower = &scan_lower[start..end];
        let Some(rel_val) = extract_attr(tag_orig, tag_lower, "rel") else {
            continue;
        };
        let rel_l = rel_val.to_ascii_lowercase();
        let tokens: Vec<&str> = rel_l.split_ascii_whitespace().collect();
        let is_std_icon = tokens.iter().any(|&t| t == "icon");
        let is_apple_icon = tokens
            .iter()
            .any(|&t| t == "apple-touch-icon" || t == "apple-touch-icon-precomposed" || t == "fluid-icon");
        if !is_std_icon && !is_apple_icon {
            continue;
        }
        if let Some(mime_t) = extract_attr(tag_orig, tag_lower, "type") {
            if mime_t.to_ascii_lowercase().contains("svg") {
                continue;
            }
        }
        let Some(href) = extract_attr(tag_orig, tag_lower, "href") else {
            continue;
        };
        let href_l = href.to_ascii_lowercase();
        let path_part = href_l.split(['?', '#']).next().unwrap_or(&href_l);
        if path_part.ends_with(".svg") {
            continue;
        }
        let Some(resolved) = resolve_https_href(&href, base_url) else {
            continue;
        };
        // Priorità: 0 = icon png/webp, 1 = icon ico/altro, 2 = apple-touch-icon
        let prio = if is_std_icon && (path_part.ends_with(".png") || path_part.ends_with(".webp")) {
            0
        } else if is_std_icon {
            1
        } else {
            2
        };
        if !ranked.iter().any(|(_, u)| u == &resolved) {
            ranked.push((prio, resolved));
        }
        if ranked.len() >= 12 {
            break;
        }
    }
    ranked.sort_by_key(|(p, _)| *p);
    ranked.into_iter().map(|(_, u)| u).collect()
}

#[cfg(target_os = "windows")]
fn fetch_icon_from_html_page(page_url: &str, max_tries: usize) -> Option<Vec<u8>> {
    let (html, final_url) = fetch_https_raw(
        page_url,
        "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        96 * 1024,
    )?;
    let urls = extract_html_icon_urls(&html, &final_url);
    for icon_url in urls.into_iter().take(max_tries) {
        if let Some(bytes) = fetch_favicon_https(&icon_url) {
            return Some(bytes);
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn fetch_external_favicon_fallback(target_domain: &str) -> Option<Vec<u8>> {
    let target = normalize_host(target_domain);
    if !is_safe_host(&target) || is_local_or_private_host(&target) {
        return None;
    }
    // Livello 4a: Google s2 favicons (sz=64). Scarta il globo default 16x16 richiedendo w > 16 || h > 16.
    let g_url = format!("https://www.google.com/s2/favicons?domain={target}&sz=64");
    if let Some((bytes, _)) = fetch_https_raw(
        &g_url,
        "image/png,image/webp,image/x-icon,image/jpeg,image/gif,*/*;q=0.5",
        MAX_FAVICON_BYTES,
    ) {
        if is_valid_favicon_raster(&bytes).is_some() {
            if let Some((w, h)) = raster_dimensions(&bytes) {
                if w > 16 || h > 16 {
                    return Some(bytes);
                }
            }
        }
    }
    // Livello 4b: DuckDuckGo ip3 fallback.
    let ddg_url = format!("https://icons.duckduckgo.com/ip3/{target}.ico");
    if let Some((bytes, _)) = fetch_https_raw(
        &ddg_url,
        "image/x-icon,image/png,image/webp,image/jpeg,image/gif,*/*;q=0.5",
        MAX_FAVICON_BYTES,
    ) {
        if is_valid_favicon_raster(&bytes).is_some() {
            return Some(bytes);
        }
    }
    None
}

#[cfg(target_os = "windows")]
pub fn fetch_favicon_with_html_fallback(
    page_url: &str,
    host: &str,
    favicon_uri: &str,
    root_domain: &str,
) -> Option<(Vec<u8>, bool)> {
    // Livello 1: alias CDN (es. raw.githubusercontent.com -> github.com)
    let alias_opt = cdn_favicon_alias(host);
    if let Some(alias) = alias_opt {
        for url in [
            format!("https://{alias}/favicon.ico"),
            format!("https://www.{alias}/favicon.ico"),
        ] {
            if let Some(bytes) = fetch_favicon_https(&url) {
                return Some((bytes, true));
            }
        }
        if let Some(bytes) = fetch_icon_from_html_page(&format!("https://{alias}/"), 3) {
            return Some((bytes, true));
        }
    }
    // Livello 1b: URI favicon nativa riportata dal browser
    let uri_trim = favicon_uri.trim();
    if uri_trim.to_ascii_lowercase().starts_with("https://") {
        if let Some(bytes) = fetch_favicon_https(uri_trim) {
            return Some((bytes, false));
        }
    }
    // Livello 1c: /favicon.ico su host esatto e variante www.<host>
    for url in [
        format!("https://{host}/favicon.ico"),
        format!("https://www.{host}/favicon.ico"),
    ] {
        if let Some(bytes) = fetch_favicon_https(&url) {
            return Some((bytes, false));
        }
    }
    // Livello 3: parsing HTML <link rel="icon"> / apple-touch-icon
    let html_target = if page_url.to_ascii_lowercase().starts_with("https://") {
        page_url.to_string()
    } else {
        format!("https://{host}/")
    };
    if let Some(bytes) = fetch_icon_from_html_page(&html_target, 4) {
        return Some((bytes, false));
    }
    let www_home = format!("https://www.{host}/");
    if !html_target.eq_ignore_ascii_case(&www_home) {
        if let Some(bytes) = fetch_icon_from_html_page(&www_home, 3) {
            return Some((bytes, false));
        }
    }
    // Livello 2: risalita automatica al dominio radice (eTLD+1) + www.<eTLD+1>
    let computed_root = if !root_domain.is_empty() {
        root_domain.to_string()
    } else {
        registrable_root(host)
    };
    if !computed_root.is_empty() && !computed_root.eq_ignore_ascii_case(host) {
        for url in [
            format!("https://{computed_root}/favicon.ico"),
            format!("https://www.{computed_root}/favicon.ico"),
        ] {
            if let Some(bytes) = fetch_favicon_https(&url) {
                return Some((bytes, true));
            }
        }
        if let Some(bytes) = fetch_icon_from_html_page(&format!("https://{computed_root}/"), 3) {
            return Some((bytes, true));
        }
        if let Some(bytes) = fetch_icon_from_html_page(&format!("https://www.{computed_root}/"), 3)
        {
            return Some((bytes, true));
        }
    }
    // Livello 4: fallback esterno sicuro salvato in cache locale v2 (mai per host locali/privati)
    let ext_target = alias_opt.unwrap_or(if !computed_root.is_empty() {
        computed_root.as_str()
    } else {
        host
    });
    if let Some(bytes) = fetch_external_favicon_fallback(ext_target) {
        return Some((bytes, true));
    }
    None
}

#[cfg(not(target_os = "windows"))]
pub fn fetch_favicon_with_html_fallback(
    _page_url: &str,
    _host: &str,
    _favicon_uri: &str,
    _root_domain: &str,
) -> Option<(Vec<u8>, bool)> {
    None
}
