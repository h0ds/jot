//! Live transcription module
//!
//! Runs background transcription during recording, processing audio chunks
//! every ~30 seconds and accumulating transcript segments in real-time.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use crate::audio;
use crate::transcribe;

/// A single transcript segment with timing
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct LiveSegment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
    pub speaker: String, // "system" or "mic"
}

/// Current live transcript state
pub struct LiveTranscriptState {
    segments: Mutex<Vec<LiveSegment>>,
    is_running: AtomicBool,
    system_offset: AtomicUsize, // Sample offset for system audio
    mic_offset: AtomicUsize,    // Sample offset for mic audio
    chunk_count: AtomicUsize,   // Number of chunks processed
    last_error: Mutex<Option<String>>,
}

impl LiveTranscriptState {
    pub fn new() -> Self {
        Self {
            segments: Mutex::new(Vec::new()),
            is_running: AtomicBool::new(false),
            system_offset: AtomicUsize::new(0),
            mic_offset: AtomicUsize::new(0),
            chunk_count: AtomicUsize::new(0),
            last_error: Mutex::new(None),
        }
    }

    pub fn reset(&self) {
        *self.segments.lock().unwrap() = Vec::new();
        self.system_offset.store(0, Ordering::Relaxed);
        self.mic_offset.store(0, Ordering::Relaxed);
        self.chunk_count.store(0, Ordering::Relaxed);
        *self.last_error.lock().unwrap() = None;
    }

    pub fn add_segments(&self, new_segments: Vec<LiveSegment>) {
        let mut segments = self.segments.lock().unwrap();
        segments.extend(new_segments);
    }

    pub fn get_segments(&self) -> Vec<LiveSegment> {
        self.segments.lock().unwrap().clone()
    }

    pub fn get_segments_since(&self, index: usize) -> Vec<LiveSegment> {
        let segments = self.segments.lock().unwrap();
        if index >= segments.len() {
            Vec::new()
        } else {
            segments[index..].to_vec()
        }
    }

    pub fn segment_count(&self) -> usize {
        self.segments.lock().unwrap().len()
    }
}

lazy_static::lazy_static! {
    pub static ref LIVE_STATE: Arc<LiveTranscriptState> = Arc::new(LiveTranscriptState::new());
    static ref WORKER_HANDLE: Mutex<Option<JoinHandle<()>>> = Mutex::new(None);
}

/// Configuration for live transcription
pub struct LiveTranscribeConfig {
    /// Minimum seconds of audio before transcribing a chunk
    pub min_chunk_seconds: f64,
    /// Poll interval in milliseconds
    pub poll_interval_ms: u64,
}

impl Default for LiveTranscribeConfig {
    fn default() -> Self {
        Self {
            min_chunk_seconds: 5.0, // Transcribe every 5 seconds of audio (faster live updates)
            poll_interval_ms: 1000, // Check every 1 second
        }
    }
}

/// Start the live transcription background worker
pub fn start_live_transcription() -> Result<(), String> {
    if !transcribe::is_transcriber_ready() {
        return Err("Transcriber not initialized".into());
    }

    if LIVE_STATE.is_running.load(Ordering::Relaxed) {
        return Err("Live transcription already running".into());
    }

    // Reset state
    LIVE_STATE.reset();
    LIVE_STATE.is_running.store(true, Ordering::Relaxed);

    let config = LiveTranscribeConfig::default();

    // Spawn background worker
    let handle = thread::spawn(move || {
        run_transcription_worker(config);
    });

    *WORKER_HANDLE.lock().unwrap() = Some(handle);

    Ok(())
}

/// Stop the live transcription worker
pub fn stop_live_transcription() {
    LIVE_STATE.is_running.store(false, Ordering::Relaxed);

    // Wait for worker to finish (with timeout)
    if let Some(handle) = WORKER_HANDLE.lock().unwrap().take() {
        // Don't block forever - worker should exit on its own
        let _ = handle.join();
    }
}

/// Check if live transcription is running
#[allow(dead_code)]
pub fn is_live_transcription_running() -> bool {
    LIVE_STATE.is_running.load(Ordering::Relaxed)
}

/// Get the current live transcript
pub fn get_live_transcript() -> LiveTranscriptResult {
    LiveTranscriptResult {
        segments: LIVE_STATE.get_segments(),
        chunk_count: LIVE_STATE.chunk_count.load(Ordering::Relaxed),
        is_running: LIVE_STATE.is_running.load(Ordering::Relaxed),
        error: LIVE_STATE.last_error.lock().unwrap().clone(),
    }
}

/// Get segments since a specific index (for incremental updates)
pub fn get_live_transcript_since(last_index: usize) -> LiveTranscriptSinceResult {
    let segments = LIVE_STATE.get_segments_since(last_index);
    let total_count = LIVE_STATE.segment_count();
    LiveTranscriptSinceResult {
        segments,
        total_count,
        is_running: LIVE_STATE.is_running.load(Ordering::Relaxed),
    }
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct LiveTranscriptResult {
    pub segments: Vec<LiveSegment>,
    pub chunk_count: usize,
    pub is_running: bool,
    pub error: Option<String>,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct LiveTranscriptSinceResult {
    pub segments: Vec<LiveSegment>,
    pub total_count: usize,
    pub is_running: bool,
}

/// Background worker that processes audio chunks
fn run_transcription_worker(config: LiveTranscribeConfig) {
    let sample_rate = 16000_usize; // 16kHz
    let min_samples = (config.min_chunk_seconds * sample_rate as f64) as usize;

    while LIVE_STATE.is_running.load(Ordering::Relaxed) {
        // Check if still recording
        if !audio::RECORDING.is_recording() {
            // Recording stopped, process any remaining audio and exit
            process_final_chunks(min_samples / 4); // Lower threshold for final chunk
            break;
        }

        // Try to process system audio chunk
        let system_offset = LIVE_STATE.system_offset.load(Ordering::Relaxed);
        if let Some((samples, new_offset)) = audio::get_system_audio_chunk(system_offset) {
            if samples.len() >= min_samples {
                // Calculate time offset for this chunk
                let time_offset_ms = (system_offset as f64 / sample_rate as f64 * 1000.0) as i64;

                // Transcribe this chunk
                match transcribe_samples(&samples, sample_rate as u32) {
                    Ok(segments) => {
                        // Adjust timestamps and add to live state
                        let adjusted: Vec<LiveSegment> = segments
                            .into_iter()
                            .map(|s| LiveSegment {
                                start_ms: s.start_ms + time_offset_ms,
                                end_ms: s.end_ms + time_offset_ms,
                                text: s.text,
                                speaker: "system".to_string(),
                            })
                            .collect();

                        if !adjusted.is_empty() {
                            LIVE_STATE.add_segments(adjusted);
                            LIVE_STATE.chunk_count.fetch_add(1, Ordering::Relaxed);
                        }

                        LIVE_STATE
                            .system_offset
                            .store(new_offset, Ordering::Relaxed);
                    }
                    Err(e) => {
                        *LIVE_STATE.last_error.lock().unwrap() = Some(e);
                    }
                }
            }
        }

        // Try to process mic audio chunk (if recording mic)
        let mic_offset = LIVE_STATE.mic_offset.load(Ordering::Relaxed);
        if let Some((samples, new_offset)) = audio::get_mic_audio_chunk(mic_offset) {
            if samples.len() >= min_samples {
                let time_offset_ms = (mic_offset as f64 / sample_rate as f64 * 1000.0) as i64;

                match transcribe_samples(&samples, sample_rate as u32) {
                    Ok(segments) => {
                        let adjusted: Vec<LiveSegment> = segments
                            .into_iter()
                            .map(|s| LiveSegment {
                                start_ms: s.start_ms + time_offset_ms,
                                end_ms: s.end_ms + time_offset_ms,
                                text: s.text,
                                speaker: "mic".to_string(),
                            })
                            .collect();

                        if !adjusted.is_empty() {
                            LIVE_STATE.add_segments(adjusted);
                        }

                        LIVE_STATE.mic_offset.store(new_offset, Ordering::Relaxed);
                    }
                    Err(e) => {
                        *LIVE_STATE.last_error.lock().unwrap() = Some(e);
                    }
                }
            }
        }

        // Sleep before next poll
        thread::sleep(Duration::from_millis(config.poll_interval_ms));
    }
}

/// Process any remaining audio when recording stops
fn process_final_chunks(min_samples: usize) {
    let sample_rate = 16000_usize;

    // Process remaining system audio
    let system_offset = LIVE_STATE.system_offset.load(Ordering::Relaxed);
    if let Some((samples, new_offset)) = audio::get_system_audio_chunk(system_offset) {
        if samples.len() >= min_samples {
            let time_offset_ms = (system_offset as f64 / sample_rate as f64 * 1000.0) as i64;

            if let Ok(segments) = transcribe_samples(&samples, sample_rate as u32) {
                let adjusted: Vec<LiveSegment> = segments
                    .into_iter()
                    .map(|s| LiveSegment {
                        start_ms: s.start_ms + time_offset_ms,
                        end_ms: s.end_ms + time_offset_ms,
                        text: s.text,
                        speaker: "system".to_string(),
                    })
                    .collect();

                if !adjusted.is_empty() {
                    LIVE_STATE.add_segments(adjusted);
                    LIVE_STATE.chunk_count.fetch_add(1, Ordering::Relaxed);
                }

                LIVE_STATE
                    .system_offset
                    .store(new_offset, Ordering::Relaxed);
            }
        }
    }

    // Process remaining mic audio
    let mic_offset = LIVE_STATE.mic_offset.load(Ordering::Relaxed);
    if let Some((samples, new_offset)) = audio::get_mic_audio_chunk(mic_offset) {
        if samples.len() >= min_samples {
            let time_offset_ms = (mic_offset as f64 / sample_rate as f64 * 1000.0) as i64;

            if let Ok(segments) = transcribe_samples(&samples, sample_rate as u32) {
                let adjusted: Vec<LiveSegment> = segments
                    .into_iter()
                    .map(|s| LiveSegment {
                        start_ms: s.start_ms + time_offset_ms,
                        end_ms: s.end_ms + time_offset_ms,
                        text: s.text,
                        speaker: "mic".to_string(),
                    })
                    .collect();

                if !adjusted.is_empty() {
                    LIVE_STATE.add_segments(adjusted);
                }

                LIVE_STATE.mic_offset.store(new_offset, Ordering::Relaxed);
            }
        }
    }
}

/// Check if audio samples are mostly silent (below threshold)
fn is_audio_silent(samples: &[f32], threshold: f32) -> bool {
    if samples.is_empty() {
        return true;
    }

    // Calculate RMS (root mean square) energy
    let sum_squares: f32 = samples.iter().map(|s| s * s).sum();
    let rms = (sum_squares / samples.len() as f32).sqrt();

    // Also check peak amplitude
    let peak = samples.iter().map(|s| s.abs()).fold(0.0f32, f32::max);

    // Consider silent if both RMS and peak are below threshold
    rms < threshold && peak < (threshold * 3.0)
}

/// Transcribe raw samples using the global transcriber
fn transcribe_samples(
    samples: &[f32],
    _sample_rate: u32,
) -> Result<Vec<transcribe::TranscriptionSegment>, String> {
    // Skip transcription if audio is mostly silent (saves CPU and avoids "no speech" noise)
    // Threshold: 0.01 = -40dB (very quiet background noise)
    if is_audio_silent(samples, 0.01) {
        return Ok(Vec::new()); // Return empty segments for silent audio
    }

    // We need to save to a temp file because whisper-rs expects a file path
    // TODO: In the future, we could modify whisper-rs to accept raw samples
    let temp_dir = std::env::temp_dir();
    let temp_path = temp_dir.join(format!("jot_chunk_{}.wav", uuid::Uuid::new_v4()));

    // Write temp WAV file
    save_temp_wav(&temp_path, samples)?;

    // Transcribe
    let result = transcribe::transcribe_audio(&temp_path);

    // Clean up temp file
    let _ = std::fs::remove_file(&temp_path);

    result.map(|r| r.segments)
}

/// Save samples to a temporary WAV file
fn save_temp_wav(path: &std::path::Path, samples: &[f32]) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 16000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };

    let mut writer = hound::WavWriter::create(path, spec)
        .map_err(|e| format!("Failed to create temp WAV: {}", e))?;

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
