//! Async length-prefixed frames over a byte stream.
//!
//! Unix sockets and Windows named pipes both carry the same `u32` little-endian
//! length plus a JSON-RPC payload. The Linux daemon keeps its own `calloop`
//! socket. This module is the transport the Windows daemon and the manager share.

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::ipc::{encode_frame, FrameDecoder};
use crate::Error;

/// Write one length-prefixed payload.
pub async fn write_payload<W>(writer: &mut W, payload: &[u8]) -> Result<(), Error>
where
    W: AsyncWrite + Unpin,
{
    let frame = encode_frame(payload)?;
    write_bytes(writer, &frame).await
}

/// Write bytes that are already a complete frame, or any other buffer.
pub async fn write_bytes<W>(writer: &mut W, bytes: &[u8]) -> Result<(), Error>
where
    W: AsyncWrite + Unpin,
{
    writer
        .write_all(bytes)
        .await
        .map_err(|err| Error::Io(err.to_string()))
}

/// Read one payload, appending into `decoder` until a frame is complete.
///
/// A closed stream is [`Error::Io`]. A length above the frame cap is the same
/// error [`FrameDecoder::next_payload`] returns, and the caller should drop
/// the connection.
pub async fn read_payload<R>(reader: &mut R, decoder: &mut FrameDecoder) -> Result<Vec<u8>, Error>
where
    R: AsyncRead + Unpin,
{
    let mut buf = [0u8; 8192];
    loop {
        if let Some(payload) = decoder.next_payload()? {
            return Ok(payload);
        }
        let read = reader
            .read(&mut buf)
            .await
            .map_err(|err| Error::Io(err.to_string()))?;
        if read == 0 {
            return Err(Error::Io("connection closed".to_owned()));
        }
        decoder.push(&buf[..read]);
    }
}

/// Bind a Unix socket, creating the parent directory when it is missing.
///
/// An existing socket file at `path` is removed only after confirming no live
/// daemon is listening on it. Parent directories are restricted to `0700` and
/// the socket file to `0600`.
#[cfg(unix)]
pub fn bind_unix(path: &std::path::Path) -> Result<tokio::net::UnixListener, Error> {
    use std::os::unix::fs::PermissionsExt;

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|err| Error::Io(err.to_string()))?;
            let _ = std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700));
        }
    }
    let listener = match tokio::net::UnixListener::bind(path) {
        Ok(listener) => listener,
        Err(err)
            if err.kind() == std::io::ErrorKind::AddrInUse
                || err.kind() == std::io::ErrorKind::AlreadyExists =>
        {
            match std::os::unix::net::UnixStream::connect(path) {
                Ok(_) => {
                    return Err(Error::Io(format!(
                        "daemon already listening on {}",
                        path.display()
                    )));
                }
                Err(probe) if probe.kind() == std::io::ErrorKind::WouldBlock => {
                    return Err(Error::Io(format!(
                        "daemon already listening on {}",
                        path.display()
                    )));
                }
                Err(_) => {
                    std::fs::remove_file(path).map_err(|err| Error::Io(err.to_string()))?;
                    tokio::net::UnixListener::bind(path)
                        .map_err(|err| Error::Io(err.to_string()))?
                }
            }
        }
        Err(err) => return Err(Error::Io(err.to_string())),
    };
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
        .map_err(|err| Error::Io(err.to_string()))?;
    Ok(listener)
}

/// One Windows named-pipe instance waiting for the next client.
///
/// Tokio's pipe server accepts a single connection. [`NamedPipeListener::accept`]
/// replaces it so the following client can connect.
#[cfg(windows)]
pub struct NamedPipeListener {
    name: String,
    server: Option<tokio::net::windows::named_pipe::NamedPipeServer>,
}

#[cfg(windows)]
impl NamedPipeListener {
    /// Bind `name`, which includes the `\\.\pipe\` prefix.
    ///
    /// Requires this process to be the first instance so a second daemon cannot
    /// share or hijack an active pipe.
    pub fn bind(name: &str) -> Result<Self, Error> {
        let server = open_server(name, true)?;
        Ok(Self {
            name: name.to_owned(),
            server: Some(server),
        })
    }

    /// Wait until a client connects and rearm the listener for the next one.
    ///
    /// The armed instance stays inside the listener while `connect` is pending,
    /// so dropping this future (a cancelled `tokio::select!` branch) leaves the
    /// listener usable. Taking the instance out first would lose it and every
    /// later call would return `named pipe listener is closed`.
    pub async fn accept(
        &mut self,
    ) -> Result<tokio::net::windows::named_pipe::NamedPipeServer, Error> {
        if self.server.is_none() {
            self.server = Some(open_server(&self.name, false)?);
        }
        let outcome = match self.server.as_ref() {
            Some(server) => server.connect().await,
            None => return Err(Error::Io("named pipe listener is closed".to_owned())),
        };
        if let Err(err) = outcome {
            // A failed connect leaves the instance unusable. Drop it so the
            // next call opens a fresh one.
            self.server = None;
            return Err(Error::Io(err.to_string()));
        }
        let connected = self
            .server
            .take()
            .ok_or_else(|| Error::Io("named pipe listener is closed".to_owned()))?;
        self.server = open_server(&self.name, false).ok();
        Ok(connected)
    }
}

#[cfg(windows)]
fn open_server(
    name: &str,
    first: bool,
) -> Result<tokio::net::windows::named_pipe::NamedPipeServer, Error> {
    let mut options = tokio::net::windows::named_pipe::ServerOptions::new();
    if first {
        options.first_pipe_instance(true);
    }
    options
        .create(name)
        .map_err(|err| Error::Io(err.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn length_prefix_roundtrip_on_a_duplex() {
        let (mut writer, mut reader) = tokio::io::duplex(256);
        let payload = br#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#;
        write_payload(&mut writer, payload).await.expect("write");
        let mut decoder = FrameDecoder::new();
        let got = read_payload(&mut reader, &mut decoder).await.expect("read");
        assert_eq!(got, payload);
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn a_cancelled_accept_keeps_the_listener_usable() {
        use tokio::net::windows::named_pipe::ClientOptions;

        let name = format!(r"\\.\pipe\iris-core-transport-{}", std::process::id());
        let mut listener = NamedPipeListener::bind(&name).expect("bind");

        // A select! branch that loses the race drops this future.
        let cancelled =
            tokio::time::timeout(std::time::Duration::from_millis(30), listener.accept()).await;
        assert!(cancelled.is_err(), "no client connected yet");

        let client = tokio::spawn(async move { ClientOptions::new().open(&name) });
        let server = tokio::time::timeout(std::time::Duration::from_secs(5), listener.accept())
            .await
            .expect("accept must not hang after a cancelled call")
            .expect("accept");
        drop(server);
        let _ = client.await.expect("client task");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn unix_bind_accepts_one_frame() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "iris-core-transport-{}-{nanos}.sock",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let listener = bind_unix(&path).expect("bind");
        let path_for_client = path.clone();
        let client = tokio::spawn(async move {
            let mut stream = tokio::net::UnixStream::connect(&path_for_client)
                .await
                .expect("connect");
            write_payload(&mut stream, b"{\"ok\":true}")
                .await
                .expect("write");
        });
        let (mut stream, _) = listener.accept().await.expect("accept");
        let mut decoder = FrameDecoder::new();
        let payload = read_payload(&mut stream, &mut decoder).await.expect("read");
        assert_eq!(payload, b"{\"ok\":true}");
        client.await.expect("client");
        let _ = std::fs::remove_file(&path);
    }
}
