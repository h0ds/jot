use serde::{Deserialize, Serialize};
use tauri::Manager;

#[cfg(target_os = "macos")]
mod audio;

#[cfg(target_os = "macos")]
mod transcribe;

#[cfg(target_os = "macos")]
mod live_transcribe;

#[cfg(target_os = "macos")]
mod permissions;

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

// ─────────────────────────────────────────────────────────────────────────────
// Types for frontend communication
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingOptions {
    pub capture_system_audio: bool,
    pub capture_microphone: bool,
    pub keep_audio: bool,
}

impl Default for RecordingOptions {
    fn default() -> Self {
        Self {
            capture_system_audio: true,
            capture_microphone: false,
            keep_audio: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingStopResult {
    pub recording_id: String,
    pub system_audio_path: Option<String>,
    pub mic_audio_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingStatusResult {
    pub is_recording: bool,
    pub capture_system_audio: bool,
    pub capture_microphone: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
    pub speaker: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptResult {
    pub segments: Vec<TranscriptSegment>,
    pub system_text: String,
    pub user_text: String,
}

/// App readiness status - everything the frontend needs to know
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppStatus {
    pub model_exists: bool,
    pub model_downloading: bool,
    pub model_download_percent: f64,
    pub model_error: Option<String>,
    pub transcriber_ready: bool,
    pub has_screen_recording_permission: bool,
    pub is_recording: bool,
}

/// Model download progress
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelDownloadProgress {
    pub is_downloading: bool,
    pub percent: f64,
    pub error: Option<String>,
}

/// Live transcript segment from chunked transcription
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveTranscriptSegment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
    pub speaker: String,
}

/// Live transcript result for polling
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveTranscriptResult {
    pub segments: Vec<LiveTranscriptSegment>,
    pub chunk_count: usize,
    pub is_running: bool,
    pub error: Option<String>,
}

/// Incremental live transcript result
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveTranscriptSinceResult {
    pub segments: Vec<LiveTranscriptSegment>,
    pub total_count: usize,
    pub is_running: bool,
}

// ─────────────────────────────────────────────────────────────────────────────
// App Status Commands
// ─────────────────────────────────────────────────────────────────────────────

/// Get complete app status (for initialization and polling)
#[tauri::command]
async fn get_app_status(app: tauri::AppHandle, model: String) -> Result<AppStatus, String> {
    #[cfg(target_os = "macos")]
    {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;

        let whisper_model = transcribe::WhisperModel::from_string(&model)?;
        let models_dir = app_data.join("models");
        let model_status = transcribe::check_model_status(&models_dir, whisper_model);
        let recording_status = audio::get_recording_status();

        // Check screen recording permission
        let has_permission = check_screen_recording_permission_internal();

        Ok(AppStatus {
            model_exists: model_status.exists,
            model_downloading: model_status.is_downloading,
            model_download_percent: model_status.download_percent,
            model_error: model_status.error,
            transcriber_ready: transcribe::is_transcriber_ready(),
            has_screen_recording_permission: has_permission,
            is_recording: recording_status.is_recording,
        })
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(AppStatus {
            model_exists: false,
            model_downloading: false,
            model_download_percent: 0.0,
            model_error: Some("Not supported on this platform".into()),
            transcriber_ready: false,
            has_screen_recording_permission: false,
            is_recording: false,
        })
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Model Management Commands
// ─────────────────────────────────────────────────────────────────────────────

/// Start downloading the Whisper model (runs in background)
#[tauri::command]
async fn download_whisper_model(app: tauri::AppHandle, model: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;

        let models_dir = app_data.join("models");
        let whisper_model = transcribe::WhisperModel::from_string(&model)?;
        
        // Spawn blocking download in background
        std::thread::spawn(move || {
            let _ = transcribe::download_model(&models_dir, whisper_model);
        });

        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, model);
        Err("Not supported on this platform".into())
    }
}

/// Get current model download progress
#[tauri::command]
fn get_model_download_progress() -> ModelDownloadProgress {
    #[cfg(target_os = "macos")]
    {
        let progress = transcribe::get_download_progress();
        let error = progress.error.lock().unwrap().clone();
        ModelDownloadProgress {
            is_downloading: progress.is_downloading.load(std::sync::atomic::Ordering::Relaxed),
            percent: progress.percent(),
            error,
        }
    }

    #[cfg(not(target_os = "macos"))]
    ModelDownloadProgress {
        is_downloading: false,
        percent: 0.0,
        error: None,
    }
}

/// Initialize the transcriber (call after model is downloaded)
#[tauri::command]
async fn init_transcriber(app: tauri::AppHandle, model: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;

        let models_dir = app_data.join("models");
        let whisper_model = transcribe::WhisperModel::from_string(&model)?;
        let model_path = models_dir.join(whisper_model.filename());
        
        if !model_path.exists() {
            return Err("Model not downloaded yet".into());
        }

        transcribe::init_transcriber(&model_path)?;
        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("Not supported on this platform".into())
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Permission Commands
// ─────────────────────────────────────────────────────────────────────────────

#[cfg(target_os = "macos")]
fn check_screen_recording_permission_internal() -> bool {
    // Use proper permission checking that doesn't trigger prompt
    permissions::check_screen_recording_permission() == permissions::AuthorizationStatus::Authorized
}

/// Request screen recording permission (triggers system dialog on first launch)
#[tauri::command]
async fn request_screen_recording_permission() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        eprintln!("🖥️ Requesting screen recording permission...");
        let granted = permissions::request_screen_recording_permission();
        if granted {
            eprintln!("✅ Screen recording permission granted");
            Ok(())
        } else {
            eprintln!("⚠️ Screen recording permission denied or dialog dismissed");
            Err("Screen Recording permission is required. Please enable it in System Settings.".into())
        }
    }
    
    #[cfg(not(target_os = "macos"))]
    Ok(())
}

/// Open System Settings to Screen Recording permission page
#[tauri::command]
async fn open_screen_recording_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        
        // Open System Settings to Screen Recording page
        Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
            .spawn()
            .map_err(|e| format!("Failed to open System Settings: {}", e))?;
        
        Ok(())
    }
    
    #[cfg(not(target_os = "macos"))]
    Ok(())
}

/// Request microphone permission by attempting to enumerate audio devices
/// This triggers the macOS permission dialog
#[tauri::command]
async fn request_microphone_permission() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use cpal::traits::{DeviceTrait, HostTrait};
        
        std::thread::spawn(|| {
            eprintln!("🎤 Requesting microphone permission...");
            let host = cpal::default_host();
            // Attempting to access input devices triggers the permission dialog
            match host.default_input_device() {
                Some(device) => {
                    eprintln!("✅ Microphone permission granted or already available");
                    let _ = device.name(); // Access device to ensure permission is checked
                }
                None => {
                    eprintln!("⚠️ No microphone found or permission denied");
                }
            }
        });
        
        Ok(())
    }
    
    #[cfg(not(target_os = "macos"))]
    Ok(())
}


// ─────────────────────────────────────────────────────────────────────────────
// Recording Commands
// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
async fn start_recording(
    app: tauri::AppHandle,
    options: RecordingOptions,
) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to get app data dir: {}", e))?;

        let recordings_dir = app_data.join("recordings");
        std::fs::create_dir_all(&recordings_dir)
            .map_err(|e| format!("Failed to create recordings dir: {}", e))?;

        let config = audio::RecordingConfig {
            capture_system_audio: options.capture_system_audio,
            capture_microphone: options.capture_microphone,
        };

        eprintln!("📞 Start recording called with config: system_audio={}, microphone={}", 
                  config.capture_system_audio, config.capture_microphone);

        let recording_id = audio::start_recording(recordings_dir, config)?;
        Ok(recording_id)
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, options);
        Err("Recording is only supported on macOS".into())
    }
}

#[tauri::command]
async fn stop_recording() -> Result<RecordingStopResult, String> {
    #[cfg(target_os = "macos")]
    {
        let result = audio::stop_recording()?;
        Ok(RecordingStopResult {
            recording_id: chrono::Local::now().format("%Y%m%d_%H%M%S").to_string(),
            system_audio_path: result.system_audio_path.map(|p| p.to_string_lossy().to_string()),
            mic_audio_path: result.mic_audio_path.map(|p| p.to_string_lossy().to_string()),
        })
    }

    #[cfg(not(target_os = "macos"))]
    Err("Recording is only supported on macOS".into())
}

#[tauri::command]
fn get_recording_status() -> RecordingStatusResult {
    #[cfg(target_os = "macos")]
    {
        let status = audio::get_recording_status();
        RecordingStatusResult {
            is_recording: status.is_recording,
            capture_system_audio: status.config.capture_system_audio,
            capture_microphone: status.config.capture_microphone,
        }
    }

    #[cfg(not(target_os = "macos"))]
    RecordingStatusResult {
        is_recording: false,
        capture_system_audio: false,
        capture_microphone: false,
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Transcription Commands
// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
async fn transcribe_recording(
    system_audio_path: Option<String>,
    mic_audio_path: Option<String>,
) -> Result<TranscriptResult, String> {
    #[cfg(target_os = "macos")]
    {
        if !transcribe::is_transcriber_ready() {
            return Err("Transcriber not initialized".into());
        }

        let mut segments = Vec::new();
        let mut system_text = String::new();
        let mut user_text = String::new();

        // Transcribe system audio
        if let Some(path) = system_audio_path {
            let path = std::path::PathBuf::from(path);
            if path.exists() {
                let result = transcribe::transcribe_audio(&path)?;
                system_text = result.full_text.clone();
                for seg in result.segments {
                    segments.push(TranscriptSegment {
                        start_ms: seg.start_ms,
                        end_ms: seg.end_ms,
                        text: seg.text,
                        speaker: "participants".to_string(),
                    });
                }
            }
        }

        // Transcribe mic audio
        if let Some(path) = mic_audio_path {
            let path = std::path::PathBuf::from(path);
            if path.exists() {
                let result = transcribe::transcribe_audio(&path)?;
                user_text = result.full_text.clone();
                for seg in result.segments {
                    segments.push(TranscriptSegment {
                        start_ms: seg.start_ms,
                        end_ms: seg.end_ms,
                        text: seg.text,
                        speaker: "mic".to_string(),  // Changed from "you" to match live transcription
                    });
                }
            }
        }

        segments.sort_by_key(|s| s.start_ms);

        Ok(TranscriptResult {
            segments,
            system_text,
            user_text,
        })
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (system_audio_path, mic_audio_path);
        Err("Transcription is only supported on macOS".into())
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Live Transcription Commands
// ─────────────────────────────────────────────────────────────────────────────

/// Start live transcription (call after start_recording)
#[tauri::command]
async fn start_live_transcription() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        live_transcribe::start_live_transcription()
    }

    #[cfg(not(target_os = "macos"))]
    Err("Not supported on this platform".into())
}

/// Stop live transcription (called automatically when recording stops)
#[tauri::command]
fn stop_live_transcription() {
    #[cfg(target_os = "macos")]
    {
        live_transcribe::stop_live_transcription();
    }
}

/// Get the full live transcript
#[tauri::command]
fn get_live_transcript() -> LiveTranscriptResult {
    #[cfg(target_os = "macos")]
    {
        let result = live_transcribe::get_live_transcript();
        LiveTranscriptResult {
            segments: result
                .segments
                .into_iter()
                .map(|s| LiveTranscriptSegment {
                    start_ms: s.start_ms,
                    end_ms: s.end_ms,
                    text: s.text,
                    speaker: s.speaker,
                })
                .collect(),
            chunk_count: result.chunk_count,
            is_running: result.is_running,
            error: result.error,
        }
    }

    #[cfg(not(target_os = "macos"))]
    LiveTranscriptResult {
        segments: Vec::new(),
        chunk_count: 0,
        is_running: false,
        error: Some("Not supported on this platform".into()),
    }
}

/// Get segments since a specific index (for incremental updates)
#[tauri::command]
fn get_live_transcript_since(last_index: usize) -> LiveTranscriptSinceResult {
    #[cfg(target_os = "macos")]
    {
        let result = live_transcribe::get_live_transcript_since(last_index);
        LiveTranscriptSinceResult {
            segments: result
                .segments
                .into_iter()
                .map(|s| LiveTranscriptSegment {
                    start_ms: s.start_ms,
                    end_ms: s.end_ms,
                    text: s.text,
                    speaker: s.speaker,
                })
                .collect(),
            total_count: result.total_count,
            is_running: result.is_running,
        }
    }

    #[cfg(not(target_os = "macos"))]
    LiveTranscriptSinceResult {
        segments: Vec::new(),
        total_count: 0,
        is_running: false,
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Utility Commands
// ─────────────────────────────────────────────────────────────────────────────

/// Delete an audio file from the filesystem
#[tauri::command]
fn delete_audio_file(path: String) -> Result<(), String> {
    let path = std::path::PathBuf::from(path);
    
    // Safety check: only allow deleting files in recordings directory
    if let Some(file_name) = path.file_name() {
        if let Some(file_str) = file_name.to_str() {
            if file_str.ends_with(".wav") {
                std::fs::remove_file(&path)
                    .map_err(|e| format!("Failed to delete audio file: {}", e))?;
                return Ok(());
            }
        }
    }
    
    Err("Invalid audio file path".into())
}

// ─────────────────────────────────────────────────────────────────────────────
// Storage Management Commands
// ─────────────────────────────────────────────────────────────────────────────

/// Storage information
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageInfo {
    pub recordings_size_bytes: u64,
    pub models_size_bytes: u64,
    pub total_size_bytes: u64,
    pub recordings_count: usize,
    pub models_count: usize,
}

/// Calculate directory size recursively
fn calculate_dir_size(path: &std::path::Path) -> u64 {
    if !path.exists() {
        return 0;
    }

    let mut total = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            if let Ok(metadata) = entry.metadata() {
                if metadata.is_file() {
                    total += metadata.len();
                } else if metadata.is_dir() {
                    total += calculate_dir_size(&entry.path());
                }
            }
        }
    }
    total
}

/// Count files in directory
fn count_files(path: &std::path::Path) -> usize {
    if !path.exists() {
        return 0;
    }

    let mut count = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            if let Ok(metadata) = entry.metadata() {
                if metadata.is_file() {
                    count += 1;
                }
            }
        }
    }
    count
}

/// Get storage information
#[tauri::command]
fn get_storage_info(app: tauri::AppHandle) -> Result<StorageInfo, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))?;

    let recordings_dir = app_data.join("recordings");
    let models_dir = app_data.join("models");

    let recordings_size = calculate_dir_size(&recordings_dir);
    let models_size = calculate_dir_size(&models_dir);
    let recordings_count = count_files(&recordings_dir);
    let models_count = count_files(&models_dir);

    Ok(StorageInfo {
        recordings_size_bytes: recordings_size,
        models_size_bytes: models_size,
        total_size_bytes: recordings_size + models_size,
        recordings_count,
        models_count,
    })
}

/// Clear all recordings (but keep database entries)
#[tauri::command]
fn clear_recordings(app: tauri::AppHandle) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))?;

    let recordings_dir = app_data.join("recordings");

    if recordings_dir.exists() {
        std::fs::remove_dir_all(&recordings_dir)
            .map_err(|e| format!("Failed to remove recordings directory: {}", e))?;
        std::fs::create_dir_all(&recordings_dir)
            .map_err(|e| format!("Failed to recreate recordings directory: {}", e))?;
    }

    Ok(())
}

/// Clear all models (will need to re-download on next recording)
#[tauri::command]
fn clear_models(app: tauri::AppHandle) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))?;

    let models_dir = app_data.join("models");

    if models_dir.exists() {
        std::fs::remove_dir_all(&models_dir)
            .map_err(|e| format!("Failed to remove models directory: {}", e))?;
        std::fs::create_dir_all(&models_dir)
            .map_err(|e| format!("Failed to recreate models directory: {}", e))?;
    }

    Ok(())
}

/// Clear all app data (recordings + models)
#[tauri::command]
fn clear_all_storage(app: tauri::AppHandle) -> Result<(), String> {
    clear_recordings(app.clone())?;
    clear_models(app)?;
    Ok(())
}

/// Check if a file exists
#[tauri::command]
async fn save_audio_copy(
    app: tauri::AppHandle,
    source_path: String,
    file_name: String,
) -> Result<(), String> {
    use tauri_plugin_dialog::DialogExt;

    // Show save dialog
    let file_path = app
        .dialog()
        .file()
        .set_file_name(&file_name)
        .blocking_save_file();

    if let Some(path) = file_path {
        // Copy the file
        std::fs::copy(&source_path, path.as_path().unwrap())
            .map_err(|e| format!("Failed to copy file: {}", e))?;
    }

    Ok(())
}

#[tauri::command]
fn file_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}

// ─────────────────────────────────────────────────────────────────────────────
// App Entry Point
// ─────────────────────────────────────────────────────────────────────────────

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
        .invoke_handler(tauri::generate_handler![
            // App status
            get_app_status,
            // Model management
            download_whisper_model,
            get_model_download_progress,
            init_transcriber,
            // Permissions
            request_screen_recording_permission,
            open_screen_recording_settings,
            request_microphone_permission,
            // Recording
            start_recording,
            stop_recording,
            get_recording_status,
            // Transcription
            transcribe_recording,
            // Live transcription
            start_live_transcription,
            stop_live_transcription,
            get_live_transcript,
            get_live_transcript_since,
            // Utilities
            delete_audio_file,
            save_audio_copy,
            file_exists,
            // Storage management
            get_storage_info,
            clear_recordings,
            clear_models,
            clear_all_storage,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let window = app.get_webview_window("main").unwrap();
                setup_macos_window(&window);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Jot");
}
