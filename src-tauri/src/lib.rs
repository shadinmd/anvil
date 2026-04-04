use once_cell::sync::Lazy;
use portable_pty::{CommandBuilder, MasterPty, NativePtySystem, PtySize, PtySystem};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::AppHandle;
use tauri::Emitter;
use tauri::Manager;

static PTY_MASTER: Lazy<Arc<Mutex<HashMap<String, Box<dyn MasterPty + Send>>>>> =
    Lazy::new(|| Arc::new(Mutex::new(HashMap::new())));

static PTY_WRITER: Lazy<Arc<Mutex<HashMap<String, Box<dyn Write + Send>>>>> =
    Lazy::new(|| Arc::new(Mutex::new(HashMap::new())));

#[tauri::command]
fn start_shell(app: AppHandle, pane_id: String, rows: u16, cols: u16, cwd: Option<String>, command: Option<String>) {
    {
        let master = PTY_MASTER.lock().unwrap();
        if master.contains_key(&pane_id) {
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

    let (shell, mut args) = if cfg!(windows) {
        ("cmd.exe", vec![])
    } else {
        ("zsh", vec!["-l"])
    };

    if let Some(ref cmd_str) = command {
        if !cfg!(windows) {
            args.push("-c");
            args.push(cmd_str);
        }
    }

    let mut cmd = CommandBuilder::new(shell);
    cmd.args(args);
    cmd.env("TERM", "xterm-256color");

    if let Some(cwd) = cwd {
        let expanded_path = if cwd.starts_with('~') {
            if let Some(home) = std::env::var_os("HOME") {
                let mut p = std::path::PathBuf::from(home);
                if cwd.len() > 1 {
                    p.push(&cwd[2..]);
                }
                p
            } else {
                std::path::PathBuf::from(cwd)
            }
        } else {
            std::path::PathBuf::from(cwd)
        };
        if expanded_path.exists() {
            cmd.cwd(expanded_path);
        }
    }

    let mut child = pair.slave.spawn_command(cmd).unwrap();

    let reader = pair.master.try_clone_reader().unwrap();
    let writer = pair.master.take_writer().unwrap();

    PTY_MASTER.lock().unwrap().insert(pane_id.clone(), pair.master);
    PTY_WRITER.lock().unwrap().insert(pane_id.clone(), writer);

    let app_handle = app.clone();
    let reader_pane_id = pane_id.clone();

    std::thread::spawn(move || {
        let mut buffer = [0u8; 4096];
        let mut reader = reader;
        let event_name = format!("terminal:data:{}", reader_pane_id);

        loop {
            match reader.read(&mut buffer) {
                Ok(n) if n > 0 => {
                    let data = String::from_utf8_lossy(&buffer[..n]).to_string();
                    let _ = app_handle.emit(&event_name, data);
                }
                _ => break,
            }
        }
    });

    let app_handle_for_wait = app.clone();
    let wait_pane_id = pane_id.clone();
    std::thread::spawn(move || {
        let _ = child.wait();
        // Clean up HashMaps when child dies
        PTY_MASTER.lock().unwrap().remove(&wait_pane_id);
        PTY_WRITER.lock().unwrap().remove(&wait_pane_id);
        let _ = app_handle_for_wait.emit(&format!("terminal:exit:{}", wait_pane_id), ());
    });
}

#[tauri::command]
fn write_to_pty(pane_id: String, data: String) {
    if let Some(writer) = PTY_WRITER.lock().unwrap().get_mut(&pane_id) {
        let _ = writer.write_all(data.as_bytes());
        let _ = writer.flush();
    }
}

#[tauri::command]
fn resize_pty(pane_id: String, rows: u16, cols: u16) {
    if let Some(master) = PTY_MASTER.lock().unwrap().get_mut(&pane_id) {
        let _ = master.resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        });
    }
}

#[tauri::command]
fn close_pty(pane_id: String) {
    PTY_MASTER.lock().unwrap().remove(&pane_id);
    PTY_WRITER.lock().unwrap().remove(&pane_id);
}

#[tauri::command]
fn list_directories(path: String) -> Vec<String> {
    let path = if path.starts_with('~') {
        if let Some(home) = std::env::var_os("HOME") {
            let mut p = std::path::PathBuf::from(home);
            if path.len() > 1 {
                p.push(&path[2..]);
            }
            p
        } else {
            std::path::PathBuf::from(path)
        }
    } else {
        std::path::PathBuf::from(path)
    };

    if let Ok(entries) = std::fs::read_dir(path) {
        entries
            .filter_map(|entry| {
                let entry = entry.ok()?;
                if entry.file_type().ok()?.is_dir() {
                    Some(entry.file_name().to_string_lossy().to_string())
                } else {
                    None
                }
            })
            .collect()
    } else {
        vec![]
    }
}

#[derive(serde::Serialize)]
struct FileNode {
    name: String,
    path: String,
    relative_path: String,
    is_dir: bool,
    children: Option<Vec<FileNode>>,
}

#[tauri::command]
fn list_files_recursive(path: String) -> Vec<FileNode> {
    let root_path = if path.starts_with('~') {
        if let Some(home) = std::env::var_os("HOME") {
            let mut p = std::path::PathBuf::from(home);
            if path.len() > 1 {
                p.push(&path[2..]);
            }
            p
        } else {
            std::path::PathBuf::from(&path)
        }
    } else {
        std::path::PathBuf::from(&path)
    };

    fn read_dir_recursive(path: &std::path::Path, root: &std::path::Path) -> Vec<FileNode> {
        let mut nodes = Vec::new();
        if let Ok(entries) = std::fs::read_dir(path) {
            for entry in entries.filter_map(|e| e.ok()) {
                let name = entry.file_name().to_string_lossy().to_string();
                if name == ".git" || name == "node_modules" || name == "target" || name == "dist" {
                    continue;
                }
                let path_buf = entry.path();
                let is_dir = path_buf.is_dir();
                let relative_path = path_buf
                    .strip_prefix(root)
                    .unwrap_or(&path_buf)
                    .to_string_lossy()
                    .to_string();
                
                let children = if is_dir {
                    Some(read_dir_recursive(&path_buf, root))
                } else {
                    None
                };
                
                nodes.push(FileNode {
                    name,
                    path: path_buf.to_string_lossy().to_string(),
                    relative_path,
                    is_dir,
                    children,
                });
            }
        }
        nodes.sort_by(|a, b| {
            if a.is_dir != b.is_dir {
                b.is_dir.cmp(&a.is_dir)
            } else {
                a.name.to_lowercase().cmp(&b.name.to_lowercase())
            }
        });
        nodes
    }

    read_dir_recursive(&root_path, &root_path)
}

#[tauri::command]
fn list_files_flat(path: String) -> Vec<FileNode> {
    let root_path = if path.starts_with('~') {
        if let Some(home) = std::env::var_os("HOME") {
            let mut p = std::path::PathBuf::from(home);
            if path.len() > 1 {
                p.push(&path[2..]);
            }
            p
        } else {
            std::path::PathBuf::from(&path)
        }
    } else {
        std::path::PathBuf::from(&path)
    };

    let mut nodes = Vec::new();
    for result in ignore::WalkBuilder::new(&root_path)
        .hidden(false)
        .git_ignore(true)
        .build()
    {
        if let Ok(entry) = result {
            let path_buf = entry.path();
            if path_buf.is_file() {
                let name = path_buf
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                
                let relative_path = path_buf
                    .strip_prefix(&root_path)
                    .unwrap_or(path_buf)
                    .to_string_lossy()
                    .to_string();

                nodes.push(FileNode {
                    name,
                    path: path_buf.to_string_lossy().to_string(),
                    relative_path,
                    is_dir: false,
                    children: None,
                });
            }
        }
    }
    nodes
}

#[tauri::command]
fn read_file_content(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_file_content(path: String, content: String) -> Result<(), String> {
    std::fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_projects(app: AppHandle, projects_json: String) -> Result<(), String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    if !config_dir.exists() {
        let _ = std::fs::create_dir_all(&config_dir);
    }
    let config_path = config_dir.join("projects.json");
    std::fs::write(config_path, projects_json).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_projects(app: AppHandle) -> Result<String, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let config_path = config_dir.join("projects.json");
    if !config_path.exists() {
        return Ok("[]".to_string());
    }
    std::fs::read_to_string(config_path).map_err(|e| e.to_string())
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
            resize_pty,
            close_pty,
            list_directories,
            list_files_recursive,
            list_files_flat,
            read_file_content,
            write_file_content,
            save_projects,
            load_projects
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
