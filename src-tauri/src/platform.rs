//! Native Windows platform helpers (zero external process spawning, zero console flashes):
//! 1. Registry HKCU Run auto-start toggle.
//! 2. Native Shell_NotifyIconW (NIF_INFO) desktop notifications that work reliably for
//!    standalone portable `.exe` apps without requiring an installer or AUMID shortcut.

#[cfg(windows)]
mod imp {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::thread;
    use std::time::Duration;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
        HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
    };
    use windows_sys::Win32::UI::Shell::{
        ExtractIconW, Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_TIP, NIIF_INFO,
        NIIF_RESPECT_QUIET_TIME, NIM_ADD, NIM_DELETE, NIM_MODIFY, NOTIFYICONDATAW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyIcon, DestroyWindow, LoadIconW, HWND_MESSAGE, IDI_APPLICATION,
    };

    const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const RUN_VALUE_NAME: &str = "SCUTScoreAssistant";
    static NOTIFY_ID_SEQ: AtomicU32 = AtomicU32::new(7100);

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    fn copy_wide_into(buf: &mut [u16], text: &str) {
        buf.fill(0);
        let limit = buf.len().saturating_sub(1);
        for (slot, unit) in buf
            .iter_mut()
            .take(limit)
            .zip(OsStr::new(text).encode_wide())
        {
            *slot = unit;
        }
    }

    pub fn set_auto_start(enabled: bool) -> Result<(), String> {
        let subkey = to_wide_null(RUN_KEY_PATH);
        let value_name = to_wide_null(RUN_VALUE_NAME);
        let mut hkey = null_mut();

        let open_res =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_WRITE, &mut hkey) };
        if open_res != ERROR_SUCCESS {
            return Err(format!("无法打开开机自启注册表项（错误码 {open_res}）"));
        }

        let result = if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("无法获取程序路径：{e}"))?
                .to_string_lossy()
                .to_string();
            let clean_exe = exe.strip_prefix(r"\\?\").unwrap_or(&exe);
            let cmd = format!("\"{clean_exe}\"");
            let data = to_wide_null(&cmd);
            let byte_len = (data.len() * std::mem::size_of::<u16>()) as u32;
            let set_res = unsafe {
                RegSetValueExW(
                    hkey,
                    value_name.as_ptr(),
                    0,
                    REG_SZ,
                    data.as_ptr() as *const u8,
                    byte_len,
                )
            };
            if set_res == ERROR_SUCCESS {
                Ok(())
            } else {
                Err(format!("写入开机自启失败（错误码 {set_res}）"))
            }
        } else {
            let del_res = unsafe { RegDeleteValueW(hkey, value_name.as_ptr()) };
            // ERROR_FILE_NOT_FOUND (2) is fine when already disabled
            if del_res == ERROR_SUCCESS || del_res == 2 {
                Ok(())
            } else {
                Err(format!("移除开机自启失败（错误码 {del_res}）"))
            }
        };

        unsafe {
            RegCloseKey(hkey);
        }
        result
    }

    pub fn is_auto_start_enabled() -> bool {
        let subkey = to_wide_null(RUN_KEY_PATH);
        let value_name = to_wide_null(RUN_VALUE_NAME);
        let mut hkey = null_mut();
        let open_res =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) };
        if open_res != ERROR_SUCCESS {
            return false;
        }
        let mut size: u32 = 0;
        let query_res = unsafe {
            RegQueryValueExW(
                hkey,
                value_name.as_ptr(),
                null_mut(),
                null_mut(),
                null_mut(),
                &mut size,
            )
        };
        unsafe {
            RegCloseKey(hkey);
        }
        query_res == ERROR_SUCCESS && size > 0
    }

    /// Shows a native Windows toast/balloon notification on a short-lived background thread
    /// without spawning any external shell process.
    pub fn show_desktop_notification(title: &str, message: &str) -> Result<(), String> {
        let title = title.to_string();
        let message = message.to_string();
        let uid = NOTIFY_ID_SEQ.fetch_add(1, Ordering::Relaxed);

        thread::spawn(move || unsafe {
            let class_name = to_wide_null("STATIC");
            let win_name = to_wide_null("SCUTScoreNotifyHost");
            let hinst = GetModuleHandleW(null());
            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                win_name.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                null_mut(),
                hinst,
                null(),
            );
            if hwnd.is_null() {
                return;
            }

            let mut owns_icon = false;
            let hicon = if let Ok(exe) = std::env::current_exe() {
                let wide = to_wide_null(&exe.to_string_lossy());
                let extracted = ExtractIconW(hinst, wide.as_ptr(), 0);
                if !extracted.is_null() && extracted as usize != 1 {
                    owns_icon = true;
                    extracted
                } else {
                    LoadIconW(null_mut(), IDI_APPLICATION)
                }
            } else {
                LoadIconW(null_mut(), IDI_APPLICATION)
            };

            let mut nid: NOTIFYICONDATAW = std::mem::zeroed();
            nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
            nid.hWnd = hwnd;
            nid.uID = uid;
            nid.uFlags = NIF_ICON | NIF_TIP;
            nid.hIcon = hicon;
            copy_wide_into(&mut nid.szTip, "SCUT 成绩助手");

            if Shell_NotifyIconW(NIM_ADD, &nid) != 0 {
                nid.uFlags = NIF_INFO | NIF_ICON | NIF_TIP;
                nid.dwInfoFlags = NIIF_INFO | NIIF_RESPECT_QUIET_TIME;
                copy_wide_into(&mut nid.szInfoTitle, &title);
                copy_wide_into(&mut nid.szInfo, &message);
                let _ = Shell_NotifyIconW(NIM_MODIFY, &nid);

                // Keep briefly so Windows Shell finishes dispatching toast into Action Center
                thread::sleep(Duration::from_secs(6));
                let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
            }

            if owns_icon {
                DestroyIcon(hicon);
            }
            DestroyWindow(hwnd);
        });

        Ok(())
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn set_auto_start(_enabled: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn is_auto_start_enabled() -> bool {
        false
    }
    pub fn show_desktop_notification(_title: &str, _message: &str) -> Result<(), String> {
        Ok(())
    }
}

pub use imp::{is_auto_start_enabled, set_auto_start, show_desktop_notification};
