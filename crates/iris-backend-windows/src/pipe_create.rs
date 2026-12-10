//! `CreateNamedPipeW` with the options tokio's `ServerOptions` used for the
//! Iris pipe: byte mode, 64 KiB buffers, unlimited instances, remote clients
//! rejected, overlapped. The only addition is the security descriptor from
//! `pipe_security`, so an elevated daemon still admits the unelevated
//! manager of the same user.

#![allow(unsafe_code)]

use windows::Win32::System::Pipes::CreateNamedPipeW;

use crate::pipe_security::{free_pipe_security, pipe_security_attributes};

/// Create one named-pipe server instance, with the same options
/// [`iris-core`]'s transport used before: byte mode, 64 KiB buffers,
/// unlimited instances, remote clients rejected.
///
/// When a security descriptor can be built it is attached; otherwise the
/// pipe falls back to the default owner-only descriptor. `first_instance`
/// maps to `FILE_FLAG_FIRST_PIPE_INSTANCE` (only the first binding of the
/// process may set it).
///
/// Returns the raw handle. The caller owns it and must close it; tokio's
/// `NamedPipeServer` wraps it on the caller side.
pub fn create_named_pipe_server(
    name: &str,
    first_instance: bool,
) -> std::io::Result<*mut std::ffi::c_void> {
    pipe_server_create(name, first_instance)
}

pub(crate) fn pipe_server_create(
    name: &str,
    first_instance: bool,
) -> std::io::Result<*mut std::ffi::c_void> {
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();

    const PIPE_ACCESS_DUPLEX: u32 = 0x0000_0003;
    const PIPE_TYPE_BYTE: u32 = 0x0000_0000;
    const PIPE_READMODE_BYTE: u32 = 0x0000_0000;
    const PIPE_WAIT: u32 = 0x0000_0000;
    const PIPE_REJECT_REMOTE_CLIENTS: u32 = 0x0000_0008;
    const PIPE_UNLIMITED_INSTANCES: u32 = 255;
    const FILE_FLAG_OVERLAPPED: u32 = 0x4000_0000;
    const FILE_FLAG_FIRST_PIPE_INSTANCE: u32 = 0x0008_0000;

    let mut open_mode = PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED;
    if first_instance {
        open_mode |= FILE_FLAG_FIRST_PIPE_INSTANCE;
    }
    let pipe_mode = PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS;

    let attrs = pipe_security_attributes();
    let attrs_arg = attrs.map(|p| p as *const windows::Win32::Security::SECURITY_ATTRIBUTES);
    // Safety: `wide` outlives the call. When `attrs` is Some it points at a
    // heap SECURITY_ATTRIBUTES owned by pipe_security; it stays alive until
    // after CreateNamedPipeW returns because Windows copies the descriptor
    // into the pipe object. `free_pipe_security` releases it on every path.
    let handle = unsafe {
        CreateNamedPipeW(
            windows::core::PCWSTR(wide.as_ptr()),
            windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(open_mode),
            windows::Win32::System::Pipes::NAMED_PIPE_MODE(pipe_mode),
            PIPE_UNLIMITED_INSTANCES,
            65536,
            65536,
            0,
            attrs_arg,
        )
    };
    if let Some(attrs) = attrs {
        free_pipe_security(attrs);
    }
    if handle.is_invalid() {
        return Err(std::io::Error::last_os_error());
    }
    Ok(handle.0)
}
