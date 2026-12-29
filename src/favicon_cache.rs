use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const MAX_FAVICON_BYTES: usize = 256 * 1024;
const MAX_ENTRIES: usize = 300;
const DEBOUNCE_MS: u64 = 1200;
const INDEX_VERSION: u64 = 1;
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

        let idx_path = fav_dir.join("index.json");
        if let Ok(raw) = fs::read_to_string(&idx_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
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

        let mut inner = FaviconCacheInner {
            index,
            ram: HashMap::new(),
            dirty_hosts: HashSet::new(),
            pending_deletes: HashSet::new(),
            index_dirty: false,
            generation: 0,
            flusher_running: false,
        };
        let needs_flush = if inner.index.len() > MAX_ENTRIES {
            evict_index_lru(&mut inner);
            true
        } else {
            false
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
        let now = unix_now_ms();
        let disk_candidates: Vec<(String, &'static str, bool, bool)> = {
            let Ok(mut inner) = self.inner.lock() else {
                return None;
            };
            if let Some(hit) = inner.ram.get_mut(&host) {
                hit.at = now;
                let out = (hit.bytes.clone(), hit.mime);
                if let Some(idx) = inner.index.get_mut(&host) {
                    idx.at = now;
                }
                return Some(out);
            }
            let mut cands = Vec::with_capacity(3);
            let safe_name = safe_filename(&host);
            if let Some(idx) = inner.index.get(&host) {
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
            let Some((mime, ext)) = detect_safe_raster(&bytes) else {
                let _ = fs::remove_file(&path);
                continue;
            };
            let should_spawn = if let Ok(mut inner) = self.inner.lock() {
                inner.ram.insert(
                    host.clone(),
                    RamEntry {
                        bytes: bytes.clone(),
                        mime,
                        at: now,
                    },
                );
                evict_ram_lru(&mut inner.ram);
                if in_index {
                    if let Some(idx) = inner.index.get_mut(&host) {
                        idx.at = now;
                    }
                    false
                } else {
                    inner.index.insert(
                        host.clone(),
                        IndexEntry { ext, mime, at: now },
                    );
                    if is_legacy_www {
                        inner.dirty_hosts.insert(host.clone());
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
        let (mime, ext) = detect_safe_raster(&bytes)?;
        let now = unix_now_ms();
        let should_spawn = {
            let Ok(mut inner) = self.inner.lock() else {
                return None;
            };
            if let Some(existing_ram) = inner.ram.get_mut(&host) {
                if existing_ram.bytes == bytes && existing_ram.mime == mime {
                    existing_ram.at = now;
                    if let Some(idx) = inner.index.get_mut(&host) {
                        idx.at = now;
                        return Some(mime);
                    }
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
