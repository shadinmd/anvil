use once_cell::sync::Lazy;
use portable_pty::{CommandBuilder, MasterPty, NativePtySystem, PtySize, PtySystem};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::AppHandle;
use tauri::Emitter;

static PTY_MASTER: Lazy<Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>> =
    Lazy::new(|| Arc::new(Mutex::new(None)));

static PTY_WRITER: Lazy<Arc<Mutex<Option<Box<dyn Write + Send>>>>> =
    Lazy::new(|| Arc::new(Mutex::new(None)));

#[tauri::command]
fn start_shell(app: AppHandle, rows: u16, cols: u16) {
    {
        let master = PTY_MASTER.lock().unwrap();
        if master.is_some() {
            return;
        }
    }

    let pty_system = NativePtySystem::default();

    let rows = if rows == 0 { 24 } else { rows };
    let cols = if cols == 0 { 80 } else { cols };

    let pair = pty_system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .unwrap();

    let (shell, args) = if cfg!(windows) {
        ("cmd.exe", vec![])
    } else {
        ("zsh", vec!["-l"])
    };

    let mut cmd = CommandBuilder::new(shell);
    cmd.args(args);
    cmd.env("TERM", "xterm-256color");

    let mut child = pair.slave.spawn_command(cmd).unwrap();

    let reader = pair.master.try_clone_reader().unwrap();
    let writer = pair.master.take_writer().unwrap();

    *PTY_MASTER.lock().unwrap() = Some(pair.master);
    *PTY_WRITER.lock().unwrap() = Some(writer);

    let app_handle = app.clone();

    std::thread::spawn(move || {
        let mut buffer = [0u8; 4096];
        let mut reader = reader;

        loop {
            match reader.read(&mut buffer) {
                Ok(n) if n > 0 => {
                    let data = String::from_utf8_lossy(&buffer[..n]).to_string();
                    let _ = app_handle.emit("terminal:data", data);
                }
                _ => break,
            }
        }
    });

    let app_handle_for_wait = app.clone();
    std::thread::spawn(move || {
        let _ = child.wait();
        app_handle_for_wait.exit(0);
    });
}

#[tauri::command]
fn write_to_pty(data: String) {
    if let Some(writer) = PTY_WRITER.lock().unwrap().as_mut() {
        let _ = writer.write_all(data.as_bytes());
        let _ = writer.flush();
    }
}

#[tauri::command]
fn resize_pty(rows: u16, cols: u16) {
    if let Some(master) = PTY_MASTER.lock().unwrap().as_mut() {
        let _ = master.resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle();
            let quit_i = PredefinedMenuItem::quit(handle, None)?;
            let close_i = PredefinedMenuItem::close_window(handle, None)?;
            let fullscreen_i = PredefinedMenuItem::fullscreen(handle, Some("CmdOrCtrl+F"))?;
            let copy_i = PredefinedMenuItem::copy(handle, None)?;
            let paste_i = PredefinedMenuItem::paste(handle, None)?;

            // We omit the "Hide" menu item here to disable Cmd+H
            let app_menu = Submenu::with_items(handle, "Anvil", true, &[&quit_i, &close_i])?;

            let edit_menu = Submenu::with_items(handle, "Edit", true, &[&copy_i, &paste_i])?;

            let view_menu = Submenu::with_items(handle, "View", true, &[&fullscreen_i])?;

            let menu = Menu::with_items(handle, &[&app_menu, &edit_menu, &view_menu])?;
            app.set_menu(menu)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_shell,
            write_to_pty,
            resize_pty
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
