use once_cell::sync::Lazy;
use portable_pty::{CommandBuilder, MasterPty, NativePtySystem, PtySize, PtySystem};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::Emitter;
use tauri::{AppHandle, Manager};

static PTY_MASTER: Lazy<Arc<Mutex<HashMap<String, Box<dyn MasterPty + Send>>>>> =
    Lazy::new(|| Arc::new(Mutex::new(HashMap::new())));

static PTY_WRITER: Lazy<Arc<Mutex<HashMap<String, Box<dyn Write + Send>>>>> =
    Lazy::new(|| Arc::new(Mutex::new(HashMap::new())));

static LSP_WRITERS: Lazy<Arc<Mutex<HashMap<String, std::process::ChildStdin>>>> =
    Lazy::new(|| Arc::new(Mutex::new(HashMap::new())));

#[tauri::command]
fn start_lsp(
    app: AppHandle,
    language_id: String,
    command: String,
    args: Vec<String>,
    cwd: Option<String>,
) -> Result<(), String> {
    {
        let writers = LSP_WRITERS.lock().unwrap();
        if writers.contains_key(&language_id) {
            return Ok(());
        }
    }

    let mut cmd = std::process::Command::new(&command);
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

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
            cmd.current_dir(expanded_path);
        }
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn LSP {}: {}", command, e))?;

    let stdin = child.stdin.take().ok_or("Failed to open stdin")?;
    let mut stdout = child.stdout.take().ok_or("Failed to open stdout")?;
    let mut stderr = child.stderr.take().ok_or("Failed to open stderr")?;

    LSP_WRITERS
        .lock()
        .unwrap()
        .insert(language_id.clone(), stdin);

    let app_handle = app.clone();
    let lang_id_out = language_id.clone();

    // Read stdout
    std::thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        let event_name = format!("lsp:message:{}", lang_id_out);
        loop {
            match stdout.read(&mut buffer) {
                Ok(n) if n > 0 => {
                    let data = String::from_utf8_lossy(&buffer[..n]).to_string();
                    let _ = app_handle.emit(&event_name, data);
                }
                _ => break,
            }
        }
    });

    let lang_id_err = language_id.clone();
    let app_handle_err = app.clone();
    // Read stderr for debugging and emit to frontend
    std::thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        let event_name = format!("lsp:stderr:{}", lang_id_err);
        loop {
            match stderr.read(&mut buffer) {
                Ok(n) if n > 0 => {
                    let err = String::from_utf8_lossy(&buffer[..n]).to_string();
                    eprintln!("LSP [{}] stderr: {}", lang_id_err, err);
                    let _ = app_handle_err.emit(&event_name, err);
                }
                _ => break,
            }
        }
    });

    let app_handle_exit = app.clone();
    let lang_id_exit = language_id.clone();
    std::thread::spawn(move || {
        let _ = child.wait();
        LSP_WRITERS.lock().unwrap().remove(&lang_id_exit);
        let _ = app_handle_exit.emit(&format!("lsp:exit:{}", lang_id_exit), ());
    });

    Ok(())
}

#[tauri::command]
fn write_to_lsp(language_id: String, message: String) -> Result<(), String> {
    if let Some(writer) = LSP_WRITERS.lock().unwrap().get_mut(&language_id) {
        writer
            .write_all(message.as_bytes())
            .map_err(|e| e.to_string())?;
        writer.flush().map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err(format!("LSP writer not found for {}", language_id))
    }
}

#[tauri::command]
fn start_shell(
    app: AppHandle,
    pane_id: String,
    rows: u16,
    cols: u16,
    cwd: Option<String>,
    command: Option<String>,
) {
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

    PTY_MASTER
        .lock()
        .unwrap()
        .insert(pane_id.clone(), pair.master);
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

#[tauri::command]
fn get_semantic_tokens(language: String, content: String) -> Result<Vec<u32>, String> {
    let mut parser = tree_sitter::Parser::new();

    let ts_lang = match language.as_str() {
        "rust" => tree_sitter_rust::language(),
        "typescript" => tree_sitter_typescript::language_typescript(),
        "tsx" => tree_sitter_typescript::language_tsx(),
        "javascript" | "jsx" => tree_sitter_javascript::language(),
        "toml" => tree_sitter_toml::language(),
        _ => return Err(format!("Unsupported language: {}", language)),
    };

    parser.set_language(ts_lang).map_err(|e| e.to_string())?;
    let tree = parser
        .parse(&content, None)
        .ok_or("Failed to parse content")?;

    fn get_token_type(kind: &str) -> Option<u32> {
        match kind {
            "comment" | "line_comment" | "block_comment" => Some(0),
            "string" | "string_literal" | "raw_string_literal" | "string_content" => Some(1),
            "keyword" | "let" | "const" | "fn" | "function" | "type" | "interface" | "enum"
            | "struct" | "impl" | "use" | "mod" | "pub" | "crate" | "async" | "await" | "match"
            | "if" | "else" | "for" | "loop" | "while" | "return" | "break" | "continue" => Some(2),
            "number" | "integer_literal" | "float_literal" | "integer" | "float" => Some(3),
            "boolean" => Some(4),
            "operator" | "=" | "+" | "-" | "*" | "/" | "%" | "==" | "!=" | "<" | ">" | "<="
            | ">=" | "&&" | "||" | "!" | "&" | "|" | "^" | "<<" | ">>" | "+=" | "-=" | "*="
            | "/=" | "%=" | "&=" | "|=" | "^=" | "<<=" | ">>=" | "=>" | "->" | "[" | "]"
            | "{" | "}" | "." | "," => Some(5),
            "type_identifier" | "primitive_type" => Some(7),
            "struct_specifier" => Some(8),
            "class_declaration" | "class" => Some(9),
            "interface_declaration" => Some(10),
            "enum_declaration" => Some(11),
            "function_item" | "function_declaration" | "call_expression" | "identifier"
                if kind.contains("function") =>
            {
                Some(13)
            }
            "method_declaration" | "method_definition" => Some(14),
            "macro_definition" | "macro_invocation" => Some(15),
            "variable_declaration" | "identifier" | "bare_key" | "quoted_key" => Some(16),
            "parameter" | "formal_parameters" => Some(17),
            "property_identifier" | "field_identifier" => Some(18),
            _ => None,
        }
    }

    let mut raw_tokens = Vec::new();
    let mut stack = vec![tree.root_node()];
    while let Some(node) = stack.pop() {
        let child_count = node.child_count();
        if child_count == 0 {
            let kind = node.kind();
            if let Some(token_type) = get_token_type(kind) {
                let start = node.start_position();
                let end = node.end_position();
                if start.row == end.row {
                    raw_tokens.push((
                        start.row as u32,
                        start.column as u32,
                        (end.column - start.column) as u32,
                        token_type,
                    ));
                }
            }
        } else {
            for i in (0..child_count).rev() {
                stack.push(node.child(i).unwrap());
            }
        }
    }

    raw_tokens.sort_by(|a, b| {
        if a.0 != b.0 {
            a.0.cmp(&b.0)
        } else {
            a.1.cmp(&b.1)
        }
    });

    let mut delta_tokens = Vec::new();
    let mut last_line = 0;
    let mut last_start = 0;

    // De-duplicate/de-overlap tokens on the same line
    let mut filtered_tokens = Vec::new();
    if !raw_tokens.is_empty() {
        let mut current = raw_tokens[0];
        for next in raw_tokens.into_iter().skip(1) {
            if next.0 == current.0 {
                // Same line, check overlap
                if next.1 < current.1 + current.2 {
                    // Overlap! If this happens, skip the one that starts later
                    continue;
                }
            }
            filtered_tokens.push(current);
            current = next;
        }
        filtered_tokens.push(current);
    }

    for (line, char, length, token_type) in filtered_tokens {
        let delta_line = line - last_line;
        let delta_start = if delta_line == 0 {
            char.saturating_sub(last_start)
        } else {
            char
        };
        delta_tokens.push(delta_line);
        delta_tokens.push(delta_start);
        delta_tokens.push(length);
        delta_tokens.push(token_type);
        delta_tokens.push(0);
        last_line = line;
        last_start = char;
    }

    Ok(delta_tokens)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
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
            load_projects,
            start_lsp,
            write_to_lsp,
            get_semantic_tokens
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
