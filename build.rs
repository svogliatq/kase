use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=assets/kase.rc");
    println!("cargo:rerun-if-changed=assets/kase.ico");
    println!("cargo:rerun-if-changed=Cargo.toml");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let rc_file = manifest_dir.join("assets").join("kase.rc");
    let res_file = out_dir.join("kase.res");

    let pkg_ver = env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.5.2".to_string());
    let mut parts = pkg_ver.split('.');
    let major = parts.next().unwrap_or("0");
    let minor = parts.next().unwrap_or("5");
    let patch = parts.next().unwrap_or("2");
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
