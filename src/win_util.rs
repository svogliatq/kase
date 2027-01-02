use std::fs;
use std::path::Path;

use serde_json::{json, Value};

#[derive(Clone, Copy, Debug)]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

impl Default for WindowState {
    fn default() -> Self {
        Self {
            x: 100,
            y: 80,
            width: 1280,
            height: 800,
            maximized: false,
        }
    }
}

pub fn load_window_state(data_root: &Path) -> Option<WindowState> {
    let path = data_root.join("window_state.json");
    let raw = fs::read_to_string(&path).ok()?;
    let v: Value = serde_json::from_str(&raw).ok()?;
    let x = v.get("x").and_then(|n| n.as_i64())? as i32;
    let y = v.get("y").and_then(|n| n.as_i64())? as i32;
    let width = v.get("width").and_then(|n| n.as_u64())? as u32;
    let height = v.get("height").and_then(|n| n.as_u64())? as u32;
    let maximized = v
        .get("maximized")
        .and_then(|b| b.as_bool())
        .unwrap_or(false);
    if width < 320 || height < 240 {
        return None;
    }
    Some(WindowState {
        x,
        y,
        width,
        height,
        maximized,
    })
}

pub fn save_window_state(data_root: &Path, st: &WindowState) -> bool {
    let _ = fs::create_dir_all(data_root);
    let dst = data_root.join("window_state.json");
    let tmp = data_root.join("window_state.json.tmp");
    let payload = json!({
        "x": st.x,
        "y": st.y,
        "width": st.width,
        "height": st.height,
        "maximized": st.maximized,
    });
    let Ok(serialized) = serde_json::to_string(&payload) else {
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

#[cfg(target_os = "windows")]
mod imp {
    use super::WindowState;
    use std::collections::{HashMap, HashSet, VecDeque};
    use std::ffi::{c_void, OsStr};
    use std::mem::size_of;
    use std::os::windows::ffi::OsStrExt;
    use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};

    type Handle = *mut c_void;

    const JOB_OBJECT_LIMIT_BREAKAWAY_OK: u32 = 0x0800;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
    const SYNCHRONIZE: u32 = 0x0010_0000;
    const WAIT_OBJECT_0: u32 = 0;
    const INVALID_HANDLE_VALUE: isize = -1;
    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const MONITOR_DEFAULTTOPRIMARY: u32 = 1;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[derive(Clone, Copy)]
    struct FullscreenSaved {
        was_maximized: bool,
        normal_rect: Rect,
        style: isize,
        ex_style: isize,
    }

    #[repr(C)]
    #[derive(Default)]
    struct WindowPlacement {
        length: u32,
        flags: u32,
        show_cmd: u32,
        pt_min_position: Point,
        pt_max_position: Point,
        rc_normal_position: Rect,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(job_attrs: *const c_void, name: *const u16) -> Handle;
        fn SetInformationJobObject(
            job: Handle,
            info_class: i32,
            info: *const c_void,
            info_len: u32,
        ) -> i32;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn GetCurrentProcess() -> Handle;
        fn GetCurrentProcessId() -> u32;
        fn SetProcessWorkingSetSize(process: Handle, min_ws: usize, max_ws: usize) -> i32;
        fn CreateToolhelp32Snapshot(flags: u32, th32_pid: u32) -> Handle;
        fn Process32FirstW(snapshot: Handle, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: Handle, entry: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(desired_access: u32, inherit_handle: i32, pid: u32) -> Handle;
        fn WaitForSingleObject(handle: Handle, milliseconds: u32) -> u32;
        fn CloseHandle(handle: Handle) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn MonitorFromRect(rc: *const Rect, flags: u32) -> Handle;
        fn MonitorFromWindow(hwnd: Handle, flags: u32) -> Handle;
        fn GetMonitorInfoW(monitor: Handle, info: *mut MonitorInfo) -> i32;
        fn GetWindowRect(hwnd: Handle, rc: *mut Rect) -> i32;
        fn GetClientRect(hwnd: Handle, rc: *mut Rect) -> i32;
        fn GetWindowPlacement(hwnd: Handle, lpwndpl: *mut WindowPlacement) -> i32;
        fn ShowWindow(hwnd: Handle, n_cmd_show: i32) -> i32;
        fn IsZoomed(hwnd: Handle) -> i32;
        fn IsIconic(hwnd: Handle) -> i32;
        fn GetDpiForWindow(hwnd: Handle) -> u32;
        fn FillRect(hdc: Handle, rc: *const Rect, brush: Handle) -> i32;
        fn InvalidateRect(hwnd: Handle, rc: *const Rect, erase: i32) -> i32;
        fn CallWindowProcW(
            prev: isize,
            hwnd: Handle,
            msg: u32,
            wparam: usize,
            lparam: isize,
        ) -> isize;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateSolidBrush(colorref: u32) -> Handle;
        fn GetStockObject(index: i32) -> Handle;
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CreateStreamOnHGlobal(
            hglobal: Handle,
            delete_on_release: i32,
            ppstm: *mut *mut c_void,
        ) -> i32;
        fn GetHGlobalFromStream(pstm: *mut c_void, phglobal: *mut Handle) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalSize(hmem: Handle) -> usize;
        fn GlobalLock(hmem: Handle) -> *mut c_void;
        fn GlobalUnlock(hmem: Handle) -> i32;
        fn MoveFileExW(existing_file: *const u16, new_file: *const u16, flags: u32) -> i32;
    }

    const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

    /// Sostituzione atomica sicura su Windows (zero finestra di perdita file con remove_file).
    pub fn atomic_write_file(path: &super::Path, data: &[u8]) -> bool {
        use std::io::Write;
        use std::os::windows::ffi::OsStrExt;
        let Some(parent) = path.parent() else {
            return false;
        };
        if super::fs::create_dir_all(parent).is_err() {
            return false;
        }
        let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
            return false;
        };
        let tmp_path = parent.join(format!("{fname}.tmp.{}", std::process::id()));
        let wrote = (|| -> std::io::Result<()> {
            let mut f = super::fs::File::create(&tmp_path)?;
            f.write_all(data)?;
            f.sync_all()?;
            Ok(())
        })();
        if wrote.is_err() {
            let _ = super::fs::remove_file(&tmp_path);
            return false;
        }
        let src_w: Vec<u16> = tmp_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let dst_w: Vec<u16> = path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let ok = unsafe {
            MoveFileExW(
                src_w.as_ptr(),
                dst_w.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            ) != 0
        };
        if !ok {
            let _ = super::fs::remove_file(&tmp_path);
        }
        ok
    }

    static ORIG_WNDPROC: AtomicIsize = AtomicIsize::new(0);
    static SUBCLASSED_HWND: AtomicIsize = AtomicIsize::new(0);
    static IS_FULLSCREEN: AtomicBool = AtomicBool::new(false);
    static OLED_BLACK: AtomicBool = AtomicBool::new(false);
    static FULLSCREEN_SIZE: AtomicU64 = AtomicU64::new(0);
    static FS_SAVED: OnceLock<Mutex<Option<FullscreenSaved>>> = OnceLock::new();
    static DARK_BRUSH: AtomicIsize = AtomicIsize::new(0);
    static APPCOMMAND_CB: OnceLock<Mutex<Option<Arc<dyn Fn(u8) + Send + Sync + 'static>>>> =
        OnceLock::new();
    static POWER_RESUME_CB: OnceLock<Mutex<Option<Arc<dyn Fn() + Send + Sync + 'static>>>> =
        OnceLock::new();

    const WM_SIZE: u32 = 0x0005;
    const SIZE_RESTORED: usize = 0;
    const WM_ERASEBKGND: u32 = 0x0014;
    const WM_NCCALCSIZE: u32 = 0x0083;
    const WM_NCHITTEST: u32 = 0x0084;
    const WM_NCACTIVATE: u32 = 0x0086;
    const WM_POWERBROADCAST: u32 = 0x0218;
    const PBT_APMRESUMESUSPEND: usize = 0x0007;
    const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;
    const WM_APPCOMMAND: u32 = 0x0319;
    const APPCOMMAND_BROWSER_BACKWARD: u16 = 1;
    const APPCOMMAND_BROWSER_FORWARD: u16 = 2;
    const BLACK_BRUSH: i32 = 4;

    pub fn set_appcommand_handler<F: Fn(u8) + Send + Sync + 'static>(f: F) {
        if let Ok(mut guard) = APPCOMMAND_CB.get_or_init(|| Mutex::new(None)).lock() {
            *guard = Some(Arc::new(f));
        }
    }

    pub fn set_power_resume_handler<F: Fn() + Send + Sync + 'static>(f: F) {
        if let Ok(mut guard) = POWER_RESUME_CB.get_or_init(|| Mutex::new(None)).lock() {
            *guard = Some(Arc::new(f));
        }
    }

    fn fire_power_resume() {
        let cb = POWER_RESUME_CB
            .get()
            .and_then(|m| m.try_lock().ok().and_then(|g| g.clone()));
        if let Some(f) = cb {
            f();
        }
    }

    pub fn invalidate_hwnd(hwnd: isize) {
        if hwnd != 0 {
            unsafe {
                let _ = InvalidateRect(hwnd as Handle, std::ptr::null(), 0);
            }
        }
    }

    const HTCLIENT: isize = 1;
    const SW_SHOWMAXIMIZED: i32 = 3;
    const SWP_NOOWNERZORDER: u32 = 0x0200;
    const SWP_SHOWWINDOW: u32 = 0x0040;

    const HTLEFT: isize = 10;
    const HTRIGHT: isize = 11;
    const HTTOP: isize = 12;
    const HTTOPLEFT: isize = 13;
    const HTTOPRIGHT: isize = 14;
    const HTBOTTOM: isize = 15;
    const HTBOTTOMLEFT: isize = 16;
    const HTBOTTOMRIGHT: isize = 17;

    #[repr(C)]
    struct NcCalcSizeParams {
        rgrc: [Rect; 3],
        lppos: *const c_void,
    }

    unsafe extern "system" fn borderless_wndproc(
        hwnd: Handle,
        msg: u32,
        wparam: usize,
        lparam: isize,
    ) -> isize {
        match msg {
            WM_NCACTIVATE => {
                // Evita il micro-flash di 1 frame del bordo non-client di Windows 11 al tasto destro
                // sull'icona in taskbar / Jump List / perdita focus.
                if IsIconic(hwnd) == 0 {
                    return 1;
                }
            }
            WM_ERASEBKGND => {
                let mut rc = Rect::default();
                if GetClientRect(hwnd, &mut rc) != 0 {
                    let brush = if IS_FULLSCREEN.load(Ordering::Relaxed)
                        || OLED_BLACK.load(Ordering::Relaxed)
                    {
                        GetStockObject(BLACK_BRUSH)
                    } else {
                        get_or_create_dark_brush()
                    };
                    if !brush.is_null() {
                        let _ = FillRect(wparam as Handle, &rc, brush);
                        return 1;
                    }
                }
            }
            WM_NCCALCSIZE => {
                if IS_FULLSCREEN.load(Ordering::Acquire) {
                    if wparam != 0 {
                        return 0;
                    }
                } else if wparam != 0 && IsZoomed(hwnd) != 0 && lparam != 0 {
                    let params = &mut *(lparam as *mut NcCalcSizeParams);
                    let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                    if !mon.is_null() {
                        let mut mi = MonitorInfo {
                            cb_size: size_of::<MonitorInfo>() as u32,
                            ..MonitorInfo::default()
                        };
                        if GetMonitorInfoW(mon, &mut mi) != 0 {
                            params.rgrc[0] = mi.rc_work;
                            return 0;
                        }
                    }
                }
            }
            WM_NCHITTEST => {
                if IS_FULLSCREEN.load(Ordering::Acquire) || IsZoomed(hwnd) != 0 {
                    return HTCLIENT;
                }
                {
                    let mut rc = Rect::default();
                    if GetWindowRect(hwnd, &mut rc) != 0 {
                        let x = (lparam & 0xFFFF) as i16 as i32;
                        let y = ((lparam >> 16) & 0xFFFF) as i16 as i32;
                        let raw_dpi = GetDpiForWindow(hwnd);
                        let dpi = if raw_dpi > 0 { raw_dpi as i32 } else { 96 };
                        let border = ((7 * dpi + 48) / 96).max(6);

                        let left = x >= rc.left && x < rc.left + border;
                        let right = x < rc.right && x >= rc.right - border;
                        let top = y >= rc.top && y < rc.top + border;
                        let bottom = y < rc.bottom && y >= rc.bottom - border;

                        if top && left {
                            return HTTOPLEFT;
                        }
                        if top && right {
                            return HTTOPRIGHT;
                        }
                        if bottom && left {
                            return HTBOTTOMLEFT;
                        }
                        if bottom && right {
                            return HTBOTTOMRIGHT;
                        }
                        if left {
                            return HTLEFT;
                        }
                        if right {
                            return HTRIGHT;
                        }
                        if top {
                            return HTTOP;
                        }
                        if bottom {
                            return HTBOTTOM;
                        }
                    }
                }
            }
            WM_POWERBROADCAST => {
                if wparam == PBT_APMRESUMEAUTOMATIC || wparam == PBT_APMRESUMESUSPEND {
                    fire_power_resume();
                }
            }
            WM_SIZE => {
                if wparam == SIZE_RESTORED {
                    fire_power_resume();
                }
            }
            WM_APPCOMMAND => {
                let cmd = ((lparam as usize >> 16) & 0x0FFF) as u16;
                let dir = if cmd == APPCOMMAND_BROWSER_BACKWARD {
                    1u8
                } else if cmd == APPCOMMAND_BROWSER_FORWARD {
                    2u8
                } else {
                    0u8
                };
                if dir != 0 {
                    let cb = APPCOMMAND_CB
                        .get()
                        .and_then(|m| m.lock().ok().and_then(|g| g.clone()));
                    if let Some(f) = cb {
                        f(dir);
                        return 1;
                    }
                }
            }
            _ => {}
        }

        let prev = ORIG_WNDPROC.load(Ordering::Acquire);
        if prev != 0 {
            CallWindowProcW(prev, hwnd, msg, wparam, lparam)
        } else {
            0
        }
    }

    #[link(name = "user32")]
    extern "system" {
        fn SetClassLongPtrW(hwnd: Handle, index: i32, new_long: isize) -> usize;
    }

    const GCLP_HBRBACKGROUND: i32 = -10;

    fn get_or_create_dark_brush() -> Handle {
        let cached = DARK_BRUSH.load(Ordering::Relaxed);
        if cached != 0 {
            return cached as Handle;
        }
        // COLORREF = 0x00BBGGRR -> #09090b
        let b = unsafe { CreateSolidBrush(0x000B_0909) };
        if !b.is_null() {
            let _ = DARK_BRUSH.compare_exchange(0, b as isize, Ordering::Relaxed, Ordering::Relaxed);
            return DARK_BRUSH.load(Ordering::Relaxed) as Handle;
        }
        unsafe { GetStockObject(BLACK_BRUSH) }
    }

    pub fn set_oled_black_flag(on: bool) {
        OLED_BLACK.store(on, Ordering::Relaxed);
    }

    pub fn set_oled_black(hwnd: Handle, on: bool) {
        OLED_BLACK.store(on, Ordering::Relaxed);
        if hwnd.is_null() {
            return;
        }
        unsafe {
            let brush = if on || IS_FULLSCREEN.load(Ordering::Relaxed) {
                GetStockObject(BLACK_BRUSH)
            } else {
                get_or_create_dark_brush()
            };
            if !brush.is_null() {
                let _ = SetClassLongPtrW(hwnd, GCLP_HBRBACKGROUND, brush as isize);
            }
            let _ = InvalidateRect(hwnd, std::ptr::null(), 1);
        }
    }

    pub fn install_borderless_subclass(hwnd: Handle) {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowLongPtrW, GWLP_WNDPROC};
        if hwnd.is_null() {
            return;
        }
        let target = hwnd as isize;
        if SUBCLASSED_HWND
            .compare_exchange(0, target, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return;
        }
        unsafe {
            let brush = if IS_FULLSCREEN.load(Ordering::Relaxed)
                || OLED_BLACK.load(Ordering::Relaxed)
            {
                GetStockObject(BLACK_BRUSH)
            } else {
                get_or_create_dark_brush()
            };
            if !brush.is_null() {
                let _ = SetClassLongPtrW(hwnd, GCLP_HBRBACKGROUND, brush as isize);
            }
            let prev = SetWindowLongPtrW(hwnd, GWLP_WNDPROC, borderless_wndproc as *const () as usize as isize);
            if prev != 0 {
                ORIG_WNDPROC.store(prev, Ordering::Release);
            } else {
                SUBCLASSED_HWND.store(0, Ordering::Release);
            }
        }
    }

    pub fn get_fullscreen_size() -> Option<(u32, u32)> {
        let packed = FULLSCREEN_SIZE.load(Ordering::Acquire);
        if packed == 0 {
            return None;
        }
        let w = (packed >> 32) as u32;
        let h = (packed & 0xFFFF_FFFF) as u32;
        if w > 0 && h > 0 {
            Some((w, h))
        } else {
            None
        }
    }

    pub fn set_fullscreen_frame(hwnd: Handle, on: bool) -> Option<(u32, u32)> {
        use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE,
            SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_MAXIMIZEBOX,
            WS_MINIMIZEBOX, WS_THICKFRAME,
        };
        if hwnd.is_null() {
            return None;
        }
        unsafe {
            if on {
                let mut mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                if mon.is_null() {
                    mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
                }
                if mon.is_null() {
                    return None;
                }
                let mut mi = MonitorInfo {
                    cb_size: size_of::<MonitorInfo>() as u32,
                    ..MonitorInfo::default()
                };
                if GetMonitorInfoW(mon, &mut mi) == 0 {
                    return None;
                }
                let mon_rc = mi.rc_monitor;
                let mon_w = (mon_rc.right - mon_rc.left).max(1);
                let mon_h = (mon_rc.bottom - mon_rc.top).max(1);

                let was_maximized = IsZoomed(hwnd) != 0;
                let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
                let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                let mut wp = WindowPlacement {
                    length: size_of::<WindowPlacement>() as u32,
                    ..WindowPlacement::default()
                };
                let normal_rect = if GetWindowPlacement(hwnd, &mut wp) != 0
                    && wp.rc_normal_position.right > wp.rc_normal_position.left
                    && wp.rc_normal_position.bottom > wp.rc_normal_position.top
                {
                    wp.rc_normal_position
                } else {
                    let mut wr = Rect::default();
                    let _ = GetWindowRect(hwnd, &mut wr);
                    wr
                };

                if let Ok(mut guard) = FS_SAVED.get_or_init(|| Mutex::new(None)).lock() {
                    if guard.is_none() {
                        *guard = Some(FullscreenSaved {
                            was_maximized,
                            normal_rect,
                            style,
                            ex_style,
                        });
                    }
                }

                IS_FULLSCREEN.store(true, Ordering::SeqCst);
                FULLSCREEN_SIZE.store(((mon_w as u64) << 32) | (mon_h as u64), Ordering::SeqCst);

                // WS_MAXIMIZE | WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_DLGFRAME
                const FS_STRIP_STYLE: isize = 0x01CF_0000;
                // WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN
                const FS_KEEP_STYLE: isize = 0x1600_0000;
                // WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE
                const FS_STRIP_EX: isize = 0x0002_0301;

                let fs_style = (style & !FS_STRIP_STYLE) | FS_KEEP_STYLE;
                let fs_ex = ex_style & !FS_STRIP_EX;
                let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, fs_style);
                let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, fs_ex);

                let corner: i32 = 1; // DWMWCP_DONOTROUND
                let border_color: u32 = 0xFFFF_FFFE; // DWMWA_COLOR_NONE
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    33, // DWMWA_WINDOW_CORNER_PREFERENCE
                    &corner as *const _ as *const c_void,
                    size_of::<i32>() as u32,
                );
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    34, // DWMWA_BORDER_COLOR
                    &border_color as *const _ as *const c_void,
                    size_of::<u32>() as u32,
                );
                let _ = SetWindowPos(
                    hwnd,
                    std::ptr::null_mut(),
                    mon_rc.left,
                    mon_rc.top,
                    mon_w,
                    mon_h,
                    SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                );
                let _ = InvalidateRect(hwnd, std::ptr::null(), 1);
                Some((mon_w as u32, mon_h as u32))
            } else {
                IS_FULLSCREEN.store(false, Ordering::SeqCst);
                FULLSCREEN_SIZE.store(0, Ordering::SeqCst);
                let saved = FS_SAVED
                    .get()
                    .and_then(|m| m.lock().ok().and_then(|mut g| g.take()));

                let corner: i32 = 2; // DWMWCP_ROUND
                let border_color: u32 = 0xFFFF_FFFF; // DWMWA_COLOR_DEFAULT
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    33, // DWMWA_WINDOW_CORNER_PREFERENCE
                    &corner as *const _ as *const c_void,
                    size_of::<i32>() as u32,
                );
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    34, // DWMWA_BORDER_COLOR
                    &border_color as *const _ as *const c_void,
                    size_of::<u32>() as u32,
                );

                if let Some(s) = saved {
                    let nr_w = (s.normal_rect.right - s.normal_rect.left).max(640);
                    let nr_h = (s.normal_rect.bottom - s.normal_rect.top).max(480);
                    if s.was_maximized {
                        let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, s.style & !0x0100_0000);
                        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, s.ex_style);
                        let _ = SetWindowPos(
                            hwnd,
                            std::ptr::null_mut(),
                            s.normal_rect.left,
                            s.normal_rect.top,
                            nr_w,
                            nr_h,
                            SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED,
                        );
                        let _ = ShowWindow(hwnd, SW_SHOWMAXIMIZED);
                        let _ = SetWindowPos(
                            hwnd,
                            std::ptr::null_mut(),
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
                        );
                    } else {
                        let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, s.style);
                        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, s.ex_style);
                        let _ = SetWindowPos(
                            hwnd,
                            std::ptr::null_mut(),
                            s.normal_rect.left,
                            s.normal_rect.top,
                            nr_w,
                            nr_h,
                            SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                        );
                    }
                } else {
                    let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
                    let _ = SetWindowLongPtrW(
                        hwnd,
                        GWL_STYLE,
                        style | ((WS_THICKFRAME | WS_MAXIMIZEBOX | WS_MINIMIZEBOX) as isize),
                    );
                    let _ = SetWindowPos(
                        hwnd,
                        std::ptr::null_mut(),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
                    );
                }
                let _ = InvalidateRect(hwnd, std::ptr::null(), 1);
                None
            }
        }
    }

    pub fn create_hglobal_istream() -> Option<windows::Win32::System::Com::IStream> {
        use windows::core::Interface;
        use windows::Win32::System::Com::IStream;
        let mut raw: *mut c_void = std::ptr::null_mut();
        let hr = unsafe { CreateStreamOnHGlobal(std::ptr::null_mut(), 1, &mut raw) };
        if hr < 0 || raw.is_null() {
            return None;
        }
        Some(unsafe { IStream::from_raw(raw) })
    }

    pub fn read_hglobal_istream(stream: &windows::Win32::System::Com::IStream) -> Option<Vec<u8>> {
        use windows::core::Interface;
        const MAX_PREVIEW_BYTES: usize = 12 * 1024 * 1024;
        unsafe {
            let mut hmem: Handle = std::ptr::null_mut();
            let hr = GetHGlobalFromStream(stream.as_raw(), &mut hmem);
            if hr < 0 || hmem.is_null() {
                return None;
            }
            let len = GlobalSize(hmem);
            if len < 4 || len > MAX_PREVIEW_BYTES {
                return None;
            }
            let ptr = GlobalLock(hmem) as *const u8;
            if ptr.is_null() {
                return None;
            }
            let mut bytes = std::slice::from_raw_parts(ptr, len).to_vec();
            let _ = GlobalUnlock(hmem);
            if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xD8 {
                if let Some(pos) = bytes.windows(2).rposition(|w| w[0] == 0xFF && w[1] == 0xD9) {
                    bytes.truncate(pos + 2);
                }
                Some(bytes)
            } else {
                None
            }
        }
    }

    pub fn read_com_istream_limited(
        stream: &windows::Win32::System::Com::IStream,
        max_bytes: usize,
    ) -> Option<Vec<u8>> {
        if max_bytes == 0 {
            return None;
        }
        let mut out = Vec::new();
        let mut chunk = [0u8; 8192];
        loop {
            let remaining = max_bytes.saturating_sub(out.len());
            let to_read = chunk.len().min(remaining.saturating_add(1)) as u32;
            let mut cb_read: u32 = 0;
            let hr = unsafe {
                stream.Read(
                    chunk.as_mut_ptr() as *mut c_void,
                    to_read,
                    Some(&mut cb_read),
                )
            };
            if hr.is_err() {
                return None;
            }
            let n = cb_read as usize;
            if n == 0 {
                break;
            }
            if n > chunk.len() || out.len().saturating_add(n) > max_bytes {
                return None;
            }
            out.extend_from_slice(&chunk[..n]);
            if hr.0 == 1 {
                break;
            }
        }
        if out.is_empty() {
            None
        } else {
            Some(out)
        }
    }

    pub struct JobGuard {
        handle: Handle,
    }

    impl JobGuard {
        pub fn attach_current_process() -> Option<Self> {
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() || job as isize == INVALID_HANDLE_VALUE {
                    return None;
                }
                let mut info = JobObjectExtendedLimitInformation::default();
                info.basic_limit_information.limit_flags =
                    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
                let ok_info = SetInformationJobObject(
                    job,
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                    &info as *const _ as *const c_void,
                    size_of::<JobObjectExtendedLimitInformation>() as u32,
                );
                if ok_info == 0 {
                    let _ = CloseHandle(job);
                    return None;
                }
                let ok_assign = AssignProcessToJobObject(job, GetCurrentProcess());
                if ok_assign == 0 {
                    let _ = CloseHandle(job);
                    return None;
                }
                Some(Self { handle: job })
            }
        }
    }

    impl Drop for JobGuard {
        fn drop(&mut self) {
            if !self.handle.is_null() && self.handle as isize != INVALID_HANDLE_VALUE {
                unsafe {
                    let _ = CloseHandle(self.handle);
                }
                self.handle = std::ptr::null_mut();
            }
        }
    }

    pub fn trim_working_set_safe() {
        unsafe {
            let root_pid = GetCurrentProcessId();
            let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);

            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap as isize == INVALID_HANDLE_VALUE {
                return;
            }
            let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
            let mut pe = ProcessEntry32W {
                dw_size: size_of::<ProcessEntry32W>() as u32,
                cnt_usage: 0,
                th32_process_id: 0,
                th32_default_heap_id: 0,
                th32_module_id: 0,
                cnt_threads: 0,
                th32_parent_process_id: 0,
                pc_pri_class_base: 0,
                dw_flags: 0,
                sz_exe_file: [0u16; 260],
            };
            if Process32FirstW(snap, &mut pe) != 0 {
                loop {
                    if pe.th32_process_id != 0 && pe.th32_process_id != root_pid {
                        children_map
                            .entry(pe.th32_parent_process_id)
                            .or_default()
                            .push(pe.th32_process_id);
                    }
                    if Process32NextW(snap, &mut pe) == 0 {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);

            let mut visited: HashSet<u32> = HashSet::new();
            let mut queue: VecDeque<(u32, u8)> = VecDeque::new();
            queue.push_back((root_pid, 0));
            visited.insert(root_pid);

            while let Some((pid, depth)) = queue.pop_front() {
                if depth >= 3 {
                    continue;
                }
                if let Some(kids) = children_map.get(&pid) {
                    for &kid in kids {
                        if visited.insert(kid) {
                            let h = OpenProcess(
                                PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION,
                                0,
                                kid,
                            );
                            if !h.is_null() && h as isize != INVALID_HANDLE_VALUE {
                                let _ = SetProcessWorkingSetSize(h, usize::MAX, usize::MAX);
                                let _ = CloseHandle(h);
                            }
                            queue.push_back((kid, depth + 1));
                        }
                    }
                }
            }
        }
    }

    pub fn clamp_window_state(st: WindowState) -> WindowState {
        let fallback = WindowState::default();
        let rc = Rect {
            left: st.x,
            top: st.y,
            right: st.x.saturating_add(st.width.min(i32::MAX as u32) as i32),
            bottom: st.y.saturating_add(st.height.min(i32::MAX as u32) as i32),
        };
        unsafe {
            let mut mon = MonitorFromRect(&rc, MONITOR_DEFAULTTONEAREST);
            if mon.is_null() {
                mon = MonitorFromRect(&rc, MONITOR_DEFAULTTOPRIMARY);
            }
            if mon.is_null() {
                return fallback;
            }
            let mut mi = MonitorInfo {
                cb_size: size_of::<MonitorInfo>() as u32,
                ..MonitorInfo::default()
            };
            if GetMonitorInfoW(mon, &mut mi) == 0 {
                return fallback;
            }
            let work = mi.rc_work;
            let work_w = work.right.saturating_sub(work.left).max(640) as u32;
            let work_h = work.bottom.saturating_sub(work.top).max(480) as u32;
            let width = st.width.clamp(640, work_w);
            let height = st.height.clamp(480, work_h);
            let max_x = work.right.saturating_sub(width as i32).max(work.left);
            let max_y = work.bottom.saturating_sub(height as i32).max(work.top);
            let x = st.x.clamp(work.left, max_x);
            let y = st.y.clamp(work.top, max_y);
            WindowState {
                x,
                y,
                width,
                height,
                maximized: st.maximized,
            }
        }
    }

    pub fn show_error_dialog(title: &str, text: &str) {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
        let w_title: Vec<u16> = OsStr::new(title).encode_wide().chain(Some(0)).collect();
        let w_text: Vec<u16> = OsStr::new(text).encode_wide().chain(Some(0)).collect();
        unsafe {
            let _ = MessageBoxW(
                std::ptr::null_mut(),
                w_text.as_ptr(),
                w_title.as_ptr(),
                MB_OK | MB_ICONERROR,
            );
        }
    }

    #[repr(C)]
    #[derive(Default)]
    struct Msg {
        hwnd: Handle,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
        l_private: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn PeekMessageW(msg: *mut Msg, hwnd: Handle, min: u32, max: u32, remove: u32) -> i32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
    }

    const PM_REMOVE: u32 = 0x0001;

    pub fn set_window_cloaked(hwnd: isize, cloaked: bool) {
        if hwnd == 0 {
            return;
        }
        let val: i32 = if cloaked { 1 } else { 0 };
        unsafe {
            let _ = windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute(
                hwnd as _,
                13, // DWMWA_CLOAK
                &val as *const i32 as *const _,
                std::mem::size_of::<i32>() as u32,
            );
        }
    }

    pub fn pump_win32_messages() {
        unsafe {
            let mut msg = Msg::default();
            for _ in 0..64 {
                if PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) == 0 {
                    break;
                }
                let _ = TranslateMessage(&msg);
                let _ = DispatchMessageW(&msg);
            }
        }
    }

    pub fn wait_pid_exit_with_pump(pid: u32, max_ms: u64) -> bool {
        if pid == 0 {
            return true;
        }
        unsafe {
            let h = OpenProcess(SYNCHRONIZE, 0, pid);
            if h.is_null() || h as isize == INVALID_HANDLE_VALUE {
                return true;
            }
            let deadline = std::time::Instant::now() + std::time::Duration::from_millis(max_ms);
            let mut exited = false;
            loop {
                if WaitForSingleObject(h, 0) == WAIT_OBJECT_0 {
                    exited = true;
                    break;
                }
                pump_win32_messages();
                if std::time::Instant::now() >= deadline {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
            let _ = CloseHandle(h);
            exited
        }
    }

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const FOLDERID_DOWNLOADS: Guid = Guid {
        data1: 0x374D_E290,
        data2: 0x123F,
        data3: 0x4565,
        data4: [0x91, 0x64, 0x39, 0xC4, 0x92, 0x5E, 0x46, 0x7B],
    };

    #[repr(C)]
    struct BrowseInfoW {
        hwnd_owner: Handle,
        pidl_root: *const c_void,
        psz_display_name: *mut u16,
        lpsz_title: *const u16,
        ul_flags: u32,
        lpfn: *const c_void,
        l_param: isize,
        i_image: i32,
    }

    #[repr(C)]
    struct OpenFileNameW {
        l_struct_size: u32,
        hwnd_owner: Handle,
        h_instance: Handle,
        lpstr_filter: *const u16,
        lpstr_custom_filter: *mut u16,
        n_max_cust_filter: u32,
        n_filter_index: u32,
        lpstr_file: *mut u16,
        n_max_file: u32,
        lpstr_file_title: *mut u16,
        n_max_file_title: u32,
        lpstr_initial_dir: *const u16,
        lpstr_title: *const u16,
        flags: u32,
        n_file_offset: u16,
        n_file_extension: u16,
        lpstr_def_ext: *const u16,
        l_cust_data: isize,
        lpfn_hook: *const c_void,
        lp_template_name: *const u16,
        pv_reserved: *mut c_void,
        dw_reserved: u32,
        flags_ex: u32,
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHGetKnownFolderPath(
            rfid: *const Guid,
            dw_flags: u32,
            h_token: Handle,
            ppsz_path: *mut *mut u16,
        ) -> i32;
        fn SHBrowseForFolderW(lpbi: *mut BrowseInfoW) -> *mut c_void;
        fn SHGetPathFromIDListW(pidl: *const c_void, psz_path: *mut u16) -> i32;
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoTaskMemFree(pv: *mut c_void);
        fn CoInitializeEx(pv_reserved: *const c_void, dw_co_init: u32) -> i32;
        fn CoUninitialize();
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetSaveFileNameW(lpofn: *mut OpenFileNameW) -> i32;
    }

    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const BIF_RETURNONLYFSDIRS: u32 = 0x0001;
    const BIF_NEWDIALOGSTYLE: u32 = 0x0040;
    const BIF_USENEWUI: u32 = 0x0050;
    const OFN_OVERWRITEPROMPT: u32 = 0x0000_0002;
    const OFN_NOCHANGEDIR: u32 = 0x0000_0008;
    const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;

    fn wide_to_string(ptr: *const u16, max_len: usize) -> String {
        if ptr.is_null() {
            return String::new();
        }
        unsafe {
            let mut len = 0usize;
            while len < max_len && *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            String::from_utf16_lossy(slice)
        }
    }

    pub fn default_downloads_dir() -> std::path::PathBuf {
        let mut raw_ptr: *mut u16 = std::ptr::null_mut();
        let hr = unsafe {
            SHGetKnownFolderPath(
                &FOLDERID_DOWNLOADS,
                0,
                std::ptr::null_mut(),
                &mut raw_ptr,
            )
        };
        if hr >= 0 && !raw_ptr.is_null() {
            let s = wide_to_string(raw_ptr, 4096);
            unsafe {
                CoTaskMemFree(raw_ptr as *mut c_void);
            }
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return std::path::PathBuf::from(trimmed);
            }
        }
        std::env::var_os("USERPROFILE")
            .map(|p| std::path::PathBuf::from(p).join("Downloads"))
            .unwrap_or_else(std::env::temp_dir)
    }

    struct ComInitGuard(bool);
    impl Drop for ComInitGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    pub fn pick_folder_dialog(hwnd: isize, title: &str) -> Option<std::path::PathBuf> {
        let hr = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED) };
        let _com = ComInitGuard(hr == 0 || hr == 1);
        let w_title: Vec<u16> = OsStr::new(title).encode_wide().chain(Some(0)).collect();
        let mut display = [0u16; 260];
        let mut bi = BrowseInfoW {
            hwnd_owner: hwnd as Handle,
            pidl_root: std::ptr::null(),
            psz_display_name: display.as_mut_ptr(),
            lpsz_title: w_title.as_ptr(),
            ul_flags: BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE | BIF_USENEWUI,
            lpfn: std::ptr::null(),
            l_param: 0,
            i_image: 0,
        };
        let pidl = unsafe { SHBrowseForFolderW(&mut bi) };
        if pidl.is_null() {
            return None;
        }
        let mut path_buf = [0u16; 1024];
        let ok = unsafe { SHGetPathFromIDListW(pidl, path_buf.as_mut_ptr()) };
        unsafe {
            CoTaskMemFree(pidl);
        }
        if ok == 0 {
            return None;
        }
        let path_str = wide_to_string(path_buf.as_ptr(), path_buf.len());
        let trimmed = path_str.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(std::path::PathBuf::from(trimmed))
        }
    }

    pub fn save_file_dialog(
        hwnd: isize,
        initial_dir: &super::Path,
        default_name: &str,
    ) -> Option<std::path::PathBuf> {
        let mut file_buf = [0u16; 1024];
        let name_wide: Vec<u16> = OsStr::new(default_name).encode_wide().collect();
        let copy_len = name_wide.len().min(file_buf.len().saturating_sub(1));
        file_buf[..copy_len].copy_from_slice(&name_wide[..copy_len]);

        let dir_wide: Vec<u16> = initial_dir
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();
        let filter_wide: Vec<u16> = OsStr::new("Tutti i file\0*.*\0\0")
            .encode_wide()
            .collect();

        let mut ofn = OpenFileNameW {
            l_struct_size: size_of::<OpenFileNameW>() as u32,
            hwnd_owner: hwnd as Handle,
            h_instance: std::ptr::null_mut(),
            lpstr_filter: filter_wide.as_ptr(),
            lpstr_custom_filter: std::ptr::null_mut(),
            n_max_cust_filter: 0,
            n_filter_index: 1,
            lpstr_file: file_buf.as_mut_ptr(),
            n_max_file: file_buf.len() as u32,
            lpstr_file_title: std::ptr::null_mut(),
            n_max_file_title: 0,
            lpstr_initial_dir: if dir_wide.len() > 1 {
                dir_wide.as_ptr()
            } else {
                std::ptr::null()
            },
            lpstr_title: std::ptr::null(),
            flags: OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
            n_file_offset: 0,
            n_file_extension: 0,
            lpstr_def_ext: std::ptr::null(),
            l_cust_data: 0,
            lpfn_hook: std::ptr::null(),
            lp_template_name: std::ptr::null(),
            pv_reserved: std::ptr::null_mut(),
            dw_reserved: 0,
            flags_ex: 0,
        };
        let ok = unsafe { GetSaveFileNameW(&mut ofn) };
        if ok == 0 {
            return None;
        }
        let path_str = wide_to_string(file_buf.as_ptr(), file_buf.len());
        let trimmed = path_str.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(std::path::PathBuf::from(trimmed))
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::WindowState;

    pub struct JobGuard;

    impl JobGuard {
        pub fn attach_current_process() -> Option<Self> {
            Some(Self)
        }
    }

    pub fn trim_working_set_safe() {}

    pub fn clamp_window_state(st: WindowState) -> WindowState {
        st
    }

    pub fn show_error_dialog(_title: &str, _text: &str) {}
    pub fn set_window_cloaked(_hwnd: isize, _cloaked: bool) {}
    pub fn pump_win32_messages() {}
    pub fn wait_pid_exit_with_pump(_pid: u32, _max_ms: u64) -> bool {
        true
    }
    pub fn set_oled_black_flag(_on: bool) {}
    pub fn set_oled_black(_hwnd: *mut core::ffi::c_void, _on: bool) {}
    pub fn set_appcommand_handler<F: Fn(u8) + Send + Sync + 'static>(_f: F) {}
    pub fn set_power_resume_handler<F: Fn() + Send + Sync + 'static>(_f: F) {}
    pub fn invalidate_hwnd(_hwnd: isize) {}
    pub fn default_downloads_dir() -> std::path::PathBuf {
        std::env::var_os("USERPROFILE")
            .map(|p| std::path::PathBuf::from(p).join("Downloads"))
            .unwrap_or_else(std::env::temp_dir)
    }
    pub fn pick_folder_dialog(_hwnd: isize, _title: &str) -> Option<std::path::PathBuf> {
        None
    }
    pub fn save_file_dialog(
        _hwnd: isize,
        _initial_dir: &super::Path,
        _default_name: &str,
    ) -> Option<std::path::PathBuf> {
        None
    }
    pub fn install_borderless_subclass(_hwnd: *mut core::ffi::c_void) {}
    pub fn get_fullscreen_size() -> Option<(u32, u32)> {
        None
    }
    pub fn atomic_write_file(path: &super::Path, data: &[u8]) -> bool {
        use std::io::Write;
        let Some(parent) = path.parent() else {
            return false;
        };
        let _ = super::fs::create_dir_all(parent);
        let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
            return false;
        };
        let tmp = parent.join(format!("{fname}.tmp.{}", std::process::id()));
        let wrote = (|| -> std::io::Result<()> {
            let mut f = super::fs::File::create(&tmp)?;
            f.write_all(data)?;
            f.sync_all()?;
            Ok(())
        })();
        if wrote.is_err() {
            let _ = super::fs::remove_file(&tmp);
            return false;
        }
        if super::fs::rename(&tmp, path).is_err() {
            let _ = super::fs::remove_file(&tmp);
            return false;
        }
        true
    }
    pub fn set_fullscreen_frame(_hwnd: *mut core::ffi::c_void, _on: bool) -> Option<(u32, u32)> {
        None
    }
}

#[cfg(target_os = "windows")]
pub use imp::{
    atomic_write_file, clamp_window_state, create_hglobal_istream, default_downloads_dir,
    get_fullscreen_size, install_borderless_subclass, invalidate_hwnd, pick_folder_dialog,
    pump_win32_messages, read_com_istream_limited, read_hglobal_istream, save_file_dialog,
    set_appcommand_handler, set_fullscreen_frame, set_oled_black, set_oled_black_flag,
    set_power_resume_handler, set_window_cloaked, show_error_dialog, trim_working_set_safe,
    wait_pid_exit_with_pump, JobGuard,
};

#[cfg(not(target_os = "windows"))]
pub use imp::{
    atomic_write_file, clamp_window_state, default_downloads_dir, get_fullscreen_size,
    install_borderless_subclass, invalidate_hwnd, pick_folder_dialog, pump_win32_messages,
    save_file_dialog, set_appcommand_handler, set_fullscreen_frame, set_oled_black,
    set_oled_black_flag, set_power_resume_handler, set_window_cloaked, show_error_dialog,
    trim_working_set_safe, wait_pid_exit_with_pump, JobGuard,
};
