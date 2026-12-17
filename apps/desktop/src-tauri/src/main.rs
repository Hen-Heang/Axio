//! Axio desktop: one native window around Axio's existing local server.
//!
//! The window starts on a bundled loading page, starts and owns its own server
//! (backend.rs), proves the port is held by that server (owned.rs), then opens Axio
//! through the same one-time unlock the browser launcher prints. Axio's own pages
//! receive no Tauri API: the only native actions they can ask for are a folder
//! picker and opening an outside link, requested through a fixed pop-up address that
//! is caught here and never loaded.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod env;
mod owned;

use std::{
    ffi::OsString,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use backend::{Backend, Runtime};
use serde::{Deserialize, Serialize};
use tauri::{
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{NewWindowFeatures, NewWindowResponse},
    AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

/// The pop-up address Axio's pages use to ask for a native action. It is never loaded.
const NATIVE_HOST: &str = "axio.desktop";
/// Window geometry is remembered; whether it was visible is not (it opens when ready).
fn state_flags() -> StateFlags {
    StateFlags::all() & !StateFlags::VISIBLE
}

/// Runs in every page. It holds no secret; on Axio's own origin it offers the
/// platform adapter a folder picker, and nowhere else.
const INIT_SCRIPT: &str = r#"
(() => {
  if (location.hostname !== '127.0.0.1') return;
  const waiting = new Map();
  window.addEventListener('axio-desktop', event => {
    const detail = event.detail || {};
    const done = waiting.get(detail.request);
    if (done) { waiting.delete(detail.request); done(typeof detail.path === 'string' ? detail.path : null); }
  });
  Object.defineProperty(window, '__AXIO_DESKTOP__', {
    value: Object.freeze({
      version: 1,
      pickFolder() {
        const request = Math.random().toString(36).slice(2) + Date.now().toString(36);
        return new Promise(resolve => {
          waiting.set(request, resolve);
          window.open('https://axio.desktop/pick-folder?request=' + request, '_blank');
        });
      },
    }),
  });
})();
"#;

#[derive(Clone, Serialize, Default)]
struct Status {
    /// starting | ready | failed | stopped
    state: String,
    message: String,
    detail: String,
    warnings: Vec<String>,
    contained: bool,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Settings {
    /// Closing the window hides it; Quit (tray) ends Axio.
    #[serde(default)]
    keep_running_in_background: bool,
}

struct Shell {
    backend: Mutex<Option<Backend>>,
    /// Our server's origin while it runs; read on every navigation, so it has its own lock.
    origin: Mutex<Option<String>>,
    status: Mutex<Status>,
    generation: AtomicU64,
    quitting: AtomicBool,
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    log_dir: PathBuf,
    path: OsString,
    loading_url: Mutex<Option<Url>>,
}

impl Shell {
    fn set_status(&self, state: &str, message: impl Into<String>, detail: impl Into<String>) {
        if let Ok(mut status) = self.status.lock() {
            status.state = state.into();
            status.message = message.into();
            status.detail = detail.into();
        }
    }

    fn origin(&self) -> Option<String> {
        self.origin.lock().ok()?.clone()
    }

    fn set_origin(&self, origin: Option<String>) {
        if let Ok(mut slot) = self.origin.lock() {
            *slot = origin;
        }
    }

    fn save_settings(&self) {
        if let Ok(settings) = self.settings.lock() {
            if let Some(parent) = self.settings_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(text) = serde_json::to_string_pretty(&*settings) {
                let _ = fs::write(&self.settings_path, text);
            }
        }
    }
}

fn shell(app: &AppHandle) -> tauri::State<'_, Arc<Shell>> {
    app.state::<Arc<Shell>>()
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show_main(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

// ── Commands (granted to the bundled loading page only) ─────────────────────────

#[tauri::command]
fn backend_status(app: AppHandle) -> Status {
    shell(&app).status.lock().map(|status| status.clone()).unwrap_or_default()
}

#[tauri::command]
fn restart_backend(app: AppHandle) {
    start_backend(app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    request_quit(app);
}

// ── Server lifecycle ────────────────────────────────────────────────────────────

fn start_backend(app: AppHandle) {
    thread::spawn(move || {
        let state = shell(&app).inner().clone();
        let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
        // A previous server of ours, if any, is stopped first: never two at once.
        state.set_origin(None);
        if let Ok(mut slot) = state.backend.lock() {
            slot.take();
        }
        if let (Some(window), Ok(loading)) = (main_window(&app), state.loading_url.lock()) {
            if let Some(url) = loading.clone() {
                if window.url().map(|current| current != url).unwrap_or(true) {
                    let _ = window.navigate(url);
                }
            }
        }
        state.set_status("starting", "Starting Axio…", "");
        let resources = app.path().resource_dir().ok();
        let runtime = match Runtime::find(resources.as_deref(), &state.path) {
            Ok(runtime) => runtime,
            Err(message) => return state.set_status("failed", "Axio could not start", message),
        };
        state.set_status("starting", "Starting Axio…", runtime.describe());
        let mut server = match Backend::start(&runtime, &state.path, &state.log_dir) {
            Ok(server) => server,
            Err(message) => return state.set_status("failed", "Axio could not start", message),
        };
        let cancelled = || state.quitting.load(Ordering::SeqCst) || state.generation.load(Ordering::SeqCst) != generation;
        if let Err(message) = server.wait_ready(cancelled) {
            let detail = format!("{message}\n\nServer log: {}", server.log_path().display());
            drop(server);
            return state.set_status("failed", "Axio could not start", detail);
        }
        if let Ok(mut status) = state.status.lock() {
            status.contained = server.contained();
        }
        let unlock = server.unlock_url();
        state.set_origin(Some(server.origin()));
        if let Ok(mut slot) = state.backend.lock() {
            *slot = Some(server);
        }
        state.set_status("ready", "Axio is ready", "");
        if let (Some(window), Ok(url)) = (main_window(&app), Url::parse(&unlock)) {
            let _ = window.navigate(url);
        }
        watch(app, generation);
    });
}

/// Notices our server stopping on its own and says so; it does not restart in a loop.
fn watch(app: AppHandle, generation: u64) {
    let state = shell(&app).inner().clone();
    loop {
        thread::sleep(Duration::from_secs(1));
        if state.quitting.load(Ordering::SeqCst) || state.generation.load(Ordering::SeqCst) != generation {
            return;
        }
        let stopped = state
            .backend
            .lock()
            .ok()
            .and_then(|mut slot| slot.as_mut().map(|server| (!server.alive()).then(|| server.log_tail())))
            .flatten();
        if let Some(tail) = stopped {
            state.set_origin(None);
            if let Ok(mut slot) = state.backend.lock() {
                slot.take();
            }
            state.set_status(
                "stopped",
                "Axio's server stopped",
                format!("Your records are kept. Open terminals and running turns ended with it.{tail}"),
            );
            if let (Some(window), Ok(loading)) = (main_window(&app), state.loading_url.lock()) {
                if let Some(url) = loading.clone() {
                    let _ = window.navigate(url);
                }
            }
            return;
        }
    }
}

fn request_quit(app: AppHandle) {
    thread::spawn(move || {
        let state = shell(&app).inner().clone();
        if state.quitting.load(Ordering::SeqCst) {
            return;
        }
        let (terminals, turns) = state
            .backend
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().map(Backend::running_work))
            .unwrap_or((0, 0));
        if terminals + turns > 0 {
            show_main(&app);
            let mut parts = Vec::new();
            if terminals > 0 {
                parts.push(format!("{terminals} terminal{}", if terminals == 1 { "" } else { "s" }));
            }
            if turns > 0 {
                parts.push(format!("{turns} assistant turn{}", if turns == 1 { "" } else { "s" }));
            }
            let confirmed = app
                .dialog()
                .message(format!(
                    "{} still running. Quitting stops them. Their history is kept, but they are not restarted next time.",
                    parts.join(" and ")
                ))
                .title("Quit Axio?")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom("Quit and stop them".into(), "Keep working".into()))
                .blocking_show();
            if !confirmed {
                return;
            }
        }
        state.quitting.store(true, Ordering::SeqCst);
        let _ = app.save_window_state(state_flags());
        if let Ok(mut slot) = state.backend.lock() {
            slot.take(); // Drop stops our server and everything it started.
        }
        app.exit(0);
    });
}

// ── Navigation and native actions ───────────────────────────────────────────────

fn same_origin(url: &Url, origin: &str) -> bool {
    Url::parse(origin).map(|own| own.origin() == url.origin()).unwrap_or(false)
}

fn is_loading_page(app: &AppHandle, url: &Url) -> bool {
    shell(app)
        .loading_url
        .lock()
        .ok()
        .and_then(|loading| loading.as_ref().map(|own| own.origin() == url.origin()))
        .unwrap_or(false)
}

/// The window may show the loading page and our own server, nothing else. Outside
/// http(s) links open in the person's browser instead.
fn allow_navigation(app: &AppHandle, url: &Url) -> bool {
    if is_loading_page(app, url) || shell(app).origin().is_some_and(|origin| same_origin(url, &origin)) {
        return true;
    }
    open_outside(url);
    false
}

fn new_window(app: &AppHandle, url: Url, _features: NewWindowFeatures) -> NewWindowResponse<Wry> {
    if url.scheme() == "https" && url.host_str() == Some(NATIVE_HOST) {
        native_action(app, &url);
    } else if shell(app).origin().is_some_and(|origin| same_origin(&url, &origin)) {
        // One window: an Axio link meant for a new tab opens here.
        if let Some(window) = main_window(app) {
            let _ = window.navigate(url);
        }
    } else {
        open_outside(&url);
    }
    NewWindowResponse::Deny
}

fn native_action(app: &AppHandle, url: &Url) {
    // Only Axio's own page, in the main window, may ask.
    let Some(window) = main_window(app) else { return };
    let Some(origin) = shell(app).origin() else { return };
    if !window.url().map(|current| same_origin(&current, &origin)).unwrap_or(false) {
        return;
    }
    if url.path() != "/pick-folder" {
        return;
    }
    let request: String = url
        .query_pairs()
        .find(|(key, _)| key == "request")
        .map(|(_, value)| value.chars().filter(|c| c.is_ascii_alphanumeric()).take(40).collect())
        .unwrap_or_default();
    if request.is_empty() {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        let picked = app
            .dialog()
            .file()
            .set_title("Choose a project folder")
            .blocking_pick_folder()
            .and_then(|path| path.into_path().ok())
            .map(|path| path.to_string_lossy().into_owned());
        let detail = serde_json::json!({ "request": request, "path": picked });
        if let Some(window) = main_window(&app) {
            let _ = window.eval(&format!(
                "window.dispatchEvent(new CustomEvent('axio-desktop', {{ detail: {detail} }}))"
            ));
        }
    });
}

/// Opens an http(s) address in the default browser. The address is parsed first and
/// passed as one argument; no shell is involved.
fn open_outside(url: &Url) {
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    let target = url.as_str().to_owned();
    #[cfg(windows)]
    let result = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &target]).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(&target).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(&target).spawn();
    let _ = result;
}

fn go_to(app: &AppHandle, path: &str) {
    show_main(app);
    let Some(origin) = shell(app).origin() else { return };
    if let (Some(window), Ok(url)) = (main_window(app), Url::parse(&format!("{origin}{path}"))) {
        let _ = window.navigate(url);
    }
}

// ── Window geometry ─────────────────────────────────────────────────────────────

/// After restoring the remembered geometry, a window that would open off every
/// screen (a monitor was unplugged, the scale changed) is centred on the primary one.
fn keep_on_screen(window: &WebviewWindow) {
    let (Ok(position), Ok(size)) = (window.outer_position(), window.outer_size()) else { return };
    let monitors = window.available_monitors().unwrap_or_default();
    let visible = monitors.iter().any(|monitor| {
        let (mx, my) = (monitor.position().x, monitor.position().y);
        let (mw, mh) = (monitor.size().width as i32, monitor.size().height as i32);
        let overlap_x = (position.x + size.width as i32).min(mx + mw) - position.x.max(mx);
        let overlap_y = (position.y + size.height as i32).min(my + mh) - position.y.max(my);
        overlap_x >= 160 && overlap_y >= 100
    });
    if !visible {
        if let Ok(Some(primary)) = window.primary_monitor() {
            let scale = primary.scale_factor();
            let width = (primary.size().width as f64 / scale * 0.9).min(1440.0);
            let height = (primary.size().height as f64 / scale * 0.9).min(900.0);
            let _ = window.set_size(tauri::LogicalSize::new(width, height));
        }
        let _ = window.center();
    }
}

fn main() {
    tauri::Builder::default()
        // Must be first: a second launch only focuses this window.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(state_flags())
                .skip_initial_state("main")
                .build(),
        )
        .invoke_handler(tauri::generate_handler![backend_status, restart_backend, quit_app])
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let log_dir = app.path().app_log_dir()?;
            let settings_path = config_dir.join("desktop.json");
            let settings: Settings =
                fs::read_to_string(&settings_path).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
            let path = env::fresh_path();
            let mut warnings = env::missing_tools(&path);
            let browser_port = std::env::var("AX_WORKBENCH_PORT").ok().and_then(|port| port.parse().ok()).unwrap_or(4317);
            if backend::answers_as_axio(browser_port) {
                warnings.push(format!(
                    "Axio is also running in a browser (port {browser_port}). Both use the same records: close one of them to avoid editing the same task twice."
                ));
            }
            let state = Arc::new(Shell {
                backend: Mutex::new(None),
            origin: Mutex::new(None),
                status: Mutex::new(Status { state: "starting".into(), message: "Starting Axio…".into(), warnings, ..Status::default() }),
                generation: AtomicU64::new(0),
                quitting: AtomicBool::new(false),
                settings: Mutex::new(settings.clone()),
                settings_path,
                log_dir,
                path,
                loading_url: Mutex::new(None),
            });
            app.manage(state.clone());

            let handle = app.handle().clone();
            let navigation = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Axio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(760.0, 520.0)
                .center()
                .visible(false)
                .background_color(tauri::window::Color(17, 17, 19, 255))
                .initialization_script(INIT_SCRIPT)
                .on_navigation(move |url| allow_navigation(&navigation, url))
                .on_new_window(move |url, features| new_window(&handle, url, features))
                .build()?;
            if let Ok(mut loading) = state.loading_url.lock() {
                *loading = window.url().ok();
            }
            let _ = window.restore_state(state_flags());
            keep_on_screen(&window);
            let _ = window.show();
            let _ = window.set_focus();

            let closing = app.handle().clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let state = shell(&closing).inner().clone();
                    let keep = state.settings.lock().map(|settings| settings.keep_running_in_background).unwrap_or(false);
                    if keep {
                        let _ = closing.save_window_state(state_flags());
                        if let Some(window) = main_window(&closing) {
                            let _ = window.hide();
                        }
                    } else {
                        request_quit(closing.clone());
                    }
                }
            });

            let open = MenuItem::with_id(app, "open", "Open Axio", true, None::<&str>)?;
            let trds = MenuItem::with_id(app, "trds", "My TRDs", true, None::<&str>)?;
            let terminals = MenuItem::with_id(app, "terminals", "Terminals", true, None::<&str>)?;
            let settings_item = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
            let keep = CheckMenuItem::with_id(
                app,
                "keep",
                "Keep running when the window is closed",
                true,
                settings.keep_running_in_background,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Quit Axio", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let separator2 = PredefinedMenuItem::separator(app)?;
            let items: [&dyn IsMenuItem<Wry>; 8] = [&open, &trds, &terminals, &settings_item, &separator, &keep, &separator2, &quit];
            let menu = Menu::with_items(app, &items)?;
            let keep_item = keep.clone();
            let mut tray = TrayIconBuilder::with_id("axio")
                .tooltip("Axio")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "trds" => go_to(app, "/work"),
                    "terminals" => go_to(app, "/terminals"),
                    "settings" => go_to(app, "/settings"),
                    "keep" => {
                        let state = shell(app).inner().clone();
                        let checked = keep_item.is_checked().unwrap_or(false);
                        if let Ok(mut settings) = state.settings.lock() {
                            settings.keep_running_in_background = checked;
                        }
                        state.save_settings();
                    }
                    "quit" => request_quit(app.clone()),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            start_backend(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the Axio window")
        .run(|app, event| {
            // However the app ends, our server and everything it started end with it.
            if let RunEvent::Exit = event {
                if let Ok(mut slot) = shell(app).backend.lock() {
                    slot.take();
                }
            }
        });
}
