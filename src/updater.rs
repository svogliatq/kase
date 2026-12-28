//! Sistema di aggiornamento integrato in KASE (nessun launcher separato).
//! Supporta GitHub Releases (`utente/repo` o URL API) o un manifest JSON HTTPS personalizzato.
//! Usa `curl.exe` di sistema (Windows 10/11) solo su HTTPS, con verifica opzionale SHA-256.

use std::fs;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

use serde_json::{json, Value};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

fn normalize_source_url(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("unconfigured".to_string());
    }
    // Accetta formato compatto GitHub `utente/repo`
    if !trimmed.contains("://") && trimmed.split('/').count() == 2 {
        let parts: Vec<&str> = trimmed.split('/').collect();
        let valid = parts.iter().all(|s| {
            !s.is_empty()
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        });
        if valid {
            return Ok(format!(
                "https://api.github.com/repos/{}/{}/releases/latest",
                parts[0], parts[1]
            ));
        }
    }
    if !trimmed.to_ascii_lowercase().starts_with("https://") {
        return Err("Solo indirizzi HTTPS o formato GitHub utente/repo.".to_string());
    }
    Ok(trimmed.to_string())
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

pub fn check_for_updates(source_input: &str) -> Value {
    let url = match normalize_source_url(source_input) {
        Ok(u) => u,
        Err(code) if code == "unconfigured" => {
            return json!({
                "op": "update-info",
                "status": "unconfigured",
                "current": CURRENT_VERSION
            });
        }
        Err(msg) => {
            return json!({
                "op": "update-info",
                "status": "error",
                "message": msg,
                "current": CURRENT_VERSION
            });
        }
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
        return json!({
            "op": "update-info",
            "status": "error",
            "message": "Nessuna release trovata o server non raggiungibile.",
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
            if !dl.to_ascii_lowercase().starts_with("https://") {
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
        .filter(|s| s.to_ascii_lowercase().starts_with("https://"))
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

/// Scarica l'aggiornamento HTTPS, verifica l'eventuale SHA-256 e prepara lo script di sostituzione + riavvio.
pub fn download_and_schedule_update(download_url: &str, expected_sha256: &str) -> Result<(), String> {
    if !download_url.to_ascii_lowercase().starts_with("https://") {
        return Err("URL di download non sicuro (richiesto HTTPS).".to_string());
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

    if !expected_sha256.trim().is_empty() {
        verify_sha256(&pkg_path, expected_sha256.trim())?;
    }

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
         $icoSrc = '{dir_s}\\ui\\kase.ico'\n\
         $iconLoc = '{exe_s},0'\n\
         if (Test-Path -LiteralPath $icoSrc) {{\n\
           $h8 = (Get-FileHash -Algorithm SHA256 -LiteralPath $icoSrc).Hash.Substring(0,8).ToLowerInvariant()\n\
           $verIco = \"{dir_s}\\ui\\kase-$h8.ico\"\n\
           if (-not (Test-Path -LiteralPath $verIco)) {{ Copy-Item -LiteralPath $icoSrc -Destination $verIco -Force }}\n\
           Get-ChildItem -Path '{dir_s}\\ui' -Filter 'kase-*.ico' -ErrorAction SilentlyContinue | Where-Object {{ $_.FullName -ne $verIco }} | Remove-Item -Force -ErrorAction SilentlyContinue\n\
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
             $extract = '{stage_s}\\extracted'\n\
             Expand-Archive -LiteralPath '{pkg_s}' -DestinationPath $extract -Force\n\
             $newExe = Get-ChildItem -Path $extract -Recurse -Filter 'KASE.exe' | Select-Object -First 1\n\
             if ($newExe) {{ for ($i=0; $i -lt 5; $i++) {{ try {{ Copy-Item -LiteralPath $newExe.FullName -Destination '{exe_s}' -Force; break }} catch {{ Start-Sleep -Milliseconds 300 }} }} }}\n\
             $newUi = Get-ChildItem -Path $extract -Recurse -Directory -Filter 'ui' | Select-Object -First 1\n\
             if ($newUi) {{ New-Item -ItemType Directory -Path '{dir_s}\\ui' -Force | Out-Null; Copy-Item -Path ($newUi.FullName + '\\*') -Destination '{dir_s}\\ui\\' -Recurse -Force }}\n\
             {icon_refresh}\
             Start-Process -FilePath '{exe_s}' -WorkingDirectory '{dir_s}'\n"
        )
    } else {
        format!(
            "$pidToWait = {pid}\n\
             $waited = 0\n\
             while ((Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) -and $waited -lt 120) {{ Start-Sleep -Milliseconds 250; $waited++ }}\n\
             for ($i=0; $i -lt 5; $i++) {{ try {{ Copy-Item -LiteralPath '{pkg_s}' -Destination '{exe_s}' -Force; break }} catch {{ Start-Sleep -Milliseconds 300 }} }}\n\
             {icon_refresh}\
             Start-Process -FilePath '{exe_s}' -WorkingDirectory '{dir_s}'\n"
        )
    };

    fs::write(&script_path, script).map_err(|e| e.to_string())?;

    Command::new("powershell.exe")
        .creation_flags(CREATE_NO_WINDOW)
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
        .map_err(|e| e.to_string())?;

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
