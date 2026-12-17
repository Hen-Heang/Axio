//! Axio's server, started and owned by this window.
//!
//! Every launch starts its own server: a free loopback port chosen just before, a new
//! 32-byte secret that exists only in this process and in the child's environment,
//! and the existing `next start` (or `next dev`) with the same arguments the browser
//! launcher uses. The window never attaches to a server it did not start, so the
//! secret is never sent to a process that merely answers on a port.

use std::{
    ffi::OsString,
    fs::{self, OpenOptions},
    io::{Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use crate::owned::Owned;

const LOG_LIMIT: u64 = 5 * 1024 * 1024;
/// The words Axio's /unlock answers with when no secret is given (proxy.ts).
const AXIO_SIGNATURE: &str = "not valid for the running Axio";

pub enum Runtime {
    /// A checkout of this repository with Node on PATH (development and the prototype).
    Repo { node: PathBuf, next_bin: PathBuf, app_dir: PathBuf, dev: bool },
    /// A packaged payload: Node next to the app and Next's standalone server.
    Bundled { node: PathBuf, server_js: PathBuf },
}

impl Runtime {
    pub fn describe(&self) -> String {
        match self {
            Runtime::Repo { dev: true, app_dir, .. } => format!("development server from {}", app_dir.display()),
            Runtime::Repo { app_dir, .. } => format!("production build from {}", app_dir.display()),
            Runtime::Bundled { .. } => "bundled server".into(),
        }
    }

    pub fn find(resources: Option<&Path>, path: &OsString) -> Result<Runtime, String> {
        if let Some(dir) = resources {
            let node = dir.join("payload").join("node").join(if cfg!(windows) { "node.exe" } else { "node" });
            let server_js = dir.join("payload").join("app").join("apps").join("workbench").join("server.js");
            if node.is_file() && server_js.is_file() {
                return Ok(Runtime::Bundled { node, server_js });
            }
        }
        let repo = std::env::var_os("AXIO_REPO")
            .map(PathBuf::from)
            .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join(".."));
        let app_dir = repo.join("apps").join("workbench");
        if !app_dir.join("package.json").is_file() {
            return Err(format!(
                "Axio's files were not found at {}. Set AXIO_REPO to the folder that holds apps/workbench.",
                repo.display()
            ));
        }
        let node = crate::env::which("node", path)
            .ok_or("Node.js was not found on PATH. Install Node 24 or later, then open Axio again.")?;
        let next_bin = [repo.join("node_modules"), app_dir.join("node_modules")]
            .iter()
            .map(|modules| modules.join("next").join("dist").join("bin").join("next"))
            .find(|bin| bin.is_file())
            .ok_or("Next.js is not installed. Run `npm install` in the Axio folder.")?;
        let dev = std::env::var("AXIO_DESKTOP_MODE").as_deref() == Ok("dev");
        if !dev && !app_dir.join(".next").join("BUILD_ID").is_file() {
            return Err("Axio has no production build yet. Run `npm run axio` once (it builds), or `npm run build --workspace @ax-harness/workbench`.".into());
        }
        Ok(Runtime::Repo { node, next_bin, app_dir: canonical(app_dir), dev })
    }

    fn timeout(&self) -> Duration {
        match self {
            Runtime::Repo { dev: true, .. } => Duration::from_secs(300),
            _ => Duration::from_secs(90),
        }
    }
}

fn canonical(path: PathBuf) -> PathBuf {
    let resolved = fs::canonicalize(&path).unwrap_or(path);
    // Keep a plain drive path: Node and Next do not need the \\?\ form.
    let text = resolved.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => resolved,
    }
}

pub struct Backend {
    pub port: u16,
    token: String,
    child: Child,
    owned: Owned,
    log: PathBuf,
    timeout: Duration,
}

impl Backend {
    pub fn start(runtime: &Runtime, path: &OsString, log_dir: &Path) -> Result<Backend, String> {
        let port = free_port().ok_or("No free local port was found.")?;
        let token = secret()?;
        fs::create_dir_all(log_dir).map_err(|error| format!("Could not create the log folder: {error}"))?;
        let log = log_dir.join("server.log");
        rotate(&log);
        let out = OpenOptions::new().create(true).append(true).open(&log).map_err(|error| error.to_string())?;
        let err = out.try_clone().map_err(|error| error.to_string())?;
        let mut command = match runtime {
            Runtime::Repo { node, next_bin, app_dir, dev } => {
                let mut command = Command::new(node);
                command
                    .arg(next_bin)
                    .arg(if *dev { "dev" } else { "start" })
                    .args(["--hostname", "127.0.0.1", "--port", &port.to_string()])
                    .current_dir(app_dir);
                command
            }
            Runtime::Bundled { node, server_js } => {
                let mut command = Command::new(node);
                command
                    .arg(server_js)
                    .env("PORT", port.to_string())
                    .env("HOSTNAME", "127.0.0.1")
                    .current_dir(server_js.parent().unwrap_or(Path::new(".")));
                command
            }
        };
        command
            .env("AX_WORKBENCH_TOKEN", &token)
            .env("NEXT_TELEMETRY_DISABLED", "1")
            .env("AXIO_DESKTOP", "1")
            .env("PATH", path)
            .stdin(Stdio::null())
            .stdout(Stdio::from(out))
            .stderr(Stdio::from(err));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let child = command.spawn().map_err(|error| format!("Could not start Node: {error}"))?;
        let owned = Owned::adopt(&child);
        Ok(Backend { port, token, child, owned, log, timeout: runtime.timeout() })
    }

    /// Waits until our own process answers on our port as Axio does.
    pub fn wait_ready(&mut self, cancelled: impl Fn() -> bool) -> Result<(), String> {
        let deadline = Instant::now() + self.timeout;
        while Instant::now() < deadline {
            if cancelled() {
                return Err("Startup was cancelled.".into());
            }
            if !self.alive() {
                return Err(format!("Axio's server stopped while starting.{}", self.log_tail()));
            }
            if answers_as_axio(self.port) && self.owned.holds(&self.child, self.port) {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(250));
        }
        Err(format!("Axio's server did not start within {} seconds.{}", self.timeout.as_secs(), self.log_tail()))
    }

    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    pub fn contained(&self) -> bool {
        self.owned.contained()
    }

    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    /// The one-time navigation that trades the secret for Axio's cookie. Axio answers
    /// 303 to `/`, so the secret is in neither the address nor the history afterwards.
    pub fn unlock_url(&self) -> String {
        format!("{}/unlock?token={}", self.origin(), self.token)
    }

    /// Terminals and assistant turns still running, counted across Work and Personal.
    pub fn running_work(&self) -> (usize, usize) {
        let mut terminals = 0;
        let mut turns = 0;
        for mode in ["work", "personal"] {
            if let Some(list) = self.get_json("/api/terminals", mode) {
                terminals += count(&list["terminals"], |item| item["status"] == "running");
            }
            if let Some(list) = self.get_json("/api/sessions", mode) {
                turns += count(&list["sessions"], |item| item["status"] == "running" && item["provider"] != "manual");
            }
        }
        (terminals, turns)
    }

    fn get_json(&self, path: &str, mode: &str) -> Option<serde_json::Value> {
        let request = format!(
            "GET {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nOrigin: {origin}\r\nCookie: ax_workbench={token}; axio_mode={mode}\r\nAccept: application/json\r\n\r\n",
            port = self.port,
            origin = self.origin(),
            token = self.token,
        );
        let response = exchange(self.port, &request, Duration::from_secs(3))?;
        let body = response.split_once("\r\n\r\n")?.1;
        serde_json::from_str(body).ok()
    }

    pub fn stop(&mut self) {
        self.owned.stop(&mut self.child);
    }

    pub fn log_path(&self) -> &Path {
        &self.log
    }

    /// The last meaningful lines of the server log, for an error message. Next.js
    /// does not print its environment, so the secret is not in this log.
    pub fn log_tail(&self) -> String {
        let text = fs::read_to_string(&self.log).unwrap_or_default();
        let lines: Vec<&str> = text
            .lines()
            .filter(|line| !line.trim().is_empty() && !line.trim_start().starts_with("at "))
            .collect();
        let tail = lines[lines.len().saturating_sub(4)..].join("\n");
        if tail.is_empty() { String::new() } else { format!("\n\n{tail}") }
    }
}

impl Drop for Backend {
    fn drop(&mut self) {
        self.stop();
    }
}

fn count(list: &serde_json::Value, keep: impl Fn(&serde_json::Value) -> bool) -> usize {
    list.as_array().map(|items| items.iter().filter(|item| keep(item)).count()).unwrap_or(0)
}

fn free_port() -> Option<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).ok()?;
    listener.local_addr().ok().map(|address| address.port())
}

fn secret() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| format!("No secure random source: {error}"))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn rotate(log: &Path) {
    if fs::metadata(log).map(|meta| meta.len() > LOG_LIMIT).unwrap_or(false) {
        let _ = fs::rename(log, log.with_extension("1.log"));
    }
}

fn exchange(port: u16, request: &str, timeout: Duration) -> Option<String> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(800)).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.set_write_timeout(Some(timeout)).ok()?;
    stream.write_all(request.as_bytes()).ok()?;
    let mut bytes = Vec::new();
    let _ = stream.take(2 * 1024 * 1024).read_to_end(&mut bytes);
    if bytes.is_empty() { None } else { Some(String::from_utf8_lossy(&bytes).into_owned()) }
}

/// Axio, asked for /unlock without a secret, refuses with its own words. Nothing
/// secret is sent.
pub fn answers_as_axio(port: u16) -> bool {
    let request = format!("GET /unlock HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    match exchange(port, &request, Duration::from_secs(2)) {
        Some(response) => {
            let status = response.lines().next().unwrap_or("");
            status.starts_with("HTTP/1.") && status.contains(" 403") && response.contains(AXIO_SIGNATURE)
        }
        None => false,
    }
}
