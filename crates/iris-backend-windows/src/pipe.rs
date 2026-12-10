//! Windows named-pipe listener for the Iris IPC transport.
//!
//! One instance at a time; `accept` rearms the listener so the next client
//! can connect. The pipe is created by `pipe_create` with a security
//! descriptor that admits the current user even when the daemon runs
//! elevated (see `pipe_security`).

#![allow(unsafe_code)]



/// One Windows named-pipe instance waiting for the next client.
///
/// Tokio's pipe server accepts a single connection. [`NamedPipeListener::accept`]
/// replaces it so the following client can connect.
pub struct NamedPipeListener {
    name: String,
    server: Option<tokio::net::windows::named_pipe::NamedPipeServer>,
}

impl NamedPipeListener {
    /// Bind `name`, which includes the `\\.\pipe\` prefix.
    ///
    /// Requires this process to be the first instance so a second daemon cannot
    /// share or hijack an active pipe.
    pub fn bind(name: &str) -> std::io::Result<Self> {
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
    ) -> std::io::Result<tokio::net::windows::named_pipe::NamedPipeServer> {
        if self.server.is_none() {
            self.server = Some(open_server(&self.name, false)?);
        }
        let outcome = match self.server.as_ref() {
            Some(server) => server.connect().await,
            None => {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Other,
                    "named pipe listener is closed",
                ))
            }
        };
        if let Err(err) = outcome {
            // A failed connect leaves the instance unusable. Drop it so the
            // next call opens a fresh one.
            self.server = None;
            return Err(err);
        }
        let connected = self.server.take().ok_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::Other, "named pipe listener is closed")
        })?;
        self.server = open_server(&self.name, false).ok();
        Ok(connected)
    }
}

fn open_server(
    name: &str,
    first: bool,
) -> std::io::Result<tokio::net::windows::named_pipe::NamedPipeServer> {
    let handle = crate::pipe_create::create_named_pipe_server(name, first)?;
    // SAFETY: `handle` is a fresh overlapped pipe instance created just
    // above (or null-checked in the backend). The caller owns it; tokio
    // takes ownership from here and closes it on drop.
    let server = unsafe {
        tokio::net::windows::named_pipe::NamedPipeServer::from_raw_handle(
            handle as std::os::windows::io::RawHandle,
        )
    }?;
    Ok(server)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_cancelled_accept_keeps_the_listener_usable() {
        use tokio::net::windows::named_pipe::ClientOptions;

        let name = format!(r"\\.\pipe\iris-backend-pipe-{}", std::process::id());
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
}
