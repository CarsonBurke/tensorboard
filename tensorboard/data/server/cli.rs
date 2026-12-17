/* Copyright 2020 The TensorFlow Authors. All Rights Reserved.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
==============================================================================*/

//! Command-line interface for the main entry point.

use clap::Clap;
use log::{debug, error, info, warn, LevelFilter};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio_stream::wrappers::TcpListenerStream;
use tokio_stream::StreamExt;
use tonic::transport::Server;

use crate::commit::Commit;
use crate::proto::tensorboard::data;
use crate::server::DataProviderHandler;
use crate::types::PluginSamplingHint;

use data::tensor_board_data_provider_server::TensorBoardDataProviderServer;

pub mod dynamic_logdir;
use dynamic_logdir::DynLogdir;

#[derive(Clap, Debug)]
#[clap(name = "rustboard", version = crate::VERSION)]
struct Opts {
    /// Log directory to load
    ///
    /// Directory to recursively scan for event files (files matching the `*tfevents*` glob). This
    /// directory, its descendants, and its event files will be periodically polled for new data.
    ///
    /// If this log directory is invalid or unsupported, exits with status 8.
    #[clap(long, setting(clap::ArgSettings::AllowEmptyValues))]
    logdir: PathBuf,

    /// Bind to this host name
    ///
    /// Host to bind this server to. May be an IPv4 address (e.g., 127.0.0.1 or 0.0.0.0), an IPv6
    /// address (e.g., ::1 or ::0), or a string like `localhost` to pass to `getaddrinfo(3)`.
    #[clap(long, default_value = "localhost")]
    host: String,

    /// Bind to this port
    ///
    /// Port to bind this server to. Use `0` to request an arbitrary free port from the OS.
    #[clap(long, default_value = "6806")]
    port: u16,

    /// Seconds to sleep between reloads, or "once"
    ///
    /// Number of seconds to wait between finishing one load cycle and starting the next one. This
    /// does not include the time for the reload itself. If "once", data will be loaded only once.
    #[clap(long, default_value = "5", value_name = "secs")]
    reload: ReloadStrategy,

    /// Use verbose output (-vv for very verbose output)
    #[clap(long = "verbose", short, parse(from_occurrences))]
    verbosity: u32,

    /// Kill this server once stdin is closed
    ///
    /// While this server is running, read stdin to end of file and then kill the server. Used to
    /// portably ensure that the server exits when the parent process dies, even due to a crash.
    /// Don't set this if stdin is connected to a tty and the process will be backgrounded, since
    /// then the server will receive `SIGTTIN` and its process will be stopped (in the `SIGSTOP`
    /// sense) but not killed.
    #[clap(long)]
    die_after_stdin: bool,

    /// Write bound port to this file
    ///
    /// Once a server socket is opened, write the port on which it's listening to the file at this
    /// path. Useful with `--port 0`. Port will be written as ASCII decimal followed by a newline
    /// (e.g., "6806\n"). If the server fails to start, this file may not be written at all. If the
    /// port file is specified but cannot be written, the server will die.
    ///
    /// This also suppresses the "listening on HOST:PORT" line that is otherwise written to stderr
    /// when the server starts.
    #[clap(long)]
    port_file: Option<PathBuf>,

    /// Write startup errors to this file
    ///
    /// If the logdir is invalid or unsupported, write the error message to this file instead of to
    /// stderr. That way, you can capture this output while still keeping stderr open for normal
    /// logging.
    #[clap(long)]
    error_file: Option<PathBuf>,

    /// Checksum all records (negate with `--no-checksum`)
    ///
    /// With `--checksum`, every record will be checksummed before being parsed. With
    /// `--no-checksum` (the default), records are only checksummed if parsing fails. Skipping
    /// checksums for records that successfully parse can be significantly faster, but also means
    /// that some bit flips may not be detected.
    #[clap(long, multiple_occurrences = true, overrides_with = "no_checksum")]
    checksum: bool,

    /// Only checksum records that fail to parse
    ///
    /// Negates `--checksum`. This is the default.
    #[clap(
        long,
        multiple_occurrences = true,
        overrides_with = "checksum",
        hidden = true
    )]
    #[allow(unused)]
    no_checksum: bool,

    /// Set explicit series sampling
    ///
    /// A comma separated list of `plugin_name=num_samples` pairs to explicitly specify how many
    /// samples to keep per tag for the specified plugin. For unspecified plugins, series are
    /// randomly downsampled to reasonable values to prevent out-of-memory errors in long-running
    /// jobs. Each `num_samples` may be the special token `all` to retain all data without
    /// downsampling. For instance, `--samples_per_plugin=scalars=500,images=all,audio=0` keeps 500
    /// events in each scalar series, all of the images, and none of the audio.
    #[clap(long, default_value = "", setting(clap::ArgSettings::AllowEmptyValues))]
    samples_per_plugin: PluginSamplingHint,
}

#[derive(Debug, Copy, Clone, PartialEq, Eq)]
enum ReloadStrategy {
    Loop { delay: Duration },
    Once,
}
impl FromStr for ReloadStrategy {
    type Err = <u64 as FromStr>::Err;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        if s == "once" {
            Ok(ReloadStrategy::Once)
        } else {
            Ok(ReloadStrategy::Loop {
                delay: Duration::from_secs(s.parse()?),
            })
        }
    }
}

/// Exit code for failure of [`DynLogdir::new`].
// Keep in sync with docs on `Opts::logdir`.
const EXIT_BAD_LOGDIR: i32 = 8;
const EXIT_FAILED_TO_BIND: i32 = 9;

/// Reads a decimal generation from `path`, or 0 if missing/invalid.
fn read_generation(path: &Path) -> u64 {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0)
}

/// Writes `generation` as ASCII decimal plus newline.
fn write_generation(path: &Path, generation: u64) {
    if let Err(e) = std::fs::write(path, format!("{}\n", generation)) {
        warn!("Failed to write {}: {}", path.display(), e);
    }
}

fn sidecar_path(path: &Path, suffix: &str) -> PathBuf {
    let mut result = path.as_os_str().to_os_string();
    result.push(suffix);
    result.into()
}

/// Wakes the reloader when the launcher pokes it over stdin.
///
/// Each byte on stdin means "check the reload request file now", so an idle
/// server sleeps instead of polling that file.
#[derive(Default)]
struct ReloadPokes {
    pending: Mutex<bool>,
    poked: Condvar,
}

impl ReloadPokes {
    fn poke(&self) {
        *self.pending.lock().unwrap() = true;
        self.poked.notify_one();
    }

    /// Waits until poked or `timeout` elapses (`None`: indefinitely).
    fn wait(&self, timeout: Option<Duration>) {
        let mut pending = self.pending.lock().unwrap();
        let deadline = timeout.map(|t| Instant::now() + t);
        while !*pending {
            match deadline {
                None => pending = self.poked.wait(pending).unwrap(),
                Some(deadline) => {
                    let now = Instant::now();
                    if now >= deadline {
                        return;
                    }
                    pending = self.poked.wait_timeout(pending, deadline - now).unwrap().0;
                }
            }
        }
        *pending = false;
    }
}

/// Sleeps until `timeout` elapses or `reload_path` holds a newer generation.
///
/// Returns true if a newer generation was observed (and `last_seen` updated).
/// `timeout == None` waits indefinitely. With `pokes`, the request file is read
/// when poked and once a second; without (no `--die-after-stdin`), every 50ms.
fn wait_for_reload_request(
    reload_path: Option<&Path>,
    pokes: Option<&ReloadPokes>,
    last_seen: &mut u64,
    timeout: Option<Duration>,
) -> bool {
    let start = Instant::now();
    loop {
        if let Some(path) = reload_path {
            let gen = read_generation(path);
            if gen > *last_seen {
                *last_seen = gen;
                return true;
            }
        }
        let remaining = timeout.map(|limit| limit.saturating_sub(start.elapsed()));
        if remaining == Some(Duration::ZERO) {
            return false;
        }
        match (reload_path, pokes) {
            // Re-read occasionally anyway, for launchers that write the
            // request file without poking.
            (Some(_), Some(pokes)) => pokes.wait(Some(
                remaining.map_or(POKE_FALLBACK_INTERVAL, |r| r.min(POKE_FALLBACK_INTERVAL)),
            )),
            (Some(_), None) => {
                thread::sleep(remaining.map_or(POLL_INTERVAL, |r| r.min(POLL_INTERVAL)))
            }
            (None, _) => match remaining {
                Some(remaining) => thread::sleep(remaining),
                None => loop {
                    thread::park();
                },
            },
        }
    }
}

/// Request-file re-read interval when the launcher can also poke over stdin.
const POKE_FALLBACK_INTERVAL: Duration = Duration::from_secs(1);

/// Request-file poll interval when the launcher cannot poke over stdin.
const POLL_INTERVAL: Duration = Duration::from_millis(50);

/// Delay before retrying a failed load cycle: 1s, doubling per consecutive
/// failure, capped at the reload interval (or a minute for `--reload=once`).
fn failure_backoff(failures: u32, strategy: ReloadStrategy) -> Duration {
    let cap = match strategy {
        ReloadStrategy::Loop { delay } => delay.max(Duration::from_secs(1)),
        ReloadStrategy::Once => Duration::from_secs(60),
    };
    Duration::from_secs(1)
        .saturating_mul(1 << failures.saturating_sub(1).min(16))
        .min(cap)
}

#[tokio::main]
pub async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let opts = Opts::parse();
    init_logging(match opts.verbosity {
        0 => LevelFilter::Warn,
        1 => LevelFilter::Info,
        _ => LevelFilter::max(),
    });
    debug!("Parsed options: {:?}", opts);
    let data_location = opts.logdir.display().to_string();

    let error_file_path = opts.error_file.as_ref().map(PathBuf::as_ref);

    let reflection = tonic_reflection::server::Builder::configure()
        .register_encoded_file_descriptor_set(crate::proto::FILE_DESCRIPTOR_SET)
        .build()
        .expect("failed to create gRPC reflection servicer");

    // Create the logdir outside an async runtime (see docs for `DynLogdir::new`).
    let raw_logdir = opts.logdir;
    let raw_logdir =
        if !raw_logdir.as_os_str().is_empty() && !raw_logdir.to_string_lossy().contains("://") {
            let absolute = if raw_logdir.is_absolute() {
                raw_logdir
            } else {
                std::env::current_dir()?.join(raw_logdir)
            };
            absolute.canonicalize().unwrap_or(absolute)
        } else {
            raw_logdir
        };
    let logdir = tokio::task::spawn_blocking(|| DynLogdir::new(raw_logdir))
        .await?
        .unwrap_or_else(|e| {
            write_startup_error(error_file_path, &e.to_string());
            std::process::exit(EXIT_BAD_LOGDIR);
        });

    let pokes = opts
        .die_after_stdin
        .then(|| Arc::new(ReloadPokes::default()));
    if let Some(pokes) = &pokes {
        let pokes = Arc::clone(pokes);
        thread::Builder::new()
            .name("StdinWatcher".to_string())
            .spawn(move || die_after_stdin(&pokes))
            .expect("failed to spawn stdin watcher thread");
    }

    let addr = (opts.host.as_str(), opts.port);
    let listener = TcpListener::bind(addr).await.unwrap_or_else(|e| {
        let msg = format!("failed to bind to {:?}: {}", addr, e);
        write_startup_error(error_file_path, &msg);
        std::process::exit(EXIT_FAILED_TO_BIND);
    });
    let bound = listener.local_addr()?;

    if let Some(port_file) = opts.port_file.as_ref() {
        let port = bound.port();
        if let Err(e) = write_port_file(port_file, port) {
            error!(
                "Failed to write port \"{}\" to {}: {}",
                port,
                port_file.display(),
                e
            );
            std::process::exit(1);
        }
        info!("Wrote port \"{}\" to {}", port, port_file.display());
    } else {
        eprintln!("listening on {:?}", bound);
    }

    let mut commit = Commit::new();
    commit.disk = Some(crate::storage::DiskStore::open(
        &data_location,
        &opts.samples_per_plugin,
        opts.checksum,
    )?);
    let commit = Arc::new(commit);
    let psh_ref = Arc::new(opts.samples_per_plugin);
    let reload_request_path = opts
        .port_file
        .as_deref()
        .map(|path| sidecar_path(path, ".reload"));
    let reload_done_path = opts
        .port_file
        .as_deref()
        .map(|path| sidecar_path(path, ".reload.done"));
    thread::Builder::new()
        .name("Reloader".to_string())
        .spawn({
            let reload_strategy = opts.reload;
            let checksum = opts.checksum;
            let commit = Arc::clone(&commit);
            move || {
                let mut last_seen_generation = 0u64;
                let mut failures = 0u32;
                let disk = commit.disk.as_ref().expect("production index");
                let wait = |last_seen: &mut u64, timeout| {
                    wait_for_reload_request(
                        reload_request_path.as_deref(),
                        pokes.as_deref(),
                        last_seen,
                        timeout,
                    )
                };
                // Advertise support before the first (possibly long) scan so
                // Python does not mistake a current binary for an old one.
                if let Some(done) = &reload_done_path {
                    write_generation(done, last_seen_generation);
                }
                loop {
                    if crate::storage::take_corruption_report() {
                        warn!("A request found the data index damaged; repairing");
                        if let Err(e) = disk.repair() {
                            error!("Failed to repair data index: {}", e);
                        }
                    }
                    info!("Starting load cycle");
                    let start = Instant::now();
                    if let Err(e) = disk.reload(&logdir, &psh_ref, checksum) {
                        failures += 1;
                        error!("Load cycle failed (attempt {}): {}", failures, e);
                        if crate::storage::is_corruption(&*e) {
                            match disk.repair() {
                                // Retry at once only after the first failure:
                                // damage that recurs (e.g. an old binary still
                                // writing this index) must not spin.
                                Ok(()) if failures == 1 => {
                                    warn!("Repaired corrupt data index; retrying");
                                    continue;
                                }
                                Ok(()) => {
                                    warn!("Repaired corrupt data index again");
                                }
                                Err(e) => {
                                    error!("Failed to repair data index: {}", e);
                                }
                            }
                        }
                        // Do not acknowledge an incomplete reload as successful,
                        // and do not rescan a persistently failing logdir in a
                        // hot loop. A manual reload request still retries now.
                        wait(
                            &mut last_seen_generation,
                            Some(failure_backoff(failures, reload_strategy)),
                        );
                        continue;
                    }
                    failures = 0;
                    let end = Instant::now();
                    info!("Finished load cycle ({:?})", end - start);
                    if let Some(done) = &reload_done_path {
                        write_generation(done, last_seen_generation);
                    }
                    match reload_strategy {
                        ReloadStrategy::Loop { delay } => {
                            wait(&mut last_seen_generation, Some(delay));
                        }
                        ReloadStrategy::Once => {
                            if reload_request_path.is_none() {
                                break;
                            }
                            wait(&mut last_seen_generation, None);
                        }
                    };
                }
            }
        })
        .expect("failed to spawn reloader thread");

    let handler = DataProviderHandler {
        data_location,
        commit,
    };
    // Custom incoming sockets bypass tonic's TCP configuration. Small catalog
    // pages must not wait for Nagle/delayed-ACK timers between HTTP/2 frames.
    let incoming = TcpListenerStream::new(listener).map(|socket| {
        let socket = socket?;
        socket.set_nodelay(true)?;
        Ok::<_, std::io::Error>(socket)
    });
    Server::builder()
        .initial_connection_window_size(Some(4 * 1024 * 1024))
        .initial_stream_window_size(Some(2 * 1024 * 1024))
        .add_service(TensorBoardDataProviderServer::new(handler))
        .add_service(reflection)
        .serve_with_incoming(incoming)
        .await?;
    Ok(())
}

/// Installs a logging handler whose behavior is determined by the `RUST_LOG` environment variable
/// (per <https://docs.rs/env_logger> semantics), or by including all logs at `default_log_level`
/// or above if `RUST_LOG_LEVEL` is not given.
fn init_logging(default_log_level: LevelFilter) {
    use env_logger::{Builder, Env};
    Builder::from_env(Env::default().default_filter_or(default_log_level.to_string())).init();
}

/// Locks stdin and reads it to EOF, then exits the process. Each chunk read
/// before EOF is a reload poke.
fn die_after_stdin(pokes: &ReloadPokes) {
    let stdin = std::io::stdin();
    let mut stdin_lock = stdin.lock();
    let mut buf = [0; 64];
    loop {
        match stdin_lock.read(&mut buf) {
            Ok(0) => break,
            Ok(_) => pokes.poke(),
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => (),
            Err(_) => break,
        }
    }
    info!("Stdin closed; exiting");
    std::process::exit(0);
}

/// Writes `port` to file `path` as an ASCII decimal followed by newline.
fn write_port_file(path: &Path, port: u16) -> std::io::Result<()> {
    let mut f = File::create(path)?;
    writeln!(f, "{}", port)?;
    f.flush()?;
    Ok(())
}

/// Writes error to the given file, or to stderr as a fallback.
fn write_startup_error(path: Option<&Path>, error: &str) {
    let write_to_file = |path: &Path| -> std::io::Result<()> {
        let mut f = File::create(path)?;
        writeln!(f, "{}", error)?;
        f.flush()?;
        Ok(())
    };
    if let Some(p) = path {
        if let Err(e) = write_to_file(p) {
            info!("Failed to write error to {:?}: {}", p, e);
        } else {
            return;
        }
    }
    // fall back to stderr if no path given or if write failed
    eprintln!("fatal: {}", error);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failure_backoff_doubles_up_to_the_reload_interval() {
        let every_minute = ReloadStrategy::Loop {
            delay: Duration::from_secs(60),
        };
        let secs = |n| failure_backoff(n, every_minute).as_secs();
        assert_eq!(
            (1..=8).map(secs).collect::<Vec<_>>(),
            [1, 2, 4, 8, 16, 32, 60, 60]
        );
        assert_eq!(secs(u32::MAX), 60);
        let fast = ReloadStrategy::Loop {
            delay: Duration::ZERO,
        };
        assert_eq!(failure_backoff(5, fast), Duration::from_secs(1));
        assert_eq!(
            failure_backoff(30, ReloadStrategy::Once),
            Duration::from_secs(60)
        );
    }

    #[test]
    fn reload_request_wakes_on_poke_without_polling() {
        let dir = tempfile::tempdir().unwrap();
        let request = dir.path().join("port.reload");
        let pokes = Arc::new(ReloadPokes::default());
        let mut last_seen = 0;
        // Unpoked, a stale request file times out and is not re-read.
        write_generation(&request, 0);
        assert!(!wait_for_reload_request(
            Some(&request),
            Some(&pokes),
            &mut last_seen,
            Some(Duration::from_millis(20)),
        ));
        let waiter = {
            let (request, pokes) = (request.clone(), Arc::clone(&pokes));
            thread::spawn(move || {
                let mut last_seen = 0;
                let woke =
                    wait_for_reload_request(Some(&request), Some(&pokes), &mut last_seen, None);
                (woke, last_seen)
            })
        };
        thread::sleep(Duration::from_millis(20));
        write_generation(&request, 3);
        pokes.poke();
        assert_eq!(waiter.join().unwrap(), (true, 3));
        // A request written before the wait begins is seen immediately.
        write_generation(&request, 4);
        let start = Instant::now();
        assert!(wait_for_reload_request(
            Some(&request),
            Some(&pokes),
            &mut last_seen,
            Some(Duration::from_secs(60)),
        ));
        assert_eq!(last_seen, 4);
        assert!(start.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn test_parse_reload() {
        assert_eq!("once".parse::<ReloadStrategy>(), Ok(ReloadStrategy::Once));
        assert_eq!(
            "5".parse::<ReloadStrategy>(),
            Ok(ReloadStrategy::Loop {
                delay: Duration::from_secs(5)
            })
        );
        "5s".parse::<ReloadStrategy>()
            .expect_err("explicit \"s\" trailer should be forbidden");
    }

    #[test]
    fn test_sidecar_path_preserves_port_file_name() {
        let port_file = Path::new("tmp").join("first.port");
        assert_eq!(
            sidecar_path(&port_file, ".reload"),
            Path::new("tmp").join("first.port.reload")
        );
    }

    #[test]
    fn test_read_generation() {
        let dir = std::env::temp_dir().join(format!("tb_reload_gen_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("reload");
        assert_eq!(read_generation(&path), 0);
        write_generation(&path, 7);
        assert_eq!(read_generation(&path), 7);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
