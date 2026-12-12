//! Named-pipe IPC and the Win32 wallpaper tick.
//!
//! The current-thread runtime owns the pipe accepts, the replies, and the
//! 16 ms message pump. WASAPI runs on its own thread. Each slot drops its
//! wgpu surface before its HWND.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use iris_backend_windows::{
    enable_dpi_awareness, enumerate_monitors, pump_messages, DesktopWindow, DisplayMonitor,
    Loopback, NamedPipeListener, PumpEvent,
};
use iris_core::ipc::IpcErrorBody;
use iris_core::{
    read_payload, write_bytes, FrameDecoder, IpcCall, IpcEndpoint, IpcRequest, IpcResponse,
    playlist_next_index, MonitorInfo, MonitorTarget, PlaylistStatus, RequestId, ResponseBody,
    RunState, ScaleMode, WallpaperConfig, WallpaperSource, WallpaperStatus, PROTOCOL_VERSION,
};
use iris_pkg::DecodedTexture;
use iris_render::{DrawParams, RenderContext, SceneDraw, WallpaperSurface, YuvFrame, YuvMatrix, YuvPlane};
use iris_scene::{AudioEngine, ScenePackage, SceneRuntime};
use iris_video::{GifPlayer, PlaybackOptions, VideoPlayer};
use std::path::PathBuf;
use tokio::sync::{mpsc, oneshot};

use crate::error::Error;
use crate::load::{load_source, prepare_scene};

struct Slot {
    surface: WallpaperSurface,
    window: DesktopWindow,
    index: u32,
    device_name: String,
    primary: bool,
    config: WallpaperConfig,
    asset: Asset,
    fit: iris_render::Fit,
    state: RunState,
    message: Option<String>,
    user_paused: bool,
    auto_paused: bool,
    elapsed: f32,
    last_present: Option<Instant>,
    dirty: bool,
    media_origin: Option<Instant>,
}

struct MediaClock {
    origin: Instant,
    paused_at: Option<Instant>,
    paused_for: Duration,
    rate: f32,
}

impl MediaClock {
    fn new(rate: f32) -> Self {
        Self {
            origin: Instant::now(),
            paused_at: None,
            paused_for: Duration::ZERO,
            rate,
        }
    }

    fn pause(&mut self) {
        if self.paused_at.is_none() {
            self.paused_at = Some(Instant::now());
        }
    }

    fn resume(&mut self) {
        if let Some(at) = self.paused_at.take() {
            self.paused_for += at.elapsed();
        }
    }

    /// Fold the current pause span into `paused_for` and start a new one.
    /// Used after resume from suspend: the clock ran through sleep, so the
    /// slept time must not jump the media forward when playback restarts.
    fn rebase(&mut self) {
        self.resume();
        self.pause();
    }

    fn seconds(&self) -> f64 {
        let end = self.paused_at.unwrap_or_else(Instant::now);
        let elapsed = end
            .saturating_duration_since(self.origin)
            .saturating_sub(self.paused_for);
        elapsed.as_secs_f64() * f64::from(self.rate)
    }
}

struct GifAsset {
    player: Arc<GifPlayer>,
    clock: MediaClock,
    shown_index: usize,
}

struct SceneAsset {
    package: Arc<ScenePackage>,
    runtime: SceneRuntime,
}

enum Asset {
    Still(Arc<DecodedTexture>),
    Scene(SceneAsset),
    Video(VideoAsset),
    Gif(GifAsset),
}

struct VideoAsset {
    player: VideoPlayer,
    last_shown_pts: Option<f64>,
    // path + options kept so each monitor opens its own decoder (own ring)
    path: PathBuf,
    options: PlaybackOptions,
    clock: MediaClock,
    image_width: u32,
    image_height: u32,
}

struct App {
    slots: HashMap<String, Slot>,
    gpu: Option<RenderContext>,
    monitors: Vec<DisplayMonitor>,
    broadcast: Option<WallpaperConfig>,
    running: bool,
    pointer: [f32; 2],
    telemetry: iris_telemetry::Hub,
    pause_on_fullscreen: bool,
    pause_on_game: bool,
    webs: HashMap<String, crate::loader::WebSlot>,
    web_broadcast: Option<WallpaperConfig>,
    /// The last wallpaper that was saved and must come back after a restart.
    restore: Option<PendingRestore>,
    /// Daemon-owned rotation list. The timer ticks here, so rotation keeps
    /// working when the manager window is closed.
    playlist: Option<PlaylistState>,
    /// Latest lock probe result, refreshed once a second.
    locked_now: bool,
    suspended_now: bool,
    lock_checked_at: Instant,
}

struct PlaylistState {
    items: Vec<WallpaperConfig>,
    interval_secs: u64,
    shuffle: bool,
    enabled: bool,
    current: Option<usize>,
    next_due: Option<Instant>,
}

/// A saved wallpaper that is tried again until the desktop can show it.
struct PendingRestore {
    config: WallpaperConfig,
    next: Instant,
    attempts: u32,
}

/// How often and how long the daemon retries the saved wallpaper at startup.
const RESTORE_INTERVAL: Duration = Duration::from_secs(1);
const RESTORE_ATTEMPTS: u32 = 60;
/// The lock probe opens the input desktop, so it runs once a second, not a frame.
const LOCK_PROBE_INTERVAL: Duration = Duration::from_millis(1000);

struct Pending {
    payload: Vec<u8>,
    reply: oneshot::Sender<(Vec<u8>, oneshot::Sender<()>)>,
}

pub(crate) fn serve(config: iris_core::DaemonConfig) -> Result<(), Error> {
    enable_dpi_awareness();
    let name = match config.endpoint {
        IpcEndpoint::NamedPipe { name } => name,
        IpcEndpoint::Unix { path } => {
            return Err(Error::Unsupported(format!(
                "unix socket is not supported: {}",
                path.display()
            )));
        }
    };
    let pause_on_fullscreen = config.pause_on_fullscreen;
    let pause_on_game = config.pause_on_game;
    let restore_wallpaper = config.restore_wallpaper;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_io()
        .enable_time()
        .build()
        .map_err(|err| Error::Io(err.to_string()))?;
    runtime.block_on(serve_async(
        name,
        pause_on_fullscreen,
        pause_on_game,
        restore_wallpaper,
    ))
}

async fn serve_async(
    name: String,
    pause_on_fullscreen: bool,
    pause_on_game: bool,
    restore_wallpaper: bool,
) -> Result<(), Error> {
    let engine = AudioEngine::shared();
    let _loopback = Loopback::start(move |samples, rate| engine.push_loopback(samples, rate));
    let message_window = match DesktopWindow::message_window() {
        Ok(window) => Some(window),
        Err(err) => {
            tracing::warn!("message window: {err}");
            None
        }
    };
    let monitors = match enumerate_monitors() {
        Ok(monitors) => monitors,
        Err(err) => {
            tracing::warn!("monitor enumeration: {err}");
            Vec::new()
        }
    };
    let mut listener =
        NamedPipeListener::bind(&name).map_err(|err| Error::Io(err.to_string()))?;
    let (inbound_tx, mut inbound_rx) = mpsc::channel::<Pending>(32);
    let mut clients = Vec::new();
    let mut app = App {
        slots: HashMap::new(),
        gpu: None,
        monitors,
        broadcast: None,
        running: true,
        pointer: [0.0, 0.0],
        telemetry: iris_telemetry::Hub::start(iris_telemetry::DEFAULT_INTERVAL),
        pause_on_fullscreen,
        pause_on_game,
        webs: HashMap::new(),
        web_broadcast: None,
        restore: None,
        playlist: None,
        locked_now: false,
        suspended_now: false,
        lock_checked_at: Instant::now(),
    };
    app.sync_outputs();
    tracing::info!("listening on {name}");

    // At sign-in the desktop and Explorer may not exist yet, so a single apply
    // fails and the wallpaper would be lost. `restore_step` retries in `tick`.
    if restore_wallpaper {
        app.restore = load_active().map(|config| PendingRestore {
            config,
            next: Instant::now(),
            attempts: 0,
        });
    }

    // The frame timer is adaptive: see `App::frame_period`.
    let mut next_frame = tokio::time::Instant::now();

    loop {
        tokio::select! {
            biased;
            // The frame timer comes first: a stream of IPC calls must not keep
            // a playing wallpaper from presenting.
            _ = tokio::time::sleep_until(next_frame) => {
                app.tick();
                next_frame = tokio::time::Instant::now() + app.frame_period();
            }
            accepted = listener.accept() => {
                match accepted {
                    Ok(stream) => {
                        clients.retain(|handle: &tokio::task::JoinHandle<()>| !handle.is_finished());
                        let tx = inbound_tx.clone();
                        clients.push(tokio::spawn(async move {
                            client_task(stream, tx).await;
                        }));
                    }
                    Err(err) => {
                        // A failed accept must not turn the loop into a spin.
                        tracing::warn!("named pipe accept: {err}");
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                }
            }
            pending = inbound_rx.recv() => {
                let Some(pending) = pending else {
                    break;
                };
                let frame = app.handle_payload(&pending.payload);
                // A call can assign or replace a wallpaper. Paint it now, not
                // at the end of the idle period.
                next_frame = tokio::time::Instant::now();
                let shutdown = !app.running;
                let (done_tx, done_rx) = oneshot::channel();
                if pending.reply.send((frame, done_tx)).is_err() {
                    if shutdown {
                        break;
                    }
                    continue;
                }
                if shutdown {
                    let _ = done_rx.await;
                    break;
                }
            }
        }
    }

    drop(app);
    drop(message_window);
    for client in clients {
        client.abort();
    }
    Ok(())
}

async fn client_task(
    mut stream: tokio::net::windows::named_pipe::NamedPipeServer,
    inbound: mpsc::Sender<Pending>,
) {
    let mut decoder = FrameDecoder::new();
    loop {
        let payload = match read_payload(&mut stream, &mut decoder).await {
            Ok(payload) => payload,
            Err(_) => break,
        };
        let (reply_tx, reply_rx) = oneshot::channel();
        if inbound
            .send(Pending {
                payload,
                reply: reply_tx,
            })
            .await
            .is_err()
        {
            break;
        }
        let Ok((frame, done_tx)) = reply_rx.await else {
            break;
        };
        if !frame.is_empty() {
            let _ = write_bytes(&mut stream, &frame).await;
        }
        let _ = done_tx.send(());
    }
}

impl App {
    /// Delay before the next frame.
    ///
    /// A playing scene or web wallpaper needs 16 ms. A still image is drawn
    /// once, and a slot that still needs its first frame waits for nothing.
    /// Otherwise the loop polls 5 times a second, which is enough to notice a
    /// display change or an Explorer restart without waking the CPU 60 times
    /// a second.
    fn frame_period(&self) -> Duration {
        let animating = self.slots.values().any(|slot| {
            slot.state == RunState::Playing
                && matches!(
                    slot.asset,
                    Asset::Scene(_) | Asset::Video(_) | Asset::Gif(_)
                )
        }) || self
            .webs
            .values()
            .any(|slot| slot.state == RunState::Playing);
        if animating {
            Duration::from_millis(16)
        } else if self
            .slots
            .values()
            .any(|slot| needs_frame(slot.dirty, slot.state))
        {
            Duration::ZERO
        } else {
            Duration::from_millis(200)
        }
    }

    /// Monitor rectangles for the telemetry sampler. Called whenever the
    /// monitor list changes so coverage is judged per output.
    fn sync_outputs(&self) {
        self.telemetry.set_outputs(
            self.monitors
                .iter()
                .map(|monitor| iris_telemetry::PixelRect {
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width_px as i32,
                    height: monitor.height_px as i32,
                })
                .collect(),
        );
    }

    /// Coverage of one named output. Unknown output: global fallback.
    fn output_covered(&self, device_name: &str, locked: bool) -> bool {
        if locked {
            return true;
        }
        let rect = self
            .monitors
            .iter()
            .find(|monitor| monitor.device_name == device_name)
            .map(|monitor| iris_telemetry::PixelRect {
                x: monitor.x,
                y: monitor.y,
                width: monitor.width_px as i32,
                height: monitor.height_px as i32,
            });
        match rect {
            Some(rect) => self.telemetry.is_output_covered(rect),
            None => self.telemetry.is_fullscreen_app_active(),
        }
    }

    fn tick(&mut self) {
        self.playlist_step();
        self.restore_step();
        match pump_messages() {
            PumpEvent::DisplayChange => self.hotplug(),
            PumpEvent::ExplorerRestart => self.reattach_desktop(),
            PumpEvent::PowerSuspend => {
                self.suspended_now = true;
                tracing::info!("machine suspending; wallpaper paused");
            }
            PumpEvent::PowerResume => {
                self.suspended_now = false;
                tracing::info!("machine resumed; wallpaper policy re-evaluated");
                // Clocks kept running through sleep. Restart the media
                // origin so a resumed video continues where it stopped
                // instead of jumping by the slept duration.
                self.rebase_clocks();
            }
            PumpEvent::None => {}
        }
        // Nothing is assigned: keep the message pump alive and do no frame work.
        if self.slots.is_empty() && self.webs.is_empty() {
            return;
        }
        self.apply_context();
        let pointer = self.pointer;
        let on_battery = self.telemetry.snapshot().on_battery;
        let telemetry = crate::policy::telemetry_frame(&self.telemetry);
        for slot in self.slots.values_mut() {
            present(slot, pointer, on_battery, telemetry);
        }
        self.pump_webs();
    }

    fn reattach_desktop(&mut self) {
        let positions: HashMap<String, &DisplayMonitor> = self
            .monitors
            .iter()
            .map(|monitor| (monitor.device_name.clone(), monitor))
            .collect();
        for slot in self.slots.values_mut() {
            if let Err(err) = slot.window.attach_desktop() {
                tracing::warn!("reattach {}: {err}", slot.device_name);
            }
            if let Some(monitor) = positions.get(&slot.device_name) {
                let _ =
                    slot.window
                        .move_to(monitor.x, monitor.y, monitor.width_px, monitor.height_px);
            }
            slot.dirty = true;
        }
        for slot in self.webs.values_mut() {
            slot.instance.reattach();
            if let Some(monitor) = positions.get(&slot.connector) {
                slot.instance.place(iris_web::Bounds {
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width_px,
                    height: monitor.height_px,
                });
            }
        }
    }

    /// Apply the saved wallpaper again until it works or the retries run out.
    fn restore_step(&mut self) {
        let Some(pending) = self.restore.as_ref() else {
            return;
        };
        if Instant::now() < pending.next {
            return;
        }
        let config = pending.config.clone();
        let attempts = pending.attempts + 1;
        match self.apply(config) {
            Ok(_) => {
                tracing::info!("restored the saved wallpaper");
                self.restore = None;
            }
            Err(err) => {
                if attempts >= RESTORE_ATTEMPTS {
                    tracing::warn!("restore wallpaper gave up: {err}");
                    self.restore = None;
                } else {
                    tracing::debug!("restore wallpaper retry {attempts}/{RESTORE_ATTEMPTS}: {err}");
                    if let Some(pending) = self.restore.as_mut() {
                        pending.attempts = attempts;
                        pending.next = Instant::now() + RESTORE_INTERVAL;
                    }
                }
            }
        }
    }

    /// True while Windows shows the lock screen. Refreshed once a second.
    fn locked(&mut self) -> bool {
        let now = Instant::now();
        if now.duration_since(self.lock_checked_at) >= LOCK_PROBE_INTERVAL {
            self.lock_checked_at = now;
            self.locked_now = iris_backend_windows::session_locked();
        }
        self.locked_now
    }

    fn apply_context(&mut self) {
        // A locked screen or a suspended machine is not visible, so every
        // wallpaper sleeps unconditionally. A fullscreen or fully occluded
        // window only pauses the output it actually covers.
        let locked = self.locked();
        let suspended = self.suspended_now;
        let daemon_fullscreen = self.pause_on_fullscreen;
        let daemon_game = self.pause_on_game;
        let names: Vec<String> = self.slots.keys().cloned().collect();
        for name in names {
            let covered = self.output_covered(&name, locked);
            let Some(slot) = self.slots.get_mut(&name) else {
                continue;
            };
            let want = crate::policy::want_pause(daemon_fullscreen, daemon_game, &slot.config, covered, locked, suspended);
            let playing = slot.state == RunState::Playing;
            match crate::policy::context_step(slot.user_paused, slot.auto_paused, playing, want) {
                crate::policy::ContextStep::Hold => {}
                crate::policy::ContextStep::AutoPause => {
                    slot.state = RunState::Paused;
                    slot.auto_paused = true;
                    pause_media(&mut slot.asset);
                }
                crate::policy::ContextStep::AutoResume => {
                    slot.auto_paused = false;
                    if slot.state == RunState::Paused {
                        slot.state = RunState::Playing;
                        slot.last_present = None;
                        slot.media_origin = None;
                        slot.dirty = true;
                        resume_media(&mut slot.asset);
                    }
                }
            }
        }
        self.sync_webs();
    }

    fn sync_webs(&mut self) {
        let locked = self.locked();
        let suspended = self.suspended_now;
        let daemon_fullscreen = self.pause_on_fullscreen;
        let daemon_game = self.pause_on_game;
        let names: Vec<String> = self.webs.keys().cloned().collect();
        for name in names {
            let covered = self.output_covered(&name, locked);
            if let Some(slot) = self.webs.get_mut(&name) {
                crate::loader::apply_policy(slot, covered, daemon_fullscreen, daemon_game, locked, suspended);
            }
        }
    }

    /// Restart every media clock after resume. Slots were auto-paused while
    /// suspended; rebasing keeps the paused point after the sleep span.
    fn rebase_clocks(&mut self) {
        for slot in self.slots.values_mut() {
            match &mut slot.asset {
                Asset::Video(video) => video.clock.rebase(),
                Asset::Gif(gif) => gif.clock.rebase(),
                Asset::Still(_) | Asset::Scene(_) => {}
            }
            slot.media_origin = None;
            slot.last_present = None;
        }
    }

    fn playlist_status(&self) -> PlaylistStatus {
        match &self.playlist {
            None => PlaylistStatus::empty(),
            Some(state) => PlaylistStatus {
                enabled: state.enabled && !state.items.is_empty(),
                count: state.items.len(),
                current_index: state.current,
                current_id: state
                    .current
                    .and_then(|index| state.items.get(index))
                    .map(|config| config.id.clone()),
                next_in_secs: match (state.enabled, state.next_due) {
                    (true, Some(due)) => Some(
                        due.saturating_duration_since(Instant::now())
                            .as_secs(),
                    ),
                    _ => None,
                },
                interval_secs: state.interval_secs,
            },
        }
    }

    fn set_playlist(
        &mut self,
        items: Vec<WallpaperConfig>,
        interval_secs: u64,
        shuffle: bool,
        enabled: bool,
    ) -> Result<ResponseBody, Error> {
        let current = self
            .playlist
            .as_ref()
            .and_then(|state| state.current)
            .filter(|index| *index < items.len());
        let next_due = if enabled && !items.is_empty() {
            Some(Instant::now() + Duration::from_secs(interval_secs.max(1)))
        } else {
            None
        };
        self.playlist = Some(PlaylistState {
            items,
            interval_secs,
            shuffle,
            enabled,
            current,
            next_due,
        });
        Ok(ResponseBody::Playlist(self.playlist_status()))
    }

    fn advance_playlist(&mut self) -> Result<ResponseBody, Error> {
        let Some(state) = self.playlist.as_mut() else {
            return Ok(ResponseBody::Playlist(PlaylistStatus::empty()));
        };
        if state.items.is_empty() {
            return Ok(ResponseBody::Playlist(self.playlist_status()));
        }
        let Some(index) = playlist_next_index(
            state.items.len(),
            state.current,
            state.shuffle,
            playlist_random_pick,
        ) else {
            return Ok(ResponseBody::Playlist(self.playlist_status()));
        };
        state.current = Some(index);
        state.next_due = if state.enabled {
            Some(Instant::now() + Duration::from_secs(state.interval_secs.max(1)))
        } else {
            None
        };
        let config = state.items[index].clone();
        if let Err(err) = self.apply(config) {
            tracing::warn!("playlist advance: {err}");
        }
        Ok(ResponseBody::Playlist(self.playlist_status()))
    }

    fn playlist_step(&mut self) {
        let due = matches!(&self.playlist, Some(state)
            if state.enabled
                && state.next_due.is_some_and(|due| Instant::now() >= due));
        if due {
            if let Err(err) = self.advance_playlist() {
                tracing::warn!("playlist timer: {err}");
            }
        }
    }

    fn pump_webs(&mut self) {
        iris_web::pump();
        let playing = self
            .webs
            .values()
            .any(|slot| slot.state == RunState::Playing);
        if !playing {
            return;
        }
        let audio = iris_scene::AudioEngine::shared().snapshot();
        let telemetry = self.telemetry.snapshot();
        for slot in self.webs.values_mut() {
            crate::loader::drive(slot, &audio, &telemetry);
        }
    }

    fn hotplug(&mut self) {
        let monitors = match enumerate_monitors() {
            Ok(monitors) => monitors,
            Err(err) => {
                tracing::warn!("hotplug enumeration: {err}");
                return;
            }
        };
        let live: Vec<String> = monitors
            .iter()
            .map(|monitor| monitor.device_name.clone())
            .collect();
        let stale: Vec<String> = self
            .slots
            .keys()
            .filter(|name| !live.iter().any(|live_name| live_name == *name))
            .cloned()
            .collect();
        for name in stale {
            self.slots.remove(&name);
        }
        let stale_web: Vec<String> = self
            .webs
            .keys()
            .filter(|name| !live.iter().any(|live_name| live_name == *name))
            .cloned()
            .collect();
        for name in stale_web {
            self.webs.remove(&name);
        }
        for monitor in &monitors {
            if let Some(slot) = self.webs.get_mut(&monitor.device_name) {
                slot.index = monitor.index;
                slot.primary = monitor.primary;
                slot.instance.place(iris_web::Bounds {
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width_px,
                    height: monitor.height_px,
                });
            }
        }
        for monitor in &monitors {
            if let Some(slot) = self.slots.get_mut(&monitor.device_name) {
                slot.index = monitor.index;
                slot.primary = monitor.primary;
                if let Err(err) =
                    slot.window
                        .move_to(monitor.x, monitor.y, monitor.width_px, monitor.height_px)
                {
                    tracing::warn!("resize {}: {err}", monitor.device_name);
                }
                let (rw, rh) = render_size(&slot.config, monitor);
                if let Err(err) = slot.surface.resize(rw, rh) {
                    slot.state = RunState::Failed;
                    slot.message = Some(err.to_string());
                } else {
                    slot.dirty = true;
                }
            }
        }
        self.monitors = monitors;
        self.sync_outputs();
        if let Some(config) = self.web_broadcast.clone() {
            self.hotplug_web(&config);
            return;
        }
        let Some(config) = self.broadcast.clone() else {
            return;
        };
        let fit = map_fit(config.scale);
        let asset = match load_asset(&config) {
            Ok(asset) => asset,
            Err(err) => {
                tracing::warn!("hotplug reload: {err}");
                return;
            }
        };
        let fresh: Vec<DisplayMonitor> = self
            .monitors
            .iter()
            .filter(|monitor| {
                !self.slots.contains_key(&monitor.device_name)
                    && !self.webs.contains_key(&monitor.device_name)
            })
            .cloned()
            .collect();
        for monitor in fresh {
            let one = clone_asset(&asset);
            if let Err(err) = self.create_slot(&monitor, &config, one, fit) {
                tracing::warn!("hotplug {}: {err}", monitor.device_name);
            }
        }
    }

    fn handle_payload(&mut self, payload: &[u8]) -> Vec<u8> {
        let request = match IpcRequest::from_payload(payload) {
            Ok(request) => request,
            Err(err) => return frame_core(RequestId::Null, &err),
        };
        let request_id = request.id.clone();
        let call = match request.decode_call() {
            Ok(call) => call,
            Err(err) => return frame_core(request_id, &err),
        };
        match self.dispatch(call) {
            Ok(body) => frame_ok(request_id, body),
            Err(err) => frame_err(request_id, err.to_ipc()),
        }
    }

    fn dispatch(&mut self, call: IpcCall) -> Result<ResponseBody, Error> {
        match call {
            IpcCall::Ping => Ok(ResponseBody::Pong {
                protocol: PROTOCOL_VERSION,
                exe: std::env::current_exe()
                    .map(|path| path.display().to_string())
                    .unwrap_or_default(),
            }),
            IpcCall::Shutdown => {
                // Process stop only. The supervisor sends this before it
                // spawns the current daemon, so the saved wallpaper and
                // the original picture must survive. The new daemon
                // restores both.
                self.running = false;
                self.broadcast = None;
                self.web_broadcast = None;
                self.slots.clear();
                self.webs.clear();
                self.gpu = None;
                Ok(ResponseBody::Ack)
            }
            IpcCall::GetStatus => Ok(self.status()),
            IpcCall::ListMonitors => self.list_monitors(),
            IpcCall::ApplyWallpaper { config } => self.apply(config),
            IpcCall::ClearWallpaper { target } => self.clear(&target),
            IpcCall::Pause { target } => self.set_paused(target, true),
            IpcCall::Resume { target } => self.set_paused(target, false),
            IpcCall::SetPointer { x, y } => self.set_pointer(x, y),
            IpcCall::GetTelemetry => Ok(ResponseBody::Telemetry(crate::policy::report(
                &self.telemetry,
            ))),
            IpcCall::SetPlaylist {
                items,
                interval_secs,
                shuffle,
                enabled,
            } => self.set_playlist(items, interval_secs, shuffle, enabled),
            IpcCall::AdvancePlaylist => self.advance_playlist(),
            IpcCall::GetPlaylist => Ok(ResponseBody::Playlist(self.playlist_status())),
            _ => Err(Error::Unsupported("unsupported ipc call".to_owned())),
        }
    }

    fn list_monitors(&mut self) -> Result<ResponseBody, Error> {
        self.monitors = enumerate_monitors()?;
        self.sync_outputs();
        let monitors = self
            .monitors
            .iter()
            .map(|monitor| MonitorInfo {
                index: monitor.index,
                connector: monitor.device_name.clone(),
                name: monitor.device_name.clone(),
                width_px: monitor.width_px,
                height_px: monitor.height_px,
                scale: monitor.scale,
                primary: monitor.primary,
                refresh_millihz: monitor.refresh_millihz,
            })
            .collect();
        Ok(ResponseBody::Monitors { monitors })
    }

    fn status(&self) -> ResponseBody {
        let mut rows: Vec<(u32, WallpaperStatus)> = self
            .slots
            .values()
            .map(|slot| {
                (
                    slot.index,
                    WallpaperStatus {
                        id: slot.config.id.clone(),
                        target: MonitorTarget::Connector {
                            name: slot.device_name.clone(),
                        },
                        state: slot.state,
                        message: slot.message.clone(),
                    },
                )
            })
            .collect();
        for slot in self.webs.values() {
            rows.push((
                slot.index,
                WallpaperStatus {
                    id: slot.config.id.clone(),
                    target: MonitorTarget::Connector {
                        name: slot.connector.clone(),
                    },
                    state: slot.state,
                    message: slot.message.clone(),
                },
            ));
        }
        rows.sort_by_key(|(index, _)| *index);
        ResponseBody::Status {
            running: self.running,
            wallpapers: rows.into_iter().map(|(_, row)| row).collect(),
        }
    }

    fn apply(&mut self, config: WallpaperConfig) -> Result<ResponseBody, Error> {
        // First apply of a session: save the Windows desktop picture that is
        // about to be covered, so Stop and uninstall can put it back.
        remember_original_wallpaper();
        if let Some(project) = crate::loader::web_project(&config.source)? {
            let result = self.apply_web(config.clone(), project)?;
            if let Err(err) = save_active(&config) {
                tracing::warn!("save wallpaper: {err}");
            }
            return Ok(result);
        }
        let fit = map_fit(config.scale);
        let asset = load_asset(&config)?;
        if matches!(config.target, MonitorTarget::All) {
            self.web_broadcast = None;
            self.webs.clear();
            self.broadcast = Some(config.clone());
        }
        let targets = resolve(&self.monitors, &config.target)?;
        let mut failure = None;
        for monitor in targets {
            let one = clone_asset(&asset);
            let result = if self.slots.contains_key(&monitor.device_name) {
                self.replace_slot(&monitor, &config, one, fit)
            } else {
                self.create_slot(&monitor, &config, one, fit)
            };
            if let Err(err) = result {
                tracing::warn!("apply {}: {err}", monitor.device_name);
                if failure.is_none() {
                    failure = Some(err);
                }
            }
        }
        match failure {
            Some(err) => Err(err),
            None => {
                if let Err(err) = save_active(&config) {
                    tracing::warn!("save wallpaper: {err}");
                }
                Ok(ResponseBody::Ack)
            }
        }
    }

    fn apply_web(
        &mut self,
        config: WallpaperConfig,
        project: iris_web::WebProject,
    ) -> Result<ResponseBody, Error> {
        let monitors = self.web_monitors(&config.target)?;
        if matches!(config.target, MonitorTarget::All) {
            self.broadcast = None;
            self.web_broadcast = Some(config.clone());
            self.slots.clear();
            self.gpu = None;
            self.webs.clear();
        }
        let mut failure = None;
        for monitor in monitors {
            if let Err(err) = self.apply_web_one(&monitor, &config, &project) {
                tracing::warn!("web apply {}: {err}", monitor.device_name);
                if failure.is_none() {
                    failure = Some(err);
                }
            }
        }
        match failure {
            Some(err) => Err(err),
            None => Ok(ResponseBody::Ack),
        }
    }

    fn apply_web_one(
        &mut self,
        monitor: &DisplayMonitor,
        config: &WallpaperConfig,
        project: &iris_web::WebProject,
    ) -> Result<(), Error> {
        self.slots.remove(&monitor.device_name);
        if self.slots.is_empty() {
            self.gpu = None;
        }
        self.webs.remove(&monitor.device_name);
        let instance = iris_web::WebWallpaperInstance::open(
            project.clone(),
            iris_web::Bounds {
                x: monitor.x,
                y: monitor.y,
                width: monitor.width_px.max(1),
                height: monitor.height_px.max(1),
            },
            true,
        );
        let launched = instance.launched();
        let message = instance.warning().map(str::to_owned);
        if let Some(message) = &message {
            tracing::warn!("web wallpaper on {}: {message}", monitor.device_name);
        }
        let state = if launched {
            RunState::Playing
        } else {
            RunState::Failed
        };
        self.webs.insert(
            monitor.device_name.clone(),
            crate::loader::WebSlot {
                index: monitor.index,
                connector: monitor.device_name.clone(),
                primary: monitor.primary,
                config: config.clone(),
                state,
                message: message.clone(),
                user_paused: false,
                auto_paused: false,
                instance,
            },
        );
        if launched {
            Ok(())
        } else {
            Err(Error::Load(
                message.unwrap_or_else(|| "webview failed to start".to_owned()),
            ))
        }
    }

    fn web_monitors(&self, target: &MonitorTarget) -> Result<Vec<DisplayMonitor>, Error> {
        if self.monitors.is_empty() {
            tracing::warn!("no monitors; opening the web wallpaper on a virtual display");
            return virtual_display(target);
        }
        resolve(&self.monitors, target)
    }

    fn hotplug_web(&mut self, config: &WallpaperConfig) {
        let project = match crate::loader::web_project(&config.source) {
            Ok(Some(project)) => project,
            Ok(None) => {
                tracing::warn!("hotplug web source is no longer a web wallpaper");
                return;
            }
            Err(err) => {
                tracing::warn!("hotplug web: {err}");
                return;
            }
        };
        let fresh: Vec<DisplayMonitor> = self
            .monitors
            .iter()
            .filter(|monitor| {
                !self.slots.contains_key(&monitor.device_name)
                    && !self.webs.contains_key(&monitor.device_name)
            })
            .cloned()
            .collect();
        for monitor in fresh {
            if let Err(err) = self.apply_web_one(&monitor, config, &project) {
                tracing::warn!("hotplug {}: {err}", monitor.device_name);
            }
        }
    }

    fn set_pointer(&mut self, x: f32, y: f32) -> Result<ResponseBody, Error> {
        self.pointer = [x, y];
        for slot in self.webs.values_mut() {
            if slot.state == RunState::Playing {
                slot.instance.push_pointer(x, y);
            }
        }
        Ok(ResponseBody::Ack)
    }

    fn create_slot(
        &mut self,
        monitor: &DisplayMonitor,
        config: &WallpaperConfig,
        asset: Asset,
        fit: iris_render::Fit,
    ) -> Result<(), Error> {
        self.webs.remove(&monitor.device_name);
        let window =
            DesktopWindow::open(monitor.x, monitor.y, monitor.width_px, monitor.height_px)?;
        window.attach_desktop()?;
        let native = window.handle();
        let (width, height) = render_size(config, monitor);
        let opened = if let Some(gpu) = &self.gpu {
            match gpu.attach(native, width, height) {
                Ok(surface) => Ok((None, surface)),
                Err(err) => Err(err),
            }
        } else {
            match RenderContext::open_preferring(native, width, height, render_gpu_of(config)) {
                Ok((context, surface)) => Ok((Some(context), surface)),
                Err(err) => Err(err),
            }
        };
        let (context, mut surface) = match opened {
            Ok(pair) => pair,
            Err(err) => {
                drop(window);
                return Err(err.into());
            }
        };
        if let Err(err) = upload_asset(&mut surface, &asset) {
            drop(surface);
            drop(context);
            drop(window);
            return Err(err);
        }
        let mut slot = Slot {
            surface,
            window,
            index: monitor.index,
            device_name: monitor.device_name.clone(),
            primary: monitor.primary,
            config: config.clone(),
            asset,
            fit,
            state: RunState::Playing,
            message: None,
            user_paused: false,
            auto_paused: false,
            elapsed: 0.0,
            last_present: None,
            dirty: true,
            media_origin: None,
        };
        let on_battery = self.telemetry.snapshot().on_battery;
        let telemetry = crate::policy::telemetry_frame(&self.telemetry);
        present(&mut slot, self.pointer, on_battery, telemetry);
        if let Some(context) = context {
            self.gpu = Some(context);
        }
        self.slots.insert(monitor.device_name.clone(), slot);
        Ok(())
    }

    fn replace_slot(
        &mut self,
        monitor: &DisplayMonitor,
        config: &WallpaperConfig,
        asset: Asset,
        fit: iris_render::Fit,
    ) -> Result<(), Error> {
        let pointer = self.pointer;
        let on_battery = self.telemetry.snapshot().on_battery;
        let telemetry = crate::policy::telemetry_frame(&self.telemetry);
        let Some(slot) = self.slots.get_mut(&monitor.device_name) else {
            return Err(Error::InvalidTarget(format!(
                "output {} disappeared",
                monitor.device_name
            )));
        };
        slot.window
            .move_to(monitor.x, monitor.y, monitor.width_px, monitor.height_px)?;
        let (rw, rh) = render_size(config, monitor);
        slot.surface.resize(rw, rh)?;
        upload_asset(&mut slot.surface, &asset)?;
        slot.config = config.clone();
        slot.asset = asset;
        slot.fit = fit;
        slot.state = RunState::Playing;
        slot.user_paused = false;
        slot.auto_paused = false;
        slot.message = None;
        slot.index = monitor.index;
        slot.primary = monitor.primary;
        slot.elapsed = 0.0;
        slot.last_present = None;
        slot.media_origin = None;
        slot.dirty = true;
        present(slot, pointer, on_battery, telemetry);
        Ok(())
    }

    fn clear(&mut self, target: &MonitorTarget) -> Result<ResponseBody, Error> {
        if matches!(target, MonitorTarget::All) {
            self.broadcast = None;
            self.web_broadcast = None;
            self.webs.clear();
        }
        let gpu = match self.matching(target) {
            Ok(names) => names,
            Err(Error::InvalidTarget(_)) => Vec::new(),
            Err(err) => return Err(err),
        };
        let web = self.web_names(target)?;
        if gpu.is_empty() && web.is_empty() && !matches!(target, MonitorTarget::All) {
            return Err(Error::InvalidTarget(format!("no wallpaper on {target}")));
        }
        for name in gpu {
            self.slots.remove(&name);
        }
        for name in web {
            self.webs.remove(&name);
        }
        if self.slots.is_empty() {
            self.gpu = None;
        }
        if self.slots.is_empty() && self.webs.is_empty() {
            forget_active();
            // Nothing is showing any more. Put the Windows desktop
            // picture that was there before Lumora back.
            restore_original_wallpaper();
        }
        Ok(ResponseBody::Ack)
    }

    fn set_paused(
        &mut self,
        target: Option<MonitorTarget>,
        paused: bool,
    ) -> Result<ResponseBody, Error> {
        let (gpu, web) = match target.as_ref() {
            None => (
                self.slots.keys().cloned().collect::<Vec<_>>(),
                self.webs.keys().cloned().collect::<Vec<_>>(),
            ),
            Some(target) => {
                let gpu = match self.matching(target) {
                    Ok(names) => names,
                    Err(Error::InvalidTarget(_)) => Vec::new(),
                    Err(err) => return Err(err),
                };
                let web = self.web_names(target)?;
                if gpu.is_empty() && web.is_empty() && !matches!(target, MonitorTarget::All) {
                    return Err(Error::InvalidTarget(format!("no wallpaper on {target}")));
                }
                (gpu, web)
            }
        };
        for name in gpu {
            if let Some(slot) = self.slots.get_mut(&name) {
                if paused {
                    slot.state = RunState::Paused;
                    slot.user_paused = true;
                    slot.auto_paused = false;
                    pause_media(&mut slot.asset);
                } else if slot.state == RunState::Paused {
                    slot.user_paused = false;
                    slot.auto_paused = false;
                    slot.state = RunState::Playing;
                    slot.last_present = None;
                    slot.media_origin = None;
                    slot.dirty = true;
                    resume_media(&mut slot.asset);
                }
            }
        }
        for name in web {
            if let Some(slot) = self.webs.get_mut(&name) {
                if paused {
                    crate::loader::user_pause(slot);
                } else {
                    crate::loader::user_resume(slot);
                }
            }
        }
        Ok(ResponseBody::Ack)
    }

    fn web_names(&self, target: &MonitorTarget) -> Result<Vec<String>, Error> {
        let names: Vec<String> = match target {
            MonitorTarget::All => self.webs.keys().cloned().collect(),
            MonitorTarget::Primary => self
                .webs
                .values()
                .filter(|slot| slot.primary)
                .map(|slot| slot.connector.clone())
                .collect(),
            MonitorTarget::Index { index } => self
                .webs
                .values()
                .filter(|slot| slot.index == *index)
                .map(|slot| slot.connector.clone())
                .collect(),
            MonitorTarget::Connector { name } => self
                .webs
                .values()
                .filter(|slot| slot.connector == *name)
                .map(|slot| slot.connector.clone())
                .collect(),
            _ => return Err(Error::Unsupported(format!("monitor target {target}"))),
        };
        Ok(names)
    }

    fn matching(&self, target: &MonitorTarget) -> Result<Vec<String>, Error> {
        let names: Vec<String> = match target {
            MonitorTarget::All => self.slots.keys().cloned().collect(),
            MonitorTarget::Primary => self
                .slots
                .values()
                .filter(|slot| slot.primary)
                .map(|slot| slot.device_name.clone())
                .collect(),
            MonitorTarget::Index { index } => self
                .slots
                .values()
                .filter(|slot| slot.index == *index)
                .map(|slot| slot.device_name.clone())
                .collect(),
            MonitorTarget::Connector { name } => self
                .slots
                .values()
                .filter(|slot| slot.device_name == *name)
                .map(|slot| slot.device_name.clone())
                .collect(),
            _ => return Err(Error::Unsupported(format!("monitor target {target}"))),
        };
        if names.is_empty() && !matches!(target, MonitorTarget::All) {
            return Err(Error::InvalidTarget(format!("no wallpaper on {target}")));
        }
        Ok(names)
    }
}

/// A pending frame is urgent only while the slot plays.
///
/// `present` returns early for a paused or failed slot, so `dirty` stays set.
/// Counting that as work would spin the loop at full speed.
fn pause_media(asset: &mut Asset) {
    match asset {
        Asset::Video(video) => {
            video.clock.pause();
            video.player.set_paused(true);
        }
        Asset::Gif(gif) => gif.clock.pause(),
        Asset::Still(_) | Asset::Scene(_) => {}
    }
}

fn resume_media(asset: &mut Asset) {
    match asset {
        Asset::Video(video) => {
            video.clock.resume();
            video.player.set_paused(false);
        }
        Asset::Gif(gif) => gif.clock.resume(),
        Asset::Still(_) | Asset::Scene(_) => {}
    }
}

fn needs_frame(dirty: bool, state: RunState) -> bool {
    dirty && state == RunState::Playing
}

fn present(
    slot: &mut Slot,
    pointer: [f32; 2],
    on_battery: bool,
    telemetry: iris_render::TelemetryFrame,
) {
    if slot.state != RunState::Playing {
        return;
    }
    if on_battery && slot.config.battery_static && !slot.dirty {
        return;
    }
    if matches!(slot.asset, Asset::Still(_)) && !slot.dirty {
        return;
    }
    if matches!(slot.asset, Asset::Gif(_)) && !slot.dirty {
        let since = slot.media_origin.map_or(f64::INFINITY, |origin| origin.elapsed().as_secs_f64());
        if since < 0.05 {
            return;
        }
    }
    let cap = crate::policy::effective_fps(&slot.config, on_battery);
    if let Asset::Video(video) = &slot.asset {
        video.player.set_fps_cap(cap);
    }
    if crate::policy::under_cap(slot.last_present, cap) {
        return;
    }
    let delta = match slot.last_present {
        Some(last) => {
            let seconds = last.elapsed().as_secs_f32();
            if seconds > 1.0 {
                1.0 / 60.0
            } else {
                seconds
            }
        }
        None => 1.0 / 60.0,
    } * slot.config.playback.rate;
    let elapsed = slot.elapsed;
    let fit = slot.fit;
    let (width, height) = slot.surface.size();
    let viewport = [width as f32, height as f32];
    let prepared = match &mut slot.asset {
        Asset::Still(texture) => Prep::Still {
            image_width: texture.width,
            image_height: texture.height,
        },
        Asset::Scene(scene) => Prep::Scene(scene.runtime.tick(delta, pointer, viewport, elapsed)),
        Asset::Video(video) => {
            let media = video.clock.seconds();
            video.player.note_media_time(media);
            match video.player.take_due(media) {
                Some(frame) => {
                    if let Err(err) = slot.surface.upload_video(&yuv_of(&frame)) {
                        slot.state = RunState::Failed;
                        slot.message = Some(err.to_string());
                    }
                    video.last_shown_pts = Some(frame.pts);
                    Prep::Still {
                        image_width: frame.width,
                        image_height: frame.height,
                    }
                }
                None => {
                    if !slot.dirty {
                        if let Some(_pts) = video.last_shown_pts {
                            // No new frame due: skip the redraw entirely.
                            // The last texture stays on screen; present mode
                            // Fifo keeps it visible without a redraw.
                            return;
                        }
                    }
                    Prep::Still {
                        image_width: video.image_width,
                        image_height: video.image_height,
                    }
                }
            }
        }
        Asset::Gif(gif) => {
            let media = gif.clock.seconds();
            let index = gif.player.index_at(media);
            if index != gif.shown_index || slot.dirty {
                let frame = gif.player.frame_at(media);
                let texture = DecodedTexture {
                    width: frame.width,
                    height: frame.height,
                    rgba: frame.rgba.clone(),
                };
                if let Err(err) = slot.surface.upload(&texture) {
                    slot.state = RunState::Failed;
                    slot.message = Some(err.to_string());
                }
                gif.shown_index = index;
            }
            let (w, h) = gif.player.size();
            Prep::Still {
                image_width: w,
                image_height: h,
            }
        }
    };
    let drawn = match prepared {
        Prep::Still {
            image_width,
            image_height,
        } => slot.surface.draw(DrawParams {
            time: elapsed + delta,
            delta_time: delta,
            fit,
            image_width,
            image_height,
        }),
        Prep::Scene(tick) => {
            let draw = SceneDraw {
                time: elapsed + delta,
                delta_time: delta,
                pointer,
                viewport,
                audio_spectrum_16: tick.audio16,
                audio_spectrum_64: tick.audio64,
                clear: tick.clear,
                instances: &tick.instances,
                spans: &tick.spans,
                telemetry,
            };
            slot.surface.draw_scene(&draw)
        }
    };
    match drawn {
        Ok(()) => {
            slot.last_present = Some(Instant::now());
            slot.media_origin = Some(Instant::now());
            slot.elapsed = elapsed + delta;
            slot.state = RunState::Playing;
            slot.message = None;
            slot.dirty = false;
        }
        Err(err) => {
            slot.state = RunState::Failed;
            slot.message = Some(err.to_string());
        }
    }
}

enum Prep {
    Still { image_width: u32, image_height: u32 },
    Scene(iris_scene::Tick),
}

fn playlist_random_pick(length: usize) -> usize {
    if length == 0 {
        return 0;
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|span| span.as_nanos() as u64)
        .unwrap_or(0);
    ((nanos ^ u64::from(std::process::id())) % length as u64) as usize
}

fn is_gif(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("gif"))
}

fn playback_of(config: &WallpaperConfig) -> PlaybackOptions {
    PlaybackOptions {
        looping: config.playback.looping,
        muted: config.playback.muted,
        volume: config.volume,
        rate: config.playback.rate,
        fps_cap: crate::policy::effective_fps(config, false),
        render_scale: config.render_scale.clamp(0.5, 1.0),
    }
}

fn render_size(config: &WallpaperConfig, monitor: &DisplayMonitor) -> (u32, u32) {
    let scale = config.render_scale.clamp(0.5, 1.0);
            (
        ((monitor.width_px as f32 * scale).max(1.0)) as u32,
        ((monitor.height_px as f32 * scale).max(1.0)) as u32,
    )
}

fn render_gpu_of(config: &WallpaperConfig) -> iris_render::GpuPreference {
    match config.gpu_preference {
        iris_core::GpuPreference::Auto => iris_render::GpuPreference::Auto,
        iris_core::GpuPreference::Discrete => iris_render::GpuPreference::Discrete,
        iris_core::GpuPreference::Integrated => iris_render::GpuPreference::Integrated,
    }
}

fn load_asset(config: &WallpaperConfig) -> Result<Asset, Error> {
    let options = playback_of(config);
    match &config.source {
        WallpaperSource::Video { path } => {
            let player = VideoPlayer::open(path, options)?;
            let info = player.info();
            return Ok(Asset::Video(VideoAsset {
                player,
                last_shown_pts: None,
                path: path.clone(),
                options,
                clock: MediaClock::new(config.playback.rate),
                image_width: info.width.max(1),
                image_height: info.height.max(1),
            }));
        }
        WallpaperSource::Image { path } if is_gif(path) => {
            let player = Arc::new(GifPlayer::open(path)?);
            return Ok(Asset::Gif(GifAsset {
                player,
                clock: MediaClock::new(config.playback.rate),
                shown_index: usize::MAX,
            }));
        }
        _ => {}
    }
    match prepare_scene(&config.source)? {
        Some(package) => {
            let package = Arc::new(package);
            Ok(Asset::Scene(SceneAsset {
                runtime: SceneRuntime::new((*package).clone()),
                package,
            }))
        }
        None => Ok(Asset::Still(Arc::new(load_source(&config.source)?))),
    }
}

fn clone_asset(asset: &Asset) -> Asset {
    match asset {
        Asset::Still(texture) => {
            Asset::Still(Arc::clone(texture))
        }
        Asset::Scene(scene) => {
            let package = Arc::clone(&scene.package);
            Asset::Scene(SceneAsset {
                runtime: SceneRuntime::new((*package).clone()),
                package,
            })
        }
        Asset::Video(video) => {
            // One ring per slot: each monitor opens its own decoder for the
            // same file so slots never steal each other's frames. On some
            // platforms VideoPlayer has no independent clone, so if opening
            // the second decoder fails the clone falls back to a shared
            // player only when the type supports it; here it is infallible
            // because open errors surface as a replacement error upstream.
            let player = VideoPlayer::open(&video.path, video.options)
                .unwrap_or_else(|_| video.player.clone());
            Asset::Video(VideoAsset {
                player,
                last_shown_pts: None,
                path: video.path.clone(),
                options: video.options,
                clock: MediaClock::new(video.clock.rate),
                image_width: video.image_width,
                image_height: video.image_height,
            })
        }
        Asset::Gif(gif) => Asset::Gif(GifAsset {
            player: Arc::clone(&gif.player),
            clock: MediaClock::new(gif.clock.rate),
            shown_index: usize::MAX,
        }),
    }
}

fn upload_asset(surface: &mut WallpaperSurface, asset: &Asset) -> Result<(), Error> {
    match asset {
        Asset::Still(texture) => surface.upload(texture).map_err(Error::from),
        Asset::Scene(scene) => {
            let images = scene
                .package
                .images
                .iter()
                .map(|image| image.as_ref())
                .collect::<Vec<_>>();
            surface.upload_scene_images(&images).map_err(Error::from)
        }
        Asset::Video(video) => {
            let frame = video
                .player
                .warmup()
                .ok_or_else(|| Error::Load("video produced no frame".to_owned()))?;
            surface.upload_video(&yuv_of(&frame)).map_err(Error::from)
        }
        Asset::Gif(gif) => {
            let frame = gif.player.frame_at(0.0);
            let texture = DecodedTexture {
                width: frame.width,
                height: frame.height,
                rgba: frame.rgba.clone(),
            };
            surface.upload(&texture).map_err(Error::from)
        }
    }
}

fn yuv_of(frame: &iris_video::DecodedVideoFrame) -> YuvFrame<'_> {
    match &frame.picture {
        iris_video::Picture::Yuv420 { y, u, v, matrix } => YuvFrame::Yuv420 {
            y: borrowed_plane(y),
            u: borrowed_plane(u),
            v: borrowed_plane(v),
            matrix: mapped_matrix(*matrix),
        },
        iris_video::Picture::Nv12 { y, uv, matrix } => YuvFrame::Nv12 {
            y: borrowed_plane(y),
            uv: borrowed_plane(uv),
            matrix: mapped_matrix(*matrix),
        },
    }
}

fn borrowed_plane(plane: &iris_video::Plane) -> YuvPlane<'_> {
    YuvPlane {
        width: plane.width,
        height: plane.height,
        stride: plane.stride,
        data: &plane.bytes,
    }
}

fn mapped_matrix(matrix: iris_video::Matrix) -> YuvMatrix {
    match matrix {
        iris_video::Matrix::Bt601 => YuvMatrix::Bt601,
        iris_video::Matrix::Bt709 => YuvMatrix::Bt709,
    }
}

fn virtual_display(target: &MonitorTarget) -> Result<Vec<DisplayMonitor>, Error> {
    let monitor = DisplayMonitor {
        index: 0,
        device_name: "virtual-0".to_owned(),
        x: 0,
        y: 0,
        width_px: 1920,
        height_px: 1080,
        scale: 1.0,
        primary: true,
        refresh_millihz: Some(60_000),
    };
    match target {
        MonitorTarget::All | MonitorTarget::Primary => Ok(vec![monitor]),
        MonitorTarget::Index { index } if *index == 0 => Ok(vec![monitor]),
        MonitorTarget::Connector { name } if name == "virtual-0" => Ok(vec![monitor]),
        MonitorTarget::Index { index } => {
            Err(Error::InvalidTarget(format!("no output at index {index}")))
        }
        MonitorTarget::Connector { name } => {
            Err(Error::InvalidTarget(format!("unknown connector {name}")))
        }
        _ => Err(Error::Unsupported(format!("monitor target {target}"))),
    }
}

fn resolve(
    monitors: &[DisplayMonitor],
    target: &MonitorTarget,
) -> Result<Vec<DisplayMonitor>, Error> {
    match target {
        MonitorTarget::All => {
            if monitors.is_empty() {
                Err(Error::InvalidTarget("no outputs".to_owned()))
            } else {
                Ok(monitors.to_vec())
            }
        }
        MonitorTarget::Primary => monitors
            .iter()
            .find(|monitor| monitor.primary)
            .cloned()
            .map(|monitor| vec![monitor])
            .ok_or_else(|| Error::InvalidTarget("no primary output".to_owned())),
        MonitorTarget::Index { index } => monitors
            .iter()
            .find(|monitor| monitor.index == *index)
            .cloned()
            .map(|monitor| vec![monitor])
            .ok_or_else(|| Error::InvalidTarget(format!("no output at index {index}"))),
        MonitorTarget::Connector { name } => monitors
            .iter()
            .find(|monitor| monitor.device_name == *name)
            .cloned()
            .map(|monitor| vec![monitor])
            .ok_or_else(|| Error::InvalidTarget(format!("unknown connector {name}"))),
        _ => Err(Error::Unsupported(format!("monitor target {target}"))),
    }
}

fn map_fit(mode: ScaleMode) -> iris_render::Fit {
    match mode {
        ScaleMode::Fill => iris_render::Fit::Fill,
        ScaleMode::Fit => iris_render::Fit::Fit,
        ScaleMode::Stretch => iris_render::Fit::Stretch,
        ScaleMode::Center => iris_render::Fit::Center,
    }
}

fn frame_ok(id: RequestId, body: ResponseBody) -> Vec<u8> {
    match IpcResponse::success(id, body).to_frame() {
        Ok(frame) => frame,
        Err(err) => {
            tracing::error!("encode response: {err}");
            Vec::new()
        }
    }
}

fn frame_err(id: RequestId, body: IpcErrorBody) -> Vec<u8> {
    match IpcResponse::failure(id, body).to_frame() {
        Ok(frame) => frame,
        Err(err) => {
            tracing::error!("encode error response: {err}");
            Vec::new()
        }
    }
}

fn frame_core(id: RequestId, err: &iris_core::Error) -> Vec<u8> {
    frame_err(id, IpcErrorBody::from_core(err))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dirty_slot_is_urgent_only_while_it_plays() {
        assert!(needs_frame(true, RunState::Playing));
        // A paused or failed slot keeps `dirty`, because `present` returns
        // before it clears the flag. That must not wake the loop.
        assert!(!needs_frame(true, RunState::Paused));
        assert!(!needs_frame(true, RunState::Failed));
        assert!(!needs_frame(false, RunState::Playing));
    }
}

/// Windows copies of the saved-wallpaper state file (the Linux desktop_bg
/// module, with its GNOME helpers, is not compiled on Windows).
fn state_dir() -> PathBuf {
    if let Some(path) = std::env::var_os("XDG_STATE_HOME").filter(|p| !p.is_empty()) {
        return PathBuf::from(path).join("iris");
    }
    if let Some(path) = std::env::var_os("LOCALAPPDATA").filter(|p| !p.is_empty()) {
        return PathBuf::from(path).join("iris").join("state");
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    home.join(".local").join("state").join("iris")
}

fn save_active(config: &WallpaperConfig) -> Result<(), Error> {
    let path = state_dir().join("active-wallpaper.json");
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| Error::Io(err.to_string()))?;
    }
    let bytes = serde_json::to_vec_pretty(config)
        .map_err(|err| Error::Load(format!("save wallpaper: {err}")))?;
    let temporary = path.with_extension("json.tmp");
    std::fs::write(&temporary, bytes).map_err(|err| Error::Io(err.to_string()))?;
    std::fs::rename(&temporary, &path).map_err(|err| Error::Io(err.to_string()))?;
    Ok(())
}

/// Write `bytes` beside `path`, then rename over it. Same pattern as
/// `save_active`, minus the error return this caller does not need.
fn write_state_atomically(path: &std::path::Path, bytes: &[u8]) {
    let temporary = path.with_extension("tmp");
    if let Err(err) = std::fs::write(&temporary, bytes) {
        tracing::warn!("write {}: {err}", path.display());
        return;
    }
    if let Err(err) = std::fs::rename(&temporary, path) {
        tracing::warn!("save {}: {err}", path.display());
    }
}

fn load_active() -> Option<WallpaperConfig> {
    let path = state_dir().join("active-wallpaper.json");
    let bytes = std::fs::read(&path).ok()?;
    let config: WallpaperConfig = serde_json::from_slice(&bytes).ok()?;
    config.validate().ok()?;
    Some(config)
}

fn forget_active() {
    let path = state_dir().join("active-wallpaper.json");
    if path.is_file() {
        let _ = std::fs::remove_file(&path);
    }
}

// The Windows desktop picture that was in place before the first apply.
// WorkerW covers it while a wallpaper plays. Stop and uninstall put it
// back, so the desktop never ends up blank after Lumora leaves.
fn original_wallpaper_path() -> PathBuf {
    state_dir().join("original-wallpaper.txt")
}

/// Save the current Windows desktop picture once. An empty value (solid
/// color or slideshow) is skipped: there is no single file to restore,
/// and an empty save must never overwrite a real one from an earlier run.
fn remember_original_wallpaper() {
    let path = original_wallpaper_path();
    if path.is_file() {
        return;
    }
    let current = iris_backend_windows::desktop_wallpaper_path();
    if current.trim().is_empty() {
        return;
    }
    if let Some(parent) = path.parent() {
        if let Err(err) = std::fs::create_dir_all(parent) {
            tracing::warn!("save original wallpaper dir: {err}");
            return;
        }
    }
    // Plain text, one path per line. The uninstaller reads this file with
    // FileRead, so the NSIS side needs no JSON parser.
    write_state_atomically(&path, current.as_bytes());
}

/// Put back the saved Windows desktop picture and forget it. A missing or
/// empty save is not an error: the desktop already shows whatever Windows
/// has, and there is nothing of ours to undo.
fn restore_original_wallpaper() {
    let path = original_wallpaper_path();
    let content = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return,
    };
    let wallpaper = content.lines().next().unwrap_or("").trim();
    if wallpaper.is_empty() {
        return;
    }
    match iris_backend_windows::set_desktop_wallpaper(wallpaper) {
        Ok(()) => {
            tracing::info!("restored the previous Windows desktop wallpaper");
            let _ = std::fs::remove_file(&path);
        }
        Err(err) => tracing::warn!("restore original wallpaper: {err}"),
    }
}
