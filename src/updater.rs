//! Sistema di aggiornamento integrato in KASE (nessun launcher separato).
//! Supporta GitHub Releases (`utente/repo` o URL API) con verifica SHA-256 obbligatoria.
//! Usa `curl.exe` di sistema (Windows 10/11) solo su HTTPS.

use std::fs;
use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;

use serde_json::{json, Value};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_GITHUB_OWNER: &str = "svogliatq";
const DEFAULT_GITHUB_REPO: &str = "kase";
pub const ALLOWED_RELEASE_PREFIX: &str = "https://github.com/svogliatq/kase/releases/download/";
pub const OFFICIAL_RELEASES_PAGE: &str = "https://github.com/svogliatq/kase/releases/latest";
const MIN_BINARY_BYTES: u64 = 1024;

#[derive(Clone, Debug)]
pub struct StagedUpdate {
    pub version: String,
    pub staged_exe: PathBuf,
    pub stage_dir: PathBuf,
    pub release_url: String,
}

fn test_loopback_base() -> Option<String> {
    let raw = std::env::var("KASE_TEST_UPDATE_URL").ok()?;
    let trimmed = raw.trim();
    if trimmed.starts_with("http://127.0.0.1:")
        && !trimmed
            .bytes()
            .any(|b| b.is_ascii_whitespace() || b.is_ascii_control() || b == b'"' || b == b'\'')
    {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn is_test_mock_enabled() -> bool {
    test_loopback_base().is_some()
}

pub fn is_allowed_release_url(url: &str) -> bool {
    let clean = !url
        .bytes()
        .any(|b| b.is_ascii_whitespace() || b.is_ascii_control() || b == b'"' || b == b'\'');
    if !clean {
        return false;
    }
    if url.starts_with(ALLOWED_RELEASE_PREFIX) {
        return true;
    }
    if let Some(base) = test_loopback_base() {
        let origin = base
            .split('/')
            .take(3)
            .collect::<Vec<_>>()
            .join("/");
        if !origin.is_empty() && url.starts_with(&format!("{origin}/")) {
            return true;
        }
    }
    false
}

pub fn is_exe_dir_writable() -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let Some(dir) = exe.parent() else {
        return false;
    };
    let probe = dir.join(format!(".kase_write_probe_{}", std::process::id()));
    if fs::write(&probe, b"ok").is_ok() {
        let _ = fs::remove_file(&probe);
        true
    } else {
        false
    }
}

/// Rimuove silenziosamente residui `KASE.exe.old` e staging scaduti all'avvio successivo.
pub fn cleanup_old_update_artifacts(data_root: &Path) {
    if let Ok(exe) = std::env::current_exe() {
        let mut old_os = exe.as_os_str().to_os_string();
        old_os.push(".old");
        let old_path = PathBuf::from(old_os);
        if old_path.is_file() {
            let _ = fs::remove_file(&old_path);
        }
    }
    let stage_dir = data_root.join("update_stage");
    if stage_dir.is_dir() {
        let _ = fs::remove_dir_all(&stage_dir);
    }
    let legacy_stage = std::env::temp_dir().join("kase_update_stage");
    if legacy_stage.is_dir() {
        let _ = fs::remove_dir_all(&legacy_stage);
    }
}

pub fn is_valid_sha256(s: &str) -> bool {
    let clean = s.trim();
    clean.len() == 64 && clean.bytes().all(|b| b.is_ascii_hexdigit())
}

fn extract_sha256_hex(text: &str) -> String {
    let lower = text.to_ascii_lowercase();
    for marker in ["sha-256", "sha256"] {
        let mut offset = 0usize;
        while let Some(rel) = lower[offset..].find(marker) {
            let start = offset + rel + marker.len();
            let rest = &text[start..];
            let mut run = String::with_capacity(64);
            for ch in rest.chars().take(160) {
                if ch.is_ascii_hexdigit() {
                    run.push(ch.to_ascii_lowercase());
                    if run.len() == 64 {
                        return run;
                    }
                } else if !run.is_empty() {
                    break;
                }
            }
            offset = start;
        }
    }
    String::new()
}

fn extract_entry_from_atom(xml: &str) -> Option<&str> {
    let entry_start = xml.find("<entry>")?;
    let entry = &xml[entry_start..];
    let entry_end = entry.find("</entry>").unwrap_or(entry.len());
    Some(&entry[..entry_end])
}

fn extract_tag_from_atom_entry(slice: &str) -> Option<String> {
    if let Some(pos) = slice.find("/releases/tag/") {
        let rest = &slice[pos + "/releases/tag/".len()..];
        let tag: String = rest
            .chars()
            .take_while(|c| !matches!(c, '"' | '\'' | '<' | '&' | '?' | '#'))
            .collect();
        if !tag.is_empty() {
            return Some(tag);
        }
    }
    None
}

fn check_atom_fallback(owner: &str, repo: &str, ua: &str) -> Option<Value> {
    let atom_url = format!("https://github.com/{owner}/{repo}/releases.atom");
    let out = Command::new("curl.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--fail",
            "--silent",
            "--location",
            "--proto",
            "=https",
            "--max-time",
            "15",
            "-H",
            ua,
            &atom_url,
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let xml = String::from_utf8_lossy(&out.stdout);
    let entry = extract_entry_from_atom(&xml)?;
    let tag = extract_tag_from_atom_entry(entry)?;
    let remote_ver = tag.trim_start_matches(['v', 'V']).to_string();
    if remote_ver.is_empty() {
        return None;
    }
    if !is_newer(&remote_ver, CURRENT_VERSION) {
        return Some(json!({
            "op": "update-info",
            "status": "up-to-date",
            "current": CURRENT_VERSION,
            "version": remote_ver
        }));
    }
    let dl_url = format!(
        "https://github.com/{owner}/{repo}/releases/download/{tag}/KASE-{tag}-win64.zip"
    );
    let sha256 = extract_sha256_hex(entry);
    if !is_allowed_release_url(&dl_url) || !is_valid_sha256(&sha256) {
        return Some(json!({
            "op": "update-info",
            "status": "error",
            "message": "Aggiornamento rilevato ma privo di checksum SHA-256 verificabile.",
            "current": CURRENT_VERSION,
            "version": remote_ver
        }));
    }
    Some(json!({
        "op": "update-info",
        "status": "available",
        "current": CURRENT_VERSION,
        "version": remote_ver,
        "url": dl_url,
        "sha256": sha256,
        "notes": ""
    }))
}

fn parse_semver(v: &str) -> Option<(u32, u32, u32)> {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let core = clean.split('-').next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

fn is_newer(remote: &str, current: &str) -> bool {
    match (parse_semver(remote), parse_semver(current)) {
        (Some(r), Some(c)) => r > c,
        _ => false,
    }
}

pub fn check_for_updates() -> Value {
    let mock_url = test_loopback_base();
    let url = mock_url.clone().unwrap_or_else(|| {
        format!(
            "https://api.github.com/repos/{DEFAULT_GITHUB_OWNER}/{DEFAULT_GITHUB_REPO}/releases/latest"
        )
    });
    let proto_arg = if mock_url.is_some() {
        "=http,https"
    } else {
        "=https"
    };

    let ua = format!("User-Agent: KASE-Browser/{CURRENT_VERSION}");
    let output = Command::new("curl.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--proto",
            proto_arg,
            "--max-time",
            "15",
            "-H",
            &ua,
            "-H",
            "Accept: application/vnd.github+json, application/json",
            &url,
        ])
        .output();

    let Ok(out) = output else {
        return json!({
            "op": "update-info",
            "status": "error",
            "message": "Impossibile eseguire il controllo di rete.",
            "current": CURRENT_VERSION
        });
    };

    if !out.status.success() {
        if mock_url.is_none() {
            if let Some(fallback) =
                check_atom_fallback(DEFAULT_GITHUB_OWNER, DEFAULT_GITHUB_REPO, &ua)
            {
                return fallback;
            }
        }
        return json!({
            "op": "update-info",
            "status": "error",
            "message": "Nessun aggiornamento raggiungibile al momento.",
            "current": CURRENT_VERSION
        });
    }

    let Ok(data) = serde_json::from_slice::<Value>(&out.stdout) else {
        return json!({
            "op": "update-info",
            "status": "error",
            "message": "Risposta aggiornamenti non valida.",
            "current": CURRENT_VERSION
        });
    };

    // Supporta sia GitHub Releases API che manifest JSON semplice (`version`, `url`, `sha256`, `notes`).
    let remote_ver = data
        .get("tag_name")
        .or_else(|| data.get("version"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim_start_matches(['v', 'V'])
        .to_string();

    if remote_ver.is_empty() {
        return json!({
            "op": "update-info",
            "status": "error",
            "message": "Numero di versione assente nella sorgente.",
            "current": CURRENT_VERSION
        });
    }

    let notes = data
        .get("body")
        .or_else(|| data.get("notes"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .chars()
        .take(500)
        .collect::<String>();

    let mut download_url = String::new();
    let mut sha256 = data
        .get("sha256")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();

    // Controlla PRIMA `assets` (GitHub Releases API ha sempre un campo `url` top-level che punta al JSON API!).
    if let Some(assets) = data.get("assets").and_then(|v| v.as_array()) {
        for asset in assets {
            let name = asset
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let dl = asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if !is_allowed_release_url(dl) {
                continue;
            }
            if name.ends_with(".zip") || name.ends_with(".exe") {
                download_url = dl.to_string();
                if let Some(dig) = asset.get("digest").and_then(|v| v.as_str()) {
                    if let Some(hex) = dig.strip_prefix("sha256:") {
                        sha256 = hex.trim().to_ascii_lowercase();
                    }
                }
                break;
            }
        }
    } else if let Some(u) = data
        .get("url")
        .and_then(|v| v.as_str())
        .filter(|s| is_allowed_release_url(s))
    {
        download_url = u.to_string();
    }

    if !is_newer(&remote_ver, CURRENT_VERSION) {
        return json!({
            "op": "update-info",
            "status": "up-to-date",
            "current": CURRENT_VERSION,
            "version": remote_ver
        });
    }

    if !is_valid_sha256(&sha256) {
        let full_notes = data
            .get("body")
            .or_else(|| data.get("notes"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let fallback_hex = extract_sha256_hex(full_notes);
        if is_valid_sha256(&fallback_hex) {
            sha256 = fallback_hex;
        }
    }

    if !is_allowed_release_url(&download_url) || !is_valid_sha256(&sha256) {
        return json!({
            "op": "update-info",
            "status": "error",
            "message": "Aggiornamento rilevato ma privo di URL ufficiale o checksum SHA-256 verificabile.",
            "current": CURRENT_VERSION,
            "version": remote_ver
        });
    }

    json!({
        "op": "update-info",
        "status": "available",
        "current": CURRENT_VERSION,
        "version": remote_ver,
        "url": download_url,
        "sha256": sha256,
        "notes": notes
    })
}

fn has_pe_mz_header(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if meta.len() < MIN_BINARY_BYTES {
        return false;
    }
    let mut magic = [0u8; 2];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut magic))
        .map(|()| &magic == b"MZ")
        .unwrap_or(false)
}

fn find_exe_recursive(dir: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    let mut subdirs = Vec::new();
    for ent in entries.flatten() {
        let p = ent.path();
        if p.is_file() {
            if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                if name.eq_ignore_ascii_case("KASE.exe") {
                    return Some(p);
                }
            }
        } else if p.is_dir() {
            subdirs.push(p);
        }
    }
    for sub in subdirs {
        if let Some(found) = find_exe_recursive(&sub) {
            return Some(found);
        }
    }
    None
}

/// Scarica l'aggiornamento in staging, verifica header PE/ZIP + SHA-256 ed estrae `KASE.exe.staged`
/// SENZA chiudere né riavviare il browser.
pub fn stage_update(
    data_root: &Path,
    version: &str,
    download_url: &str,
    expected_sha256: &str,
) -> Result<StagedUpdate, String> {
    if !is_allowed_release_url(download_url) {
        return Err(
            "URL di download non consentito: ammesso solo il repository ufficiale KASE."
                .to_string(),
        );
    }
    let expected_sha = expected_sha256.trim().to_ascii_lowercase();
    if !is_valid_sha256(&expected_sha) {
        return Err("Checksum SHA-256 mancante o non valido: aggiornamento rifiutato.".to_string());
    }

    let stage_dir = data_root.join("update_stage");
    let _ = fs::remove_dir_all(&stage_dir);
    fs::create_dir_all(&stage_dir).map_err(|e| e.to_string())?;

    let is_zip = download_url
        .split('?')
        .next()
        .unwrap_or(download_url)
        .to_ascii_lowercase()
        .ends_with(".zip");
    let pkg_path = stage_dir.join(if is_zip {
        "kase_update.zip"
    } else {
        "KASE.exe.download"
    });
    let proto_arg = if is_test_mock_enabled() && download_url.starts_with("http://127.0.0.1:") {
        "=http,https"
    } else {
        "=https"
    };

    let status = Command::new("curl.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--proto",
            proto_arg,
            "--max-time",
            "120",
            "-o",
        ])
        .arg(&pkg_path)
        .arg(download_url)
        .status()
        .map_err(|e| e.to_string())?;

    if !status.success() || !pkg_path.is_file() {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err("Download dell'aggiornamento non riuscito.".to_string());
    }

    let meta_len = fs::metadata(&pkg_path).map(|m| m.len()).unwrap_or(0);
    let mut magic = [0u8; 4];
    let n = fs::File::open(&pkg_path)
        .and_then(|mut f| f.read(&mut magic))
        .map_err(|e| e.to_string())?;
    let valid_magic = if is_zip {
        meta_len >= 64 && n >= 4 && &magic[0..2] == b"PK"
    } else {
        meta_len >= MIN_BINARY_BYTES && n >= 2 && &magic[0..2] == b"MZ"
    };
    if !valid_magic {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err("Il file scaricato non è un pacchetto KASE valido.".to_string());
    }

    if let Err(e) = verify_sha256(&pkg_path, &expected_sha) {
        let _ = fs::remove_dir_all(&stage_dir);
        return Err(e);
    }

    let staged_exe = stage_dir.join("KASE.exe.staged");
    if is_zip {
        let extract_dir = stage_dir.join("extracted");
        let _ = fs::create_dir_all(&extract_dir);
        let exp = Command::new("powershell.exe")
            .creation_flags(CREATE_NO_WINDOW)
            .env("KASE_ZIP_SRC", &pkg_path)
            .env("KASE_ZIP_DST", &extract_dir)
            .args([
                "-NoProfile",
                "-Command",
                "Expand-Archive -LiteralPath $env:KASE_ZIP_SRC -DestinationPath $env:KASE_ZIP_DST -Force -ErrorAction Stop",
            ])
            .status()
            .map_err(|e| e.to_string())?;
        if !exp.success() {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err("Estrazione del pacchetto aggiornamento non riuscita.".to_string());
        }
        let Some(found_exe) = find_exe_recursive(&extract_dir) else {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err("Eseguibile KASE.exe non trovato nel pacchetto.".to_string());
        };
        if !has_pe_mz_header(&found_exe) {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err("Eseguibile estratto non valido (header PE MZ assente).".to_string());
        }
        fs::copy(&found_exe, &staged_exe).map_err(|e| e.to_string())?;
        let _ = fs::remove_dir_all(&extract_dir);
        let _ = fs::remove_file(&pkg_path);
    } else {
        if !has_pe_mz_header(&pkg_path) {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err("Eseguibile scaricato non valido (header PE MZ assente).".to_string());
        }
        fs::rename(&pkg_path, &staged_exe)
            .or_else(|_| fs::copy(&pkg_path, &staged_exe).map(|_| ()))
            .map_err(|e| e.to_string())?;
    }

    Ok(StagedUpdate {
        version: version.to_string(),
        staged_exe,
        stage_dir,
        release_url: OFFICIAL_RELEASES_PAGE.to_string(),
    })
}

/// Applica un aggiornamento già verificato in staging eseguendo lo swap sicuro
/// (`KASE.exe` -> `KASE.exe.old`, `KASE.exe.staged` -> `KASE.exe`).
/// Se `relaunch == true` riavvia subito il nuovo `KASE.exe`, altrimenti completa lo swap in silenzio alla chiusura.
pub fn apply_staged_update(staged: &StagedUpdate, relaunch: bool) -> Result<(), String> {
    if !has_pe_mz_header(&staged.staged_exe) {
        return Err("Binario in staging mancante o non valido.".to_string());
    }
    if !is_exe_dir_writable() {
        return Err("La cartella dell'applicazione non è scrivibile.".to_string());
    }
    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let app_dir = current_exe
        .parent()
        .ok_or_else(|| "Cartella applicazione non valida.".to_string())?
        .to_path_buf();
    let mut old_os = current_exe.as_os_str().to_os_string();
    old_os.push(".old");
    let old_exe = PathBuf::from(old_os);

    let pid = std::process::id();
    let script_path = staged.stage_dir.join("apply_staged_swap.ps1");
    let esc = |p: &Path| p.display().to_string().replace('\'', "''");
    let stage_s = esc(&staged.stage_dir);
    let staged_exe_s = esc(&staged.staged_exe);
    let exe_s = esc(&current_exe);
    let old_s = esc(&old_exe);
    let dir_s = esc(&app_dir);
    let relaunch_line = if relaunch {
        "Start-Process -FilePath $dstExe -WorkingDirectory $dstDir\n"
    } else {
        ""
    };

    let script = format!(
        "$pidToWait = {pid}\n\
         $waited = 0\n\
         while ((Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) -and $waited -lt 160) {{ Start-Sleep -Milliseconds 150; $waited++ }}\n\
         $dstDir = '{dir_s}'\n\
         $dstExe = '{exe_s}'\n\
         $oldExe = '{old_s}'\n\
         $newExe = '{staged_exe_s}'\n\
         $stageDir = '{stage_s}'\n\
         $swapped = $false\n\
         for ($i = 0; $i -lt 30; $i++) {{\n\
           try {{\n\
             if (Test-Path -LiteralPath $oldExe) {{ Remove-Item -LiteralPath $oldExe -Force -ErrorAction SilentlyContinue }}\n\
             if (Test-Path -LiteralPath $dstExe) {{ Move-Item -LiteralPath $dstExe -Destination $oldExe -Force -ErrorAction Stop }}\n\
             Move-Item -LiteralPath $newExe -Destination $dstExe -Force -ErrorAction Stop\n\
             $swapped = $true\n\
             break\n\
           }} catch {{\n\
             if ((-not (Test-Path -LiteralPath $dstExe)) -and (Test-Path -LiteralPath $oldExe)) {{\n\
               try {{ Move-Item -LiteralPath $oldExe -Destination $dstExe -Force -ErrorAction SilentlyContinue }} catch {{}}\n\
             }}\n\
             Start-Sleep -Milliseconds 250\n\
           }}\n\
         }}\n\
         if ($swapped) {{\n\
           {relaunch_line}\
           try {{ Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue }} catch {{}}\n\
         }}\n"
    );

    fs::write(&script_path, script).map_err(|e| e.to_string())?;

    Command::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW | CREATE_BREAKAWAY_FROM_JOB)
        .args([
            "-NoProfile",
            "-WindowStyle",
            "Hidden",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&script_path)
        .spawn()
        .map_err(|e| format!("Impossibile avviare il processo di swap aggiornamento: {e}"))?;

    Ok(())
}

/// Flusso manuale diretto: scarica in staging e riavvia subito.
pub fn download_and_schedule_update(
    data_root: &Path,
    version: &str,
    download_url: &str,
    expected_sha256: &str,
) -> Result<(), String> {
    let staged = stage_update(data_root, version, download_url, expected_sha256)?;
    apply_staged_update(&staged, true)
}

fn verify_sha256(path: &Path, expected: &str) -> Result<(), String> {
    let out = Command::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .env("KASE_HASH_TARGET", path)
        .args([
            "-NoProfile",
            "-Command",
            "(Get-FileHash -Algorithm SHA256 -LiteralPath $env:KASE_HASH_TARGET).Hash.ToLowerInvariant()",
        ])
        .output()
        .map_err(|e| e.to_string())?;

    let actual = String::from_utf8_lossy(&out.stdout).trim().to_ascii_lowercase();
    if actual != expected.to_ascii_lowercase() {
        return Err("Verifica integrità SHA-256 fallita: aggiornamento annullato.".to_string());
    }
    Ok(())
}
