// SPDX-License-Identifier: Apache-2.0
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::Manager;

/// Spawns and supervises the bundled portable Node sidecar (`egret-wing-node`)
/// with automatic crash recovery (<800ms restart) so non-technical creators never see a dead workbench.
fn spawn_supervised_sidecar(resource_dir: std::path::PathBuf, port: u16) -> Arc<Mutex<Option<Child>>> {
    let holder: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
    let holder_clone = Arc::clone(&holder);

    thread::spawn(move || {
        let mut restarts: u32 = 0;
        loop {
            let sidecar_bin = if cfg!(target_os = "windows") {
                resource_dir.join("binaries").join("egret-wing-node.exe")
            } else {
                resource_dir.join("binaries").join("egret-wing-node")
            };
            let entry_mjs = resource_dir.join("bin").join("egret-wing.mjs");

            let mut cmd = Command::new(&sidecar_bin);
            cmd.arg(&entry_mjs)
                .arg("--no-open")
                .arg(format!("--port={}", port))
                .current_dir(&resource_dir)
                .env("EGRET_WING_DESKTOP_SHELL", "1")
                .env("EGRET_WING_WATCHDOG_RESTARTS", restarts.to_string())
                .stdout(Stdio::null())
                .stderr(Stdio::null());

            if let Ok(child) = cmd.spawn() {
                if let Ok(mut guard) = holder_clone.lock() {
                    *guard = Some(child);
                }
                loop {
                    thread::sleep(Duration::from_millis(750));
                    let exited = if let Ok(mut guard) = holder_clone.lock() {
                        match guard.as_mut() {
                            Some(c) => c.try_wait().ok().flatten().is_some(),
                            None => return,
                        }
                    } else {
                        false
                    };
                    if exited {
                        restarts += 1;
                        break;
                    }
                }
            } else {
                thread::sleep(Duration::from_secs(2));
            }
        }
    });

    holder
}

fn wait_for_local_server(port: u16, max_wait_ms: u64) {
    let step = 80;
    let mut waited = 0;
    while waited < max_wait_ms {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            return;
        }
        thread::sleep(Duration::from_millis(step));
        waited += step;
    }
}

fn main() {
    let port: u16 = 4777;
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // The workbench tells of a build that ended, failed or stopped making progress (capabilities/default.json).
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let res_dir = app.path().resource_dir().unwrap_or_else(|_| std::env::current_dir().unwrap());
            let sidecar_holder = spawn_supervised_sidecar(res_dir, port);
            wait_for_local_server(port, 8000);

            if let Some(win) = app.get_webview_window("main") {
                let target_url = format!("http://127.0.0.1:{}/?desktop=1", port);
                let _ = win.navigate(target_url.parse().unwrap());
                let holder_for_close = Arc::clone(&sidecar_holder);
                win.on_window_event(move |event| {
                    if let tauri::WindowEvent::Destroyed = event {
                        if let Ok(mut guard) = holder_for_close.lock() {
                            if let Some(mut c) = guard.take() {
                                let _ = c.kill();
                            }
                        }
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Egret Wing Tauri v2 desktop application");
}
