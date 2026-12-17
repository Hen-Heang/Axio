fn main() {
    // Only these commands exist, and the capability grants them to the bundled
    // loading page alone. Axio's own pages, served from 127.0.0.1, get no IPC.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["backend_status", "restart_backend", "quit_app"]),
        ),
    )
    .expect("failed to run tauri-build");
}
