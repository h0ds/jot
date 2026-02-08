//! Transcription module using whisper.cpp
//!
//! Transcribes audio files to text using the Whisper speech recognition model.
//! Includes automatic model download with progress reporting.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// Transcription result with timing information
#[derive(Clone, Debug)]
pub struct TranscriptionSegment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

#[derive(Clone, Debug)]
pub struct TranscriptionResult {
    pub segments: Vec<TranscriptionSegment>,
    pub full_text: String,
}

/// Whisper model sizes
#[derive(Clone, Copy, Debug)]
#[allow(dead_code)]
pub enum WhisperModel {
    Tiny,
    Base,
    Small,
    Medium,
    Large,
}

impl WhisperModel {
    /// Parse model from string ("tiny", "base", "small", etc.)
    pub fn from_string(s: &str) -> Result<Self, String> {
        match s.to_lowercase().as_str() {
            "tiny" => Ok(WhisperModel::Tiny),
            "base" => Ok(WhisperModel::Base),
            "small" => Ok(WhisperModel::Small),
            "medium" => Ok(WhisperModel::Medium),
            "large" => Ok(WhisperModel::Large),
            _ => Err(format!(
                "Invalid model: '{}'. Valid options: tiny, base, small, medium, large",
                s
            )),
        }
    }

    pub fn filename(&self) -> &'static str {
        match self {
            WhisperModel::Tiny => "ggml-tiny.bin",
            WhisperModel::Base => "ggml-base.bin",
            WhisperModel::Small => "ggml-small.bin",
            WhisperModel::Medium => "ggml-medium.bin",
            WhisperModel::Large => "ggml-large.bin",
        }
    }

    pub fn download_url(&self) -> String {
        format!(
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{}",
            self.filename()
        )
    }

    /// Expected file size in bytes (approximate)
    pub fn expected_size(&self) -> u64 {
        match self {
            WhisperModel::Tiny => 75_000_000,      // ~75MB
            WhisperModel::Base => 142_000_000,     // ~142MB
            WhisperModel::Small => 466_000_000,    // ~466MB
            WhisperModel::Medium => 1_500_000_000, // ~1.5GB
            WhisperModel::Large => 2_900_000_000,  // ~2.9GB
        }
    }
}

/// Download progress state
pub struct DownloadProgress {
    pub total_bytes: AtomicU64,
    pub downloaded_bytes: AtomicU64,
    pub is_downloading: AtomicBool,
    pub is_complete: AtomicBool,
    pub error: std::sync::Mutex<Option<String>>,
}

impl DownloadProgress {
    pub fn new() -> Self {
        Self {
            total_bytes: AtomicU64::new(0),
            downloaded_bytes: AtomicU64::new(0),
            is_downloading: AtomicBool::new(false),
            is_complete: AtomicBool::new(false),
            error: std::sync::Mutex::new(None),
        }
    }

    pub fn percent(&self) -> f64 {
        let total = self.total_bytes.load(Ordering::Relaxed);
        let downloaded = self.downloaded_bytes.load(Ordering::Relaxed);
        if total == 0 {
            0.0
        } else {
            (downloaded as f64 / total as f64) * 100.0
        }
    }
}

/// Global download progress
static DOWNLOAD_PROGRESS: std::sync::OnceLock<Arc<DownloadProgress>> = std::sync::OnceLock::new();

pub fn get_download_progress() -> Arc<DownloadProgress> {
    DOWNLOAD_PROGRESS
        .get_or_init(|| Arc::new(DownloadProgress::new()))
        .clone()
}

/// Model status
#[derive(Clone, Debug, serde::Serialize)]
pub struct ModelStatus {
    pub exists: bool,
    pub is_downloading: bool,
    pub download_percent: f64,
    pub error: Option<String>,
}

/// Check model status
pub fn check_model_status(models_dir: &Path, model: WhisperModel) -> ModelStatus {
    let model_path = models_dir.join(model.filename());
    let progress = get_download_progress();
    let error = progress.error.lock().unwrap().clone();

    ModelStatus {
        exists: model_path.exists(),
        is_downloading: progress.is_downloading.load(Ordering::Relaxed),
        download_percent: progress.percent(),
        error,
    }
}

/// Download model with progress tracking (blocking)
pub fn download_model(models_dir: &Path, model: WhisperModel) -> Result<PathBuf, String> {
    let model_path = models_dir.join(model.filename());

    // Already exists
    if model_path.exists() {
        return Ok(model_path);
    }

    let progress = get_download_progress();

    // Already downloading
    if progress.is_downloading.load(Ordering::Relaxed) {
        return Err("Download already in progress".into());
    }

    // Create models directory
    std::fs::create_dir_all(models_dir)
        .map_err(|e| format!("Failed to create models directory: {}", e))?;

    // Start download
    progress.is_downloading.store(true, Ordering::Relaxed);
    progress.is_complete.store(false, Ordering::Relaxed);
    progress.downloaded_bytes.store(0, Ordering::Relaxed);
    progress
        .total_bytes
        .store(model.expected_size(), Ordering::Relaxed);
    *progress.error.lock().unwrap() = None;

    let url = model.download_url();
    let temp_path = model_path.with_extension("bin.download");

    let result = (|| {
        // Create HTTP client
        let client = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(3600)) // 1 hour timeout for large models
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {}", e))?;

        // Start request
        let response = client
            .get(&url)
            .send()
            .map_err(|e| format!("Failed to start download: {}", e))?;

        if !response.status().is_success() {
            return Err(format!(
                "Download failed with status: {}",
                response.status()
            ));
        }

        // Get content length
        if let Some(len) = response.content_length() {
            progress.total_bytes.store(len, Ordering::Relaxed);
        }

        // Create output file
        let mut file = std::fs::File::create(&temp_path)
            .map_err(|e| format!("Failed to create temp file: {}", e))?;

        // Download with progress
        let mut downloaded: u64 = 0;
        let mut reader = response;
        let mut buffer = [0u8; 8192];

        loop {
            use std::io::Read;
            let bytes_read = reader
                .read(&mut buffer)
                .map_err(|e| format!("Download read error: {}", e))?;

            if bytes_read == 0 {
                break;
            }

            file.write_all(&buffer[..bytes_read])
                .map_err(|e| format!("Failed to write to file: {}", e))?;

            downloaded += bytes_read as u64;
            progress
                .downloaded_bytes
                .store(downloaded, Ordering::Relaxed);
        }

        file.flush()
            .map_err(|e| format!("Failed to flush file: {}", e))?;

        // Rename temp file to final path
        std::fs::rename(&temp_path, &model_path)
            .map_err(|e| format!("Failed to rename temp file: {}", e))?;

        Ok(model_path.clone())
    })();

    // Update progress state
    progress.is_downloading.store(false, Ordering::Relaxed);

    match &result {
        Ok(_) => {
            progress.is_complete.store(true, Ordering::Relaxed);
        }
        Err(e) => {
            *progress.error.lock().unwrap() = Some(e.clone());
            // Clean up temp file
            let _ = std::fs::remove_file(&temp_path);
        }
    }

    result
}

/// Ensure model exists, downloading if necessary (returns immediately if download needed)
#[allow(dead_code)]
pub fn ensure_model(models_dir: &Path, model: WhisperModel) -> Result<PathBuf, String> {
    let model_path = models_dir.join(model.filename());

    if model_path.exists() {
        Ok(model_path)
    } else {
        Err(format!(
            "Model not found. Use download_model to download it first."
        ))
    }
}

/// Transcriber instance with loaded model
pub struct Transcriber {
    ctx: WhisperContext,
}

impl Transcriber {
    /// Create a new transcriber with the specified model
    pub fn new(model_path: &Path) -> Result<Self, String> {
        let params = WhisperContextParameters::default();
        let ctx = WhisperContext::new_with_params(
            model_path.to_str().ok_or("Invalid model path")?,
            params,
        )
        .map_err(|e| format!("Failed to load Whisper model: {:?}", e))?;

        Ok(Self { ctx })
    }

    /// Transcribe an audio file
    pub fn transcribe(&self, audio_path: &Path) -> Result<TranscriptionResult, String> {
        // Read the WAV file
        let samples = read_wav_file(audio_path)?;

        // Create transcription parameters
        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_language(Some("en"));
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);

        // Create a state for this transcription
        let mut state = self
            .ctx
            .create_state()
            .map_err(|e| format!("Failed to create Whisper state: {:?}", e))?;

        // Run transcription
        state
            .full(params, &samples)
            .map_err(|e| format!("Transcription failed: {:?}", e))?;

        // Extract segments
        let num_segments = state
            .full_n_segments()
            .map_err(|e| format!("Failed to get segment count: {:?}", e))?;

        let mut segments = Vec::new();
        let mut full_text = String::new();

        for i in 0..num_segments {
            let start_ms = state
                .full_get_segment_t0(i)
                .map_err(|e| format!("Failed to get segment start: {:?}", e))?
                as i64
                * 10;
            let end_ms = state
                .full_get_segment_t1(i)
                .map_err(|e| format!("Failed to get segment end: {:?}", e))?
                as i64
                * 10;
            let text = state
                .full_get_segment_text(i)
                .map_err(|e| format!("Failed to get segment text: {:?}", e))?;

            if !text.trim().is_empty() {
                segments.push(TranscriptionSegment {
                    start_ms,
                    end_ms,
                    text: text.trim().to_string(),
                });
                full_text.push_str(text.trim());
                full_text.push(' ');
            }
        }

        Ok(TranscriptionResult {
            segments,
            full_text: full_text.trim().to_string(),
        })
    }
}

/// Read a WAV file and return samples as f32 at 16kHz mono
fn read_wav_file(path: &Path) -> Result<Vec<f32>, String> {
    let mut reader =
        hound::WavReader::open(path).map_err(|e| format!("Failed to open WAV file: {}", e))?;

    let spec = reader.spec();

    // Read samples based on format
    let samples: Vec<f32> = match spec.sample_format {
        hound::SampleFormat::Int => {
            let max_val = (1 << (spec.bits_per_sample - 1)) as f32;
            reader
                .samples::<i32>()
                .filter_map(|s| s.ok())
                .map(|s| s as f32 / max_val)
                .collect()
        }
        hound::SampleFormat::Float => reader.samples::<f32>().filter_map(|s| s.ok()).collect(),
    };

    // Convert to mono if stereo
    let mono_samples = if spec.channels == 2 {
        samples
            .chunks(2)
            .map(|chunk| {
                if chunk.len() == 2 {
                    (chunk[0] + chunk[1]) / 2.0
                } else {
                    chunk[0]
                }
            })
            .collect()
    } else {
        samples
    };

    // Resample to 16kHz if needed (Whisper requires 16kHz)
    let final_samples = if spec.sample_rate != 16000 {
        resample(&mono_samples, spec.sample_rate, 16000)
    } else {
        mono_samples
    };

    Ok(final_samples)
}

/// Simple linear resampling
fn resample(samples: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    let ratio = from_rate as f64 / to_rate as f64;
    let new_len = (samples.len() as f64 / ratio) as usize;
    let mut resampled = Vec::with_capacity(new_len);

    for i in 0..new_len {
        let src_idx = i as f64 * ratio;
        let idx_floor = src_idx.floor() as usize;
        let idx_ceil = (idx_floor + 1).min(samples.len() - 1);
        let frac = src_idx - idx_floor as f64;

        let sample = samples[idx_floor] * (1.0 - frac as f32) + samples[idx_ceil] * frac as f32;
        resampled.push(sample);
    }

    resampled
}

/// Global transcriber instance (lazy loaded)
static TRANSCRIBER: std::sync::OnceLock<std::sync::Mutex<Option<Transcriber>>> =
    std::sync::OnceLock::new();

/// Initialize the transcriber with a model
pub fn init_transcriber(model_path: &Path) -> Result<(), String> {
    let transcriber = Transcriber::new(model_path)?;
    let cell = TRANSCRIBER.get_or_init(|| std::sync::Mutex::new(None));
    *cell.lock().unwrap() = Some(transcriber);
    Ok(())
}

/// Check if transcriber is initialized
pub fn is_transcriber_ready() -> bool {
    if let Some(cell) = TRANSCRIBER.get() {
        cell.lock().unwrap().is_some()
    } else {
        false
    }
}

/// Transcribe audio using the global transcriber
pub fn transcribe_audio(audio_path: &Path) -> Result<TranscriptionResult, String> {
    let cell = TRANSCRIBER.get_or_init(|| std::sync::Mutex::new(None));
    let guard = cell.lock().unwrap();
    let transcriber = guard
        .as_ref()
        .ok_or("Transcriber not initialized. Call init_transcriber first.")?;
    transcriber.transcribe(audio_path)
}
