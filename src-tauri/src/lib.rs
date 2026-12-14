//! Resonance desktop shell. The whole suite is the same static web build as
//! the website (../dist); this adds what a browser can't do well: a native
//! "Save as" dialog for every export, remembering the last folder used.

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
struct LastDir(Mutex<Option<PathBuf>>);

/// Decode the %XX escapes of encodeURIComponent (file names are ASCII-safe
/// after stampName(), but tools may pass their own).
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() && s.is_char_boundary(i + 3) {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Body: the file's raw bytes. Header `x-file-name`: suggested name.
/// Returns the saved path, or None if the person cancelled.
#[tauri::command]
async fn save_file(
    app: AppHandle,
    last: State<'_, LastDir>,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("save_file expects raw bytes".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "resonance-export".into());

    let start = last
        .0
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .or_else(|| app.path().picture_dir().ok())
        .or_else(|| app.path().download_dir().ok());

    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(dir) = start {
        dialog = dialog.set_directory(dir);
    }
    if let Some(ext) = name.rsplit_once('.').map(|(_, e)| e.to_string()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext.as_str()]);
    }

    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("Could not save {}: {e}", path.display()))?;
    if let (Some(parent), Ok(mut g)) = (path.parent(), last.0.lock()) {
        *g = Some(parent.to_path_buf());
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(LastDir::default())
        .invoke_handler(tauri::generate_handler![save_file])
        .run(tauri::generate_context!())
        .expect("error while running Resonance");
}
