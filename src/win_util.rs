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

    type Handle = *mut c_void;

    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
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
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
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
        fn CloseHandle(handle: Handle) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn MonitorFromRect(rc: *const Rect, flags: u32) -> Handle;
        fn GetMonitorInfoW(monitor: Handle, info: *mut MonitorInfo) -> i32;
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
                info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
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
    struct Point {
        x: i32,
        y: i32,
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
    pub fn pump_win32_messages() {}
}

pub use imp::{
    clamp_window_state, pump_win32_messages, show_error_dialog, trim_working_set_safe, JobGuard,
};
