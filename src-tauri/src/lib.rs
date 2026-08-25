#[cfg(target_os = "macos")]
use tauri::Manager;

mod oauth;

/// Set the macOS window to have a transparent titlebar with a white background.
#[cfg(target_os = "macos")]
#[allow(deprecated)]
fn setup_macos_window(window: &tauri::WebviewWindow) {
    use cocoa::appkit::{NSColor, NSWindow};
    use cocoa::base::{id, nil};

    let ns_window = window.ns_window().unwrap() as id;
    unsafe {
        let bg_color = NSColor::colorWithRed_green_blue_alpha_(
            nil,
            255.0 / 255.0,
            255.0 / 255.0,
            255.0 / 255.0,
            1.0,
        );
        ns_window.setBackgroundColor_(bg_color);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![oauth::wait_oauth_callback])
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            {
                let window = _app.get_webview_window("main").unwrap();
                setup_macos_window(&window);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Letter");
}
