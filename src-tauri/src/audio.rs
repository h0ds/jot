//! Audio capture module for Jot
//!
//! Captures system audio (meeting participants) + microphone (your voice)
//! using ScreenCaptureKit, then saves to separate WAV files for transcription.

use screencapturekit::prelude::*;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use crate::permissions;

/// Audio sample data collected during recording
struct AudioCollector {
    samples: Mutex<Vec<f32>>,
    sample_rate: u32,
    channels: u16,
}

impl AudioCollector {
    fn new(sample_rate: u32, channels: u16) -> Self {
        Self {
            samples: Mutex::new(Vec::new()),
            sample_rate,
            channels,
        }
    }

    fn add_samples(&self, new_samples: Vec<f32>) {
        let mut samples = self.samples.lock().unwrap();
        samples.extend(new_samples);
    }

    fn take_samples(&self) -> Vec<f32> {
        let mut samples = self.samples.lock().unwrap();
        std::mem::take(&mut *samples)
    }

    /// Get samples from a specific offset (for chunked transcription)
    /// Returns (samples, new_offset) where new_offset is the end position
    pub fn get_samples_from(&self, offset: usize) -> (Vec<f32>, usize) {
        let samples = self.samples.lock().unwrap();
        let new_offset = samples.len();
        if offset >= new_offset {
            (Vec::new(), new_offset)
        } else {
            (samples[offset..].to_vec(), new_offset)
        }
    }

    /// Get the current sample count
    #[allow(dead_code)]
    pub fn sample_count(&self) -> usize {
        self.samples.lock().unwrap().len()
    }
}

/// Handler for ScreenCaptureKit audio callbacks
/// Separates system audio from microphone audio into different collectors
struct DualAudioHandler {
    system_collector: Arc<AudioCollector>,
    mic_collector: Arc<AudioCollector>,
    capture_system: bool,
    capture_mic: bool,
    buffer_count: AtomicUsize,
}

impl SCStreamOutputTrait for DualAudioHandler {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, output_type: SCStreamOutputType) {
        match output_type {
            SCStreamOutputType::Audio => {
                if self.capture_system {
                    self.buffer_count.fetch_add(1, Ordering::Relaxed);
                    if let Some(audio_data) = extract_audio_samples(&sample) {
                        self.system_collector.add_samples(audio_data);
                    }
                }
            }
            SCStreamOutputType::Microphone => {
                if self.capture_mic {
                    if let Some(audio_data) = extract_audio_samples(&sample) {
                        println!("🎤 Mic buffer received: {} samples", audio_data.len());
                        self.mic_collector.add_samples(audio_data);
                    }
                }
            }
            _ => {}
        }
    }
}

/// Extract audio samples from a CMSampleBuffer as f32
/// ScreenCaptureKit outputs 32-bit float audio at 48kHz stereo
fn extract_audio_samples(sample: &CMSampleBuffer) -> Option<Vec<f32>> {
    let audio_buffer_list = sample.audio_buffer_list()?;
    let mut samples = Vec::new();

    for buffer in audio_buffer_list.iter() {
        let data = buffer.data();
        if data.len() >= 4 {
            let num_samples = data.len() / 4;
            for i in 0..num_samples {
                let offset = i * 4;
                if offset + 4 <= data.len() {
                    let bytes: [u8; 4] = [
                        data[offset],
                        data[offset + 1],
                        data[offset + 2],
                        data[offset + 3],
                    ];
                    let sample = f32::from_le_bytes(bytes);
                    samples.push(sample);
                }
            }
        }
    }

    if samples.is_empty() {
        None
    } else {
        Some(samples)
    }
}

/// Recording configuration
#[derive(Clone, Debug)]
pub struct RecordingConfig {
    pub capture_system_audio: bool,
    pub capture_microphone: bool,
}

impl Default for RecordingConfig {
    fn default() -> Self {
        Self {
            capture_system_audio: true,
            capture_microphone: false,
        }
    }
}

/// Paths to recorded audio files
#[derive(Clone, Debug)]
pub struct RecordingResult {
    pub system_audio_path: Option<PathBuf>,
    pub mic_audio_path: Option<PathBuf>,
}

/// Global recording state
pub struct RecordingState {
    is_recording: AtomicBool,
    config: Mutex<RecordingConfig>,
    stream: Mutex<Option<SCStream>>,
    system_collector: Mutex<Option<Arc<AudioCollector>>>,
    mic_collector: Mutex<Option<Arc<AudioCollector>>>,
    output_dir: Mutex<Option<PathBuf>>,
    recording_id: Mutex<Option<String>>,
}

impl RecordingState {
    pub fn new() -> Self {
        Self {
            is_recording: AtomicBool::new(false),
            config: Mutex::new(RecordingConfig::default()),
            stream: Mutex::new(None),
            system_collector: Mutex::new(None),
            mic_collector: Mutex::new(None),
            output_dir: Mutex::new(None),
            recording_id: Mutex::new(None),
        }
    }

    pub fn is_recording(&self) -> bool {
        self.is_recording.load(Ordering::Relaxed)
    }

    pub fn get_config(&self) -> RecordingConfig {
        self.config.lock().unwrap().clone()
    }

    #[allow(dead_code)]
    pub fn set_config(&self, config: RecordingConfig) {
        *self.config.lock().unwrap() = config;
    }
}

lazy_static::lazy_static! {
    pub static ref RECORDING: RecordingState = RecordingState::new();
}

/// Start recording with the specified configuration
pub fn start_recording(output_dir: PathBuf, config: RecordingConfig) -> Result<String, String> {
    if RECORDING.is_recording() {
        return Err("Already recording".into());
    }

    if !config.capture_system_audio && !config.capture_microphone {
        return Err("At least one audio source must be enabled".into());
    }

    // Clean up any lingering resources from previous recordings
    {
        let mut stream_lock = RECORDING.stream.lock().unwrap();
        if let Some(old_stream) = stream_lock.take() {
            let _ = old_stream.stop_capture();
            drop(old_stream);
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    }

    // Generate a unique recording ID
    let recording_id = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();

    // Check screen recording permission BEFORE calling SCShareableContent::get()
    // This prevents the permission dialog from appearing every time
    let permission_status = permissions::check_screen_recording_permission();

    // If CGPreflightScreenCaptureAccess says denied, try SCShareableContent::get() as fallback
    // because sometimes the system permission state hasn't synced yet
    if permission_status != permissions::AuthorizationStatus::Authorized {
        eprintln!("⚠️ CGPreflightScreenCaptureAccess returned false, trying SCShareableContent::get() as fallback...");

        // Try to get shareable content - if this succeeds, permission is actually granted
        match screencapturekit::prelude::SCShareableContent::get() {
            Ok(_) => {
                eprintln!(
                    "✅ SCShareableContent::get() succeeded - permission is actually granted"
                );
                // Permission is granted, continue with recording
            }
            Err(e) => {
                eprintln!(
                    "❌ Both permission checks failed - permission definitely not granted (error: {:?})",
                    e
                );
                return Err(
                    "Screen Recording permission not granted. Please enable it in System Settings > Privacy & Security > Screen Recording, then restart the app.".to_string()
                );
            }
        }
    } else {
        eprintln!("✅ Screen Recording permission confirmed via CGPreflightScreenCaptureAccess");
    }

    // Get available content (requires screen recording permission)
    let content = SCShareableContent::get()
        .map_err(|e| {
            let error_str = format!("{:?}", e);
            eprintln!("❌ Failed to get shareable content: {}", error_str);
            format!("Failed to get shareable content: {}. Make sure Screen Recording permission is granted in System Settings > Privacy & Security > Screen Recording.", error_str)
        })?;

    let display = content.displays().into_iter().next().ok_or_else(|| {
        eprintln!("❌ No displays found");
        "No displays found".to_string()
    })?;

    // Create filter for the display (required even for audio-only capture)
    let filter = SCContentFilter::create()
        .with_display(&display)
        .with_excluding_windows(&[])
        .build();

    // Configure for audio capture with minimal video
    // Note: Even for audio-only capture, ScreenCaptureKit requires valid video dimensions
    let mut stream_config = SCStreamConfiguration::new()
        .with_width(16) // Minimum viable width (was 1)
        .with_height(16) // Minimum viable height (was 1)
        .with_sample_rate(16000) // 16kHz for Whisper compatibility
        .with_channel_count(1); // Mono for Whisper

    eprintln!("📋 Initial config: width=16, height=16, sample_rate=16000, channels=1");

    // Enable system audio capture if requested
    if config.capture_system_audio {
        eprintln!("🔊 Enabling system audio capture");
        stream_config = stream_config.with_captures_audio(true);
    }

    // Enable microphone capture on macOS 15+ if requested
    #[cfg(feature = "macos_15_0")]
    if config.capture_microphone {
        eprintln!("🎤 Enabling microphone capture (macOS 15+)");

        // Check and request microphone permission
        let mic_status = permissions::check_microphone_permission();
        if mic_status != permissions::AuthorizationStatus::Authorized {
            eprintln!("⚠️  Microphone permission not granted - attempting to request...");
            if !permissions::request_microphone_permission() {
                eprintln!("❌ Microphone permission denied!");
                eprintln!("   To enable microphone capture:");
                eprintln!("   1. Open System Settings > Privacy & Security > Microphone");
                eprintln!("   2. Enable Jot");
                eprintln!("   3. Restart Jot");
                eprintln!("   Continuing without microphone...");
            }
        }

        stream_config = stream_config.with_captures_microphone(true);
    }

    #[cfg(not(feature = "macos_15_0"))]
    if config.capture_microphone {
        eprintln!("⚠️ Microphone capture requested but macos_15_0 feature not enabled");
    }

    eprintln!(
        "📋 Final capture flags: system_audio={}, microphone={}",
        config.capture_system_audio, config.capture_microphone
    );

    // Create collectors for each audio source
    let system_collector = Arc::new(AudioCollector::new(16000, 1));
    let mic_collector = Arc::new(AudioCollector::new(16000, 1));

    // Create and start the stream
    eprintln!("🚀 Creating SCStream...");
    let mut stream = SCStream::new(&filter, &stream_config);

    // Register handler for system audio
    if config.capture_system_audio {
        eprintln!("🔌 Adding system audio output handler...");
        stream.add_output_handler(
            DualAudioHandler {
                system_collector: system_collector.clone(),
                mic_collector: mic_collector.clone(),
                capture_system: config.capture_system_audio,
                capture_mic: config.capture_microphone,
                buffer_count: AtomicUsize::new(0),
            },
            SCStreamOutputType::Audio,
        );
    }

    // Register handler for microphone audio (macOS 15+)
    #[cfg(feature = "macos_15_0")]
    if config.capture_microphone {
        eprintln!("🔌 Adding microphone output handler...");
        eprintln!(
            "   Mic collector initialized: {} samples",
            mic_collector.sample_count()
        );
        stream.add_output_handler(
            DualAudioHandler {
                system_collector: system_collector.clone(),
                mic_collector: mic_collector.clone(),
                capture_system: config.capture_system_audio,
                capture_mic: config.capture_microphone,
                buffer_count: AtomicUsize::new(0),
            },
            SCStreamOutputType::Microphone,
        );
        eprintln!("   ✅ Microphone handler registered successfully");
    }

    #[cfg(not(feature = "macos_15_0"))]
    if config.capture_microphone {
        eprintln!("⚠️  WARNING: Microphone requested but macos_15_0 feature not compiled in!");
    }

    eprintln!("▶️ Starting capture...");
    stream
        .start_capture()
        .map_err(|e| {
            let error_str = format!("{:?}", e);
            eprintln!("❌ ScreenCaptureKit error (detailed): {}", error_str);
            
            // Provide user-friendly error messages for common issues
            if error_str.contains("permission") || error_str.contains("denied") {
                "Screen Recording permission is required. Please enable it in System Settings > Privacy & Security > Screen Recording, then restart Jot.".to_string()
            } else if error_str.contains("Stream") || error_str.contains("stream") || error_str.contains("StartFailed") {
                "Failed to start audio capture.\n\nMake sure BOTH permissions are granted:\n1. Screen Recording (System Settings > Privacy & Security > Screen Recording)\n2. Microphone (System Settings > Privacy & Security > Microphone)\n\nAfter granting permissions, RESTART Jot for changes to take effect.".to_string()
            } else {
                format!("Failed to start capture: {}. Please check System Settings > Privacy & Security > Screen Recording.", error_str)
            }
        })?;

    eprintln!("✅ Capture started successfully!");

    // Store state
    RECORDING.is_recording.store(true, Ordering::Relaxed);
    *RECORDING.config.lock().unwrap() = config;
    *RECORDING.stream.lock().unwrap() = Some(stream);
    *RECORDING.system_collector.lock().unwrap() = Some(system_collector);
    *RECORDING.mic_collector.lock().unwrap() = Some(mic_collector);
    *RECORDING.output_dir.lock().unwrap() = Some(output_dir);
    *RECORDING.recording_id.lock().unwrap() = Some(recording_id.clone());

    Ok(recording_id)
}

/// Stop recording and save audio files
pub fn stop_recording() -> Result<RecordingResult, String> {
    if !RECORDING.is_recording() {
        return Err("Not recording".into());
    }

    // Stop the stream and ensure proper cleanup
    if let Some(stream) = RECORDING.stream.lock().unwrap().take() {
        stream
            .stop_capture()
            .map_err(|e| format!("Failed to stop capture: {:?}", e))?;

        // Explicitly drop the stream to release ScreenCaptureKit resources
        drop(stream);

        // Give macOS a moment to fully release the audio device
        std::thread::sleep(std::time::Duration::from_millis(100));
    }

    let config = RECORDING.get_config();
    let output_dir = RECORDING
        .output_dir
        .lock()
        .unwrap()
        .take()
        .ok_or("No output directory")?;

    let recording_id = RECORDING
        .recording_id
        .lock()
        .unwrap()
        .take()
        .ok_or("No recording ID")?;

    let mut result = RecordingResult {
        system_audio_path: None,
        mic_audio_path: None,
    };

    // Save system audio if captured
    if config.capture_system_audio {
        if let Some(collector) = RECORDING.system_collector.lock().unwrap().take() {
            let samples = collector.take_samples();
            if !samples.is_empty() {
                let path = output_dir.join(format!("{}_system.wav", recording_id));
                save_wav(&path, &samples, collector.sample_rate, collector.channels)?;
                result.system_audio_path = Some(path);
            }
        }
    }

    // Save microphone audio if captured
    if config.capture_microphone {
        if let Some(collector) = RECORDING.mic_collector.lock().unwrap().take() {
            let samples = collector.take_samples();
            println!("🎤 Mic collector has {} samples", samples.len());
            if !samples.is_empty() {
                let path = output_dir.join(format!("{}_mic.wav", recording_id));
                save_wav(&path, &samples, collector.sample_rate, collector.channels)?;
                println!("✅ Saved mic audio to: {:?}", path);
                result.mic_audio_path = Some(path);
            } else {
                println!("⚠️  Mic collector is empty - no mic audio captured");
            }
        }
    }

    RECORDING.is_recording.store(false, Ordering::Relaxed);

    Ok(result)
}

/// Get current recording status
pub fn get_recording_status() -> RecordingStatus {
    RecordingStatus {
        is_recording: RECORDING.is_recording(),
        config: RECORDING.get_config(),
    }
}

/// Get audio samples from offset for chunked transcription
/// Returns (samples, new_offset) for system audio
pub fn get_system_audio_chunk(offset: usize) -> Option<(Vec<f32>, usize)> {
    let collector = RECORDING.system_collector.lock().unwrap();
    collector.as_ref().map(|c| c.get_samples_from(offset))
}

/// Get audio samples from offset for chunked transcription
/// Returns (samples, new_offset) for microphone audio
pub fn get_mic_audio_chunk(offset: usize) -> Option<(Vec<f32>, usize)> {
    let collector = RECORDING.mic_collector.lock().unwrap();
    collector.as_ref().map(|c| c.get_samples_from(offset))
}

/// Get current audio duration in seconds
#[allow(dead_code)]
pub fn get_recording_duration_secs() -> f64 {
    let collector = RECORDING.system_collector.lock().unwrap();
    if let Some(c) = collector.as_ref() {
        c.sample_count() as f64 / c.sample_rate as f64
    } else {
        0.0
    }
}

#[derive(Clone, Debug)]
pub struct RecordingStatus {
    pub is_recording: bool,
    pub config: RecordingConfig,
}

/// Save audio samples to a WAV file (16kHz mono for Whisper)
fn save_wav(
    path: &PathBuf,
    samples: &[f32],
    sample_rate: u32,
    channels: u16,
) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels,
        sample_rate,
        bits_per_sample: 16, // 16-bit PCM for Whisper compatibility
        sample_format: hound::SampleFormat::Int,
    };

    let mut writer = hound::WavWriter::create(path, spec)
        .map_err(|e| format!("Failed to create WAV file: {}", e))?;

    // Convert f32 samples to i16
    for sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        let i16_sample = (clamped * 32767.0) as i16;
        writer
            .write_sample(i16_sample)
            .map_err(|e| format!("Failed to write sample: {}", e))?;
    }

    writer
        .finalize()
        .map_err(|e| format!("Failed to finalize WAV: {}", e))?;

    Ok(())
}
