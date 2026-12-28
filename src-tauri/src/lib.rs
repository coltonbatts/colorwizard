mod commands;
mod license;
mod license_commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::DbState::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            commands::cw_init_database,
            commands::recovery::cw_project_snapshot,
            commands::recovery::cw_project_plan,
            commands::recovery::cw_project_restore,
            commands::recovery::cw_project_write,
            commands::cw_read_file_as_data_url,
            commands::cw_create_project,
            commands::cw_list_projects,
            commands::cw_get_project,
            commands::cw_update_project,
            commands::cw_delete_project,
            commands::cw_save_palettes,
            commands::cw_load_palettes,
            commands::cw_save_pinned_colors,
            commands::cw_load_pinned_colors,
            commands::cw_set_app_setting,
            commands::cw_get_app_setting,
            license_commands::cw_validate_license_key,
            license_commands::cw_set_license_key,
            license_commands::cw_get_license_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
