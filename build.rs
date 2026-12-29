use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=assets/kase.rc");
    println!("cargo:rerun-if-changed=assets/kase.ico");
    println!("cargo:rerun-if-changed=Cargo.toml");
    println!("cargo:rerun-if-changed=ui");

    let manifest_dir = match env::var("CARGO_MANIFEST_DIR") {
        Ok(v) => PathBuf::from(v),
        Err(_) => return,
    };
    let out_dir = match env::var("OUT_DIR") {
        Ok(v) => PathBuf::from(v),
        Err(_) => return,
    };

    // 1. Genera OUT_DIR/embedded_ui.rs includendo ricorsivamente ui/ (escluso ui/candidates/)
    let ui_root = manifest_dir.join("ui");
    let mut entries: Vec<(String, PathBuf)> = Vec::new();
    collect_ui_files(&ui_root, &ui_root, &mut entries);
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut code = String::from("pub fn get_embedded_ui(path: &str) -> Option<&'static [u8]> {\n");
    code.push_str("    let norm = path.trim_start_matches('/').to_ascii_lowercase();\n");
    code.push_str("    match norm.as_str() {\n");
    for (rel, full) in &entries {
        let abs = full.to_string_lossy().replace('\\', "/");
        code.push_str(&format!(
            "        \"{rel}\" => Some(include_bytes!(r\"{abs}\")),\n"
        ));
    }
    code.push_str("        _ => None,\n");
    code.push_str("    }\n}\n");
    let _ = fs::write(out_dir.join("embedded_ui.rs"), code);

    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }

    // 2. Risorsa PE Windows (icona + VERSIONINFO)
    let rc_file = manifest_dir.join("assets").join("kase.rc");
    let res_file = out_dir.join("kase.res");

    let pkg_ver = env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.6.4".to_string());
    let mut parts = pkg_ver.split('.');
    let major = parts.next().unwrap_or("0");
    let minor = parts.next().unwrap_or("6");
    let patch = parts.next().unwrap_or("4");
    let ver_str = format!("{major}.{minor}.{patch}.0");

    if let Some(rc) = find_rc_exe() {
        let status = Command::new(rc)
            .arg("/nologo")
            .arg(format!("/DVER_MAJOR={major}"))
            .arg(format!("/DVER_MINOR={minor}"))
            .arg(format!("/DVER_PATCH={patch}"))
            .arg(format!("/DVER_STR=\"{ver_str}\""))
            .arg("/fo")
            .arg(&res_file)
            .arg(&rc_file)
            .status();
        if matches!(status, Ok(s) if s.success()) && res_file.is_file() {
            println!("cargo:rustc-link-arg-bins={}", res_file.display());
        }
    }
}

fn collect_ui_files(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if path.is_dir() {
            // Escludi cartelle di test/candidati
            if name == "candidates" || name == "presets_test" || name.starts_with('.') {
                continue;
            }
            println!("cargo:rerun-if-changed={}", path.display());
            collect_ui_files(root, &path, out);
        } else if path.is_file() {
            // Escludi file temporanei
            if name.ends_with(".tmp") || name.ends_with(".bak") || name.starts_with('.') {
                continue;
            }
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel
                    .to_string_lossy()
                    .replace('\\', "/")
                    .trim_start_matches('/')
                    .to_ascii_lowercase();
                println!("cargo:rerun-if-changed={}", path.display());
                out.push((rel_str, path));
            }
        }
    }
}

fn find_rc_exe() -> Option<PathBuf> {
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("aarch64") => "arm64",
        Ok("x86") => "x86",
        _ => "x64",
    };
    if let Ok(sdk) = env::var("WindowsSdkDir") {
        let base = PathBuf::from(sdk).join("bin");
        if let Some(found) = scan_sdk_bin(&base, arch) {
            return Some(found);
        }
    }
    let kits = PathBuf::from(r"C:\Program Files (x86)\Windows Kits\10\bin");
    if let Some(found) = scan_sdk_bin(&kits, arch) {
        return Some(found);
    }
    if let Ok(path) = env::var("PATH") {
        for dir in env::split_paths(&path) {
            let cand = dir.join("rc.exe");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

fn scan_sdk_bin(base: &PathBuf, arch: &str) -> Option<PathBuf> {
    let mut versions: Vec<PathBuf> = fs::read_dir(base)
        .ok()?
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|p| p.is_dir())
        .collect();
    versions.sort();
    for dir in versions.into_iter().rev() {
        let cand = dir.join(arch).join("rc.exe");
        if cand.is_file() {
            return Some(cand);
        }
    }
    None
}
