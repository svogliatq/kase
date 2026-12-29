//! Sistema di aggiornamento integrato in KASE (nessun launcher separato).
//! Supporta GitHub Releases (`utente/repo` o URL API) con verifica SHA-256 obbligatoria.
//! Usa `curl.exe` di sistema (Windows 10/11) solo su HTTPS.

use std::fs;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;

use serde_json::{json, Value};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_GITHUB_OWNER: &str = "svogliatq";
const DEFAULT_GITHUB_REPO: &str = "kase";
pub const ALLOWED_RELEASE_PREFIX: &str = "https://github.com/svogliatq/kase/releases/download/";

pub fn is_allowed_release_url(url: &str) -> bool {
    url.starts_with(ALLOWED_RELEASE_PREFIX)
        && !url
            .bytes()
            .any(|b| b.is_ascii_whitespace() || b.is_ascii_control() || b == b'"' || b == b'\'')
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
    let url = format!(
        "https://api.github.com/repos/{DEFAULT_GITHUB_OWNER}/{DEFAULT_GITHUB_REPO}/releases/latest"
    );

    let ua = format!("User-Agent: KASE-Browser/{CURRENT_VERSION}");
    let output = Command::new("curl.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--proto",
            "=https",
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
        if let Some(fallback) = check_atom_fallback(DEFAULT_GITHUB_OWNER, DEFAULT_GITHUB_REPO, &ua) {
            return fallback;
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

/// Scarica l'aggiornamento HTTPS ufficiale, verifica lo SHA-256 obbligatorio e prepara lo script di sostituzione + riavvio.
pub fn download_and_schedule_update(download_url: &str, expected_sha256: &str) -> Result<(), String> {
    if !is_allowed_release_url(download_url) {
        return Err("URL di download non consentito: ammesso solo il repository ufficiale KASE.".to_string());
    }
    let expected_sha = expected_sha256.trim().to_ascii_lowercase();
    if !is_valid_sha256(&expected_sha) {
        return Err("Checksum SHA-256 mancante o non valido: aggiornamento rifiutato.".to_string());
    }
    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let app_dir = current_exe
        .parent()
        .ok_or_else(|| "Cartella applicazione non valida.".to_string())?
        .to_path_buf();

    let stage_dir = std::env::temp_dir().join("kase_update_stage");
    let _ = fs::remove_dir_all(&stage_dir);
    fs::create_dir_all(&stage_dir).map_err(|e| e.to_string())?;

    let is_zip = download_url
        .split('?')
        .next()
        .unwrap_or(download_url)
        .to_ascii_lowercase()
        .ends_with(".zip");
    let pkg_path = stage_dir.join(if is_zip { "kase_update.zip" } else { "KASE.exe" });

    let status = Command::new("curl.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--proto",
            "=https",
            "--max-time",
            "120",
            "-o",
        ])
        .arg(&pkg_path)
        .arg(download_url)
        .status()
        .map_err(|e| e.to_string())?;

    if !status.success() || !pkg_path.is_file() {
        return Err("Download dell'aggiornamento non riuscito.".to_string());
    }

    // Verifica header binario reale (solo primi 4 byte: PK per .zip, MZ per .exe) senza caricare tutto in RAM.
    let mut magic = [0u8; 4];
    let n = {
        use std::io::Read;
        fs::File::open(&pkg_path)
            .and_then(|mut f| f.read(&mut magic))
            .map_err(|e| e.to_string())?
    };
    let valid_magic = if is_zip {
        n >= 4 && &magic[0..2] == b"PK"
    } else {
        n >= 2 && &magic[0..2] == b"MZ"
    };
    if !valid_magic {
        let _ = fs::remove_file(&pkg_path);
        return Err("Il file scaricato non è un pacchetto KASE valido.".to_string());
    }

    verify_sha256(&pkg_path, &expected_sha)?;

    // Script PowerShell pulito che attende la chiusura del PID corrente, sostituisce i file e riavvia KASE.exe.
    let pid = std::process::id();
    let script_path = stage_dir.join("apply_update.ps1");
    let esc = |p: &PathBuf| p.display().to_string().replace('\'', "''");
    let stage_s = esc(&stage_dir);
    let pkg_s = esc(&pkg_path);
    let exe_s = esc(&current_exe);
    let dir_s = esc(&app_dir);
    let icon_refresh = format!(
        "try {{\n\
         $dstDir = '{dir_s}'\n\
         $dstUi = Join-Path $dstDir 'ui'\n\
         $icoSrc = Join-Path $dstUi 'kase.ico'\n\
         $iconLoc = '{exe_s},0'\n\
         if (Test-Path -LiteralPath $icoSrc) {{\n\
           $h8 = (Get-FileHash -Algorithm SHA256 -LiteralPath $icoSrc).Hash.Substring(0,8).ToLowerInvariant()\n\
           $verIco = Join-Path $dstUi \"kase-$h8.ico\"\n\
           if (-not (Test-Path -LiteralPath $verIco)) {{ Copy-Item -LiteralPath $icoSrc -Destination $verIco -Force -ErrorAction Stop }}\n\
           Get-ChildItem -LiteralPath $dstUi -Filter 'kase-*.ico' -ErrorAction SilentlyContinue | Where-Object {{ $_.FullName -ne $verIco }} | Remove-Item -Force -ErrorAction SilentlyContinue\n\
           $iconLoc = \"$verIco,0\"\n\
         }}\n\
         $ws = New-Object -ComObject WScript.Shell\n\
         $dirs = @([Environment]::GetFolderPath('Desktop'), \"$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\", \"$env:APPDATA\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar\")\n\
         foreach ($d in $dirs) {{\n\
           $lnk = Join-Path $d 'KASE.lnk'\n\
           if (Test-Path -LiteralPath $lnk) {{\n\
             $sc = $ws.CreateShortcut($lnk)\n\
             if ($sc.IconLocation -ne $iconLoc) {{ $sc.IconLocation = $iconLoc; $sc.Save() }}\n\
           }}\n\
         }}\n\
         Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class KaseSh {{ [DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b); }}' -ErrorAction SilentlyContinue\n\
         [KaseSh]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)\n\
         Start-Process -FilePath \"$env:WINDIR\\System32\\ie4uinit.exe\" -ArgumentList '-show' -WindowStyle Hidden -ErrorAction SilentlyContinue\n\
         }} catch {{}}\n"
    );
    let script = if is_zip {
        format!(
            "$pidToWait = {pid}\n\
             $waited = 0\n\
             while ((Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) -and $waited -lt 120) {{ Start-Sleep -Milliseconds 250; $waited++ }}\n\
             $dstDir = '{dir_s}'\n\
             $dstExe = '{exe_s}'\n\
             $dstUi = Join-Path $dstDir 'ui'\n\
             $extract = '{stage_s}\\extracted'\n\
             Expand-Archive -LiteralPath '{pkg_s}' -DestinationPath $extract -Force -ErrorAction Stop\n\
             $newExe = Get-ChildItem -LiteralPath $extract -Recurse -Filter 'KASE.exe' | Select-Object -First 1\n\
             if ($newExe) {{ for ($i=0; $i -lt 20; $i++) {{ try {{ Copy-Item -LiteralPath $newExe.FullName -Destination $dstExe -Force -ErrorAction Stop; break }} catch {{ Start-Sleep -Milliseconds 300 }} }} }}\n\
             $newUi = Get-ChildItem -LiteralPath $extract -Recurse -Directory -Filter 'ui' | Select-Object -First 1\n\
             if ($newUi) {{ New-Item -ItemType Directory -LiteralPath $dstUi -Force | Out-Null; Get-ChildItem -LiteralPath $newUi.FullName | Copy-Item -Destination $dstUi -Recurse -Force -ErrorAction Stop }}\n\
             {icon_refresh}\
             Start-Process -FilePath $dstExe -WorkingDirectory $dstDir\n"
        )
    } else {
        format!(
            "$pidToWait = {pid}\n\
             $waited = 0\n\
             while ((Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) -and $waited -lt 120) {{ Start-Sleep -Milliseconds 250; $waited++ }}\n\
             $dstDir = '{dir_s}'\n\
             $dstExe = '{exe_s}'\n\
             for ($i=0; $i -lt 20; $i++) {{ try {{ Copy-Item -LiteralPath '{pkg_s}' -Destination $dstExe -Force -ErrorAction Stop; break }} catch {{ Start-Sleep -Milliseconds 300 }} }}\n\
             {icon_refresh}\
             Start-Process -FilePath $dstExe -WorkingDirectory $dstDir\n"
        )
    };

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
        .map_err(|e| format!("Impossibile avviare il processo di aggiornamento fuori dal Job Object: {e}"))?;

    Ok(())
}

fn verify_sha256(path: &PathBuf, expected: &str) -> Result<(), String> {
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
