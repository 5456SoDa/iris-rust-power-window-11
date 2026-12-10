//! Pipe access control for the Windows daemon.
//!
//! Builds a `SECURITY_ATTRIBUTES` whose descriptor grants full control to
//! SYSTEM and Administrators, and full control to the current user, looked
//! up by real SID from the process token. An elevated daemon therefore still
//! accepts the unelevated manager of the same user, so the manager can ping
//! it and shut it down. Other users get nothing: the DACL has no `AU`, `WD`,
//! or `IU` entry.
//!
//! This module is the one place in the crate allowed to use `unsafe`: every
//! block documents the pointer it touches.

#![allow(unsafe_code)]

use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// Build a `SECURITY_ATTRIBUTES` for a named pipe.
///
/// On success returns `Some(attrs_ptr)` where `attrs_ptr` is a heap
/// `*mut SECURITY_ATTRIBUTES` whose `lpSecurityDescriptor` owns an OS
/// allocation made by `ConvertStringSecurityDescriptorToSecurityDescriptorW`.
/// Ownership of both allocations transfers to the caller, who must pass the
/// pointer to [`free_pipe_security`] after the create call returns. Windows
/// copies the descriptor into the pipe object, so the allocation must only
/// outlive the create call.
///
/// Returns `None` on any failure; the caller then falls back to the default
/// (owner-only) descriptor.
pub fn pipe_security_attributes() -> Option<*mut std::ffi::c_void> {
    let sid = current_user_sid_sddl()?;
    let sddl = format!("D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GA;;;{sid})");
    let mut wide: Vec<u16> = sddl.encode_utf16().chain(std::iter::once(0)).collect();

    let mut descriptor = windows::Win32::Security::PSECURITY_DESCRIPTOR(std::ptr::null_mut());
    // Safety: `wide` is a NUL-terminated UTF-16 string that outlives this
    // call. `&mut descriptor` matches the `*mut *mut` out-parameter. On
    // success the OS owns the allocation; we take it into the heap attrs
    // below and the caller frees it via `free_pipe_security`.
    let converted = unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            windows::core::PCWSTR(wide.as_mut_ptr()),
            SDDL_REVISION_1,
            &mut descriptor,
            None,
        )
    };
    converted.ok()?;
    if descriptor.0.is_null() {
        return None;
    }

    let attrs = Box::new(windows::Win32::Security::SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<windows::Win32::Security::SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: descriptor.0,
        bInheritHandle: windows::Win32::Foundation::BOOL(0),
    });
    Some(Box::into_raw(attrs) as *mut std::ffi::c_void)
}

/// Free a pointer returned by [`pipe_security_attributes`]: releases the
/// descriptor allocation with `LocalFree`, then the heap `SECURITY_ATTRIBUTES`.
pub fn free_pipe_security(attrs: *mut std::ffi::c_void) {
    if attrs.is_null() {
        return;
    }
    // Safety: `attrs` came from `Box::into_raw` in `pipe_security_attributes`.
    let boxed = unsafe {
        Box::from_raw(attrs as *mut windows::Win32::Security::SECURITY_ATTRIBUTES)
    };
    if !boxed.lpSecurityDescriptor.is_null() {
        // Safety: the descriptor was allocated by the OS converter with
        // LocalAlloc semantics, and this is its only owner.
        unsafe {
            let _ = LocalFree(HLOCAL(boxed.lpSecurityDescriptor));
        }
    }
}

/// The current process user's SID as an SDDL string (`S-1-5-21-...`).
fn current_user_sid_sddl() -> Option<String> {
    unsafe {
        let mut token = HANDLE::default();
        // Safety: `GetCurrentProcess` returns a pseudo-handle that never
        // needs closing; `OpenProcessToken` fills `token` on success.
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).ok()?;
        let result = current_user_sid_from_token(token);
        let _ = CloseHandle(token);
        result
    }
}

fn current_user_sid_from_token(token: HANDLE) -> Option<String> {
    unsafe {
        let mut needed: u32 = 0;
        // First call with a zero buffer only asks for the required size; the
        // error here is expected and ignored.
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut needed);
        if needed == 0 {
            return None;
        }
        let mut buffer = vec![0u8; needed as usize];
        // Safety: `buffer` is `needed` bytes and outlives the call. The
        // TOKEN_USER inside it points at a SID owned by the same buffer.
        GetTokenInformation(
            token,
            TokenUser,
            Some(buffer.as_mut_ptr() as *mut std::ffi::c_void),
            needed,
            &mut needed,
        )
        .ok()?;
        let user = &*(buffer.as_ptr() as *const TOKEN_USER);
        let sid = user.User.Sid;
        if sid.0.is_null() {
            return None;
        }
        let mut sid_string = windows::core::PWSTR::null();
        // Safety: `sid` points into `buffer`, which outlives this call. The
        // converter allocates the string with LocalAlloc semantics.
        ConvertSidToStringSidW(sid, &mut sid_string).ok()?;
        if sid_string.is_null() {
            return None;
        }
        let text = sid_string.to_string().ok()?;
        let _ = LocalFree(HLOCAL(sid_string.as_ptr() as *mut _));
        if text.is_empty() {
            None
        } else {
            Some(text)
        }
    }
}
