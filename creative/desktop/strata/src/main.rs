#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The page does all the work. This shell only saves files where the person says, and hands
//! printable pages to the default browser, because a web view cannot print a frame.

use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

/// The file name travels in a header; the body is the file itself. Returns false if canceled.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("No file to save.".into());
    };
    let name = request.headers().get("file-name").and_then(|v| v.to_str().ok()).unwrap_or("strata.zip").to_owned();
    let bytes = bytes.clone();
    let Some(path) = app.dialog().file().set_file_name(name).blocking_save_file() else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("Could not write {}: {e}", path.display()))?;
    Ok(true)
}

#[tauri::command]
fn open_page(html: String) -> Result<(), String> {
    let path = std::env::temp_dir().join("strata-print.html");
    std::fs::write(&path, html).map_err(|e| e.to_string())?;
    std::process::Command::new("/usr/bin/open").arg(&path).status().map_err(|e| e.to_string())?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_file, open_page])
        .run(tauri::generate_context!())
        .expect("Strata could not start");
}
