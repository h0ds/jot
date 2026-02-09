import { useEffect, useState } from "react";
import { X, Loader2, Trash2 } from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { invoke } from "@tauri-apps/api/core";
import AIProviderSelector from "./AIProviderSelector";
import APIKeyInput from "./APIKeyInput";
import type { AIProvider } from "../lib/ai/types";

interface ModelDownloadProgress {
  is_downloading: boolean;
  percent: number;
  error: string | null;
}

interface StorageInfo {
  recordings_size_bytes: number;
  models_size_bytes: number;
  total_size_bytes: number;
  recordings_count: number;
  models_count: number;
}

interface SettingsProps {
  onClose: () => void;
}

export default function Settings({ onClose }: SettingsProps) {
  const {
    aiProvider,
    openaiApiKey,
    anthropicApiKey,
    deepseekApiKey,
    moonshotApiKey,
    whisperModel,
    captureSystemAudio,
    captureMicrophone,
    loadSettings,
    setAIProvider,
    setOpenaiApiKey,
    setAnthropicApiKey,
    setDeepseekApiKey,
    setMoonshotApiKey,
    setWhisperModel,
    setCaptureSystemAudio,
    setCaptureMicrophone,
  } = useSettingsStore();

  const [selectedProvider, setSelectedProvider] = useState<AIProvider>(aiProvider);
  const [apiKeys, setApiKeys] = useState({
    openai: openaiApiKey,
    anthropic: anthropicApiKey,
    deepseek: deepseekApiKey,
    moonshot: moonshotApiKey,
  });
  const [selectedModel, setSelectedModel] = useState(whisperModel);
  const [modelChanged, setModelChanged] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Storage state
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [confirmAction, setConfirmAction] = useState<"recordings" | "models" | "all" | null>(null);

  useEffect(() => {
    loadSettings();
    loadStorageInfo();
  }, [loadSettings]);

  useEffect(() => {
    setSelectedProvider(aiProvider);
  }, [aiProvider]);

  useEffect(() => {
    setApiKeys({
      openai: openaiApiKey,
      anthropic: anthropicApiKey,
      deepseek: deepseekApiKey,
      moonshot: moonshotApiKey,
    });
  }, [openaiApiKey, anthropicApiKey, deepseekApiKey, moonshotApiKey]);

  useEffect(() => {
    setSelectedModel(whisperModel);
  }, [whisperModel]);

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleSaveApiKey = (provider: AIProvider, key: string) => {
    switch (provider) {
      case "openai":
        if (key !== openaiApiKey) setOpenaiApiKey(key);
        break;
      case "anthropic":
        if (key !== anthropicApiKey) setAnthropicApiKey(key);
        break;
      case "deepseek":
        if (key !== deepseekApiKey) setDeepseekApiKey(key);
        break;
      case "moonshot":
        if (key !== moonshotApiKey) setMoonshotApiKey(key);
        break;
    }
  };

  const handleProviderChange = (provider: AIProvider) => {
    setSelectedProvider(provider);
    setAIProvider(provider);
  };

  const handleModelChange = (model: "tiny" | "base" | "small") => {
    setSelectedModel(model);
    setModelChanged(model !== whisperModel);
  };

  const handleDownloadModel = async () => {
    setIsDownloading(true);
    setDownloadProgress(0);
    setDownloadError(null);

    try {
      // Start download
      await invoke("download_whisper_model", { model: selectedModel });

      // Poll for progress
      const pollInterval = setInterval(async () => {
        try {
          const progress = await invoke<ModelDownloadProgress>("get_model_download_progress");

          if (progress.error) {
            setDownloadError(progress.error);
            setIsDownloading(false);
            clearInterval(pollInterval);
            return;
          }

          setDownloadProgress(progress.percent);

          if (!progress.is_downloading && progress.percent >= 99) {
            // Download complete, init transcriber with new model
            clearInterval(pollInterval);

            try {
              await invoke("init_transcriber", { model: selectedModel });
              await setWhisperModel(selectedModel);
              setModelChanged(false);
              setIsDownloading(false);
              loadStorageInfo(); // Refresh storage info
            } catch (e) {
              console.error("Failed to init transcriber:", e);
              setDownloadError(String(e));
              setIsDownloading(false);
            }
          }
        } catch (e) {
          console.error("Failed to poll progress:", e);
        }
      }, 500);
    } catch (e) {
      console.error("Failed to start download:", e);
      setDownloadError(String(e));
      setIsDownloading(false);
    }
  };

  const loadStorageInfo = async () => {
    try {
      const info = await invoke<StorageInfo>("get_storage_info");
      setStorageInfo(info);
    } catch (e) {
      console.error("Failed to load storage info:", e);
    }
  };

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
  };

  const handleClearStorage = async (type: "recordings" | "models" | "all") => {
    try {
      if (type === "recordings") {
        await invoke("clear_recordings");
      } else if (type === "models") {
        await invoke("clear_models");
      } else {
        await invoke("clear_all_storage");
      }
      setConfirmAction(null);
      loadStorageInfo();
    } catch (e) {
      console.error("Failed to clear storage:", e);
    }
  };

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Settings</h2>
          <button className="settings-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-content">
          {/* AI Provider Settings */}
          <div className="settings-section">
            <h3>AI Provider</h3>
            <p className="settings-description">
              Choose your preferred provider and configure API keys. Keys are stored locally and only sent to the respective provider.
            </p>
            
            {/* Provider Selector */}
            <AIProviderSelector
              selectedProvider={selectedProvider}
              onProviderChange={handleProviderChange}
            />

            {/* All API Keys */}
            <div style={{ marginTop: "20px", display: "flex", flexDirection: "column", gap: "16px" }}>
              <APIKeyInput
                provider="openai"
                value={apiKeys.openai}
                onChange={(value) => setApiKeys((prev) => ({ ...prev, openai: value }))}
                onSave={() => handleSaveApiKey("openai", apiKeys.openai)}
              />
              <APIKeyInput
                provider="anthropic"
                value={apiKeys.anthropic}
                onChange={(value) => setApiKeys((prev) => ({ ...prev, anthropic: value }))}
                onSave={() => handleSaveApiKey("anthropic", apiKeys.anthropic)}
              />
              <APIKeyInput
                provider="deepseek"
                value={apiKeys.deepseek}
                onChange={(value) => setApiKeys((prev) => ({ ...prev, deepseek: value }))}
                onSave={() => handleSaveApiKey("deepseek", apiKeys.deepseek)}
              />
              <APIKeyInput
                provider="moonshot"
                value={apiKeys.moonshot}
                onChange={(value) => setApiKeys((prev) => ({ ...prev, moonshot: value }))}
                onSave={() => handleSaveApiKey("moonshot", apiKeys.moonshot)}
              />
            </div>
          </div>

          {/* Whisper Model Selection */}
          <div className="settings-section">
            <h3>Transcription Model</h3>
            <p className="settings-description">
              Choose the Whisper model size. Larger models are more accurate but slower.
            </p>
            <div className="settings-field">
              <label>Model Size</label>
              <div className="model-options">
                <button
                  className={`model-option ${selectedModel === "tiny" ? "active" : ""}`}
                  onClick={() => handleModelChange("tiny")}
                >
                  <div className="model-option-name">Tiny</div>
                  <div className="model-option-meta">~75MB, fastest</div>
                </button>
                <button
                  className={`model-option ${selectedModel === "base" ? "active" : ""}`}
                  onClick={() => handleModelChange("base")}
                >
                  <div className="model-option-name">Base</div>
                  <div className="model-option-meta">~142MB, balanced</div>
                </button>
                <button
                  className={`model-option ${selectedModel === "small" ? "active" : ""}`}
                  onClick={() => handleModelChange("small")}
                >
                  <div className="model-option-name">Small</div>
                  <div className="model-option-meta">~466MB, most accurate</div>
                </button>
              </div>
              {modelChanged && !isDownloading && (
                <button className="download-model-btn" onClick={handleDownloadModel}>
                  Download {selectedModel.charAt(0).toUpperCase() + selectedModel.slice(1)} Model
                </button>
              )}
              {isDownloading && (
                <div className="download-progress">
                  <div className="download-progress-bar">
                    <div 
                      className="download-progress-fill" 
                      style={{ width: `${downloadProgress}%` }}
                    />
                  </div>
                  <div className="download-progress-text">
                    <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
                    Downloading... {downloadProgress.toFixed(0)}%
                  </div>
                </div>
              )}
              {downloadError && (
                <p className="settings-error">{downloadError}</p>
              )}
              {!modelChanged && !isDownloading && (
                <p className="settings-hint">
                  Current model: {whisperModel.charAt(0).toUpperCase() + whisperModel.slice(1)}
                </p>
              )}
            </div>
          </div>

          {/* Audio Sources */}
          <div className="settings-section">
            <h3>Default Audio Sources</h3>
            <p className="settings-description">
              Set default audio sources for recording. You can override these when starting a recording.
            </p>
            <div className="audio-source-options">
              <button
                className={`audio-source-option ${captureSystemAudio ? "active" : ""}`}
                onClick={() => setCaptureSystemAudio(!captureSystemAudio)}
              >
                <div className="audio-source-label">
                  <span className="audio-source-name">System Audio</span>
                  <span className="audio-source-desc">Meeting participants</span>
                </div>
              </button>
              <button
                className={`audio-source-option ${captureMicrophone ? "active" : ""}`}
                onClick={() => setCaptureMicrophone(!captureMicrophone)}
              >
                <div className="audio-source-label">
                  <span className="audio-source-name">Microphone</span>
                  <span className="audio-source-desc">Your voice</span>
                </div>
              </button>
            </div>
          </div>

          {/* Permissions */}
          <div className="settings-section">
            <h3>Permissions</h3>
            <p className="settings-description">
              Jot requires Screen Recording and Microphone permissions to capture audio. Click the buttons below to grant permissions.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "16px" }}>
              <button
                className="permission-btn"
                onClick={async () => {
                  try {
                    await invoke("request_screen_recording_permission");
                  } catch (err) {
                    console.error("Screen recording permission error:", err);
                  }
                }}
                style={{
                  padding: "12px 16px",
                  borderRadius: "8px",
                  border: "1px solid rgba(253, 50, 0, 0.2)",
                  background: "white",
                  color: "var(--text-primary)",
                  fontSize: "13px",
                  fontWeight: "500",
                  cursor: "pointer",
                  textAlign: "left",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <span style={{ fontWeight: "600" }}>Request Screen Recording Permission</span>
                <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
                  Required to capture system audio from meetings
                </span>
              </button>
              <button
                className="permission-btn"
                onClick={async () => {
                  try {
                    await invoke("request_microphone_permission");
                  } catch (err) {
                    console.error("Microphone permission error:", err);
                  }
                }}
                style={{
                  padding: "12px 16px",
                  borderRadius: "8px",
                  border: "1px solid rgba(253, 50, 0, 0.2)",
                  background: "white",
                  color: "var(--text-primary)",
                  fontSize: "13px",
                  fontWeight: "500",
                  cursor: "pointer",
                  textAlign: "left",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <span style={{ fontWeight: "600" }}>Request Microphone Permission</span>
                <span style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
                  Required for ScreenCaptureKit audio capture
                </span>
              </button>
              <button
                className="permission-btn"
                onClick={async () => {
                  try {
                    await invoke("open_screen_recording_settings");
                  } catch (err) {
                    console.error("Failed to open settings:", err);
                  }
                }}
                style={{
                  padding: "12px 16px",
                  borderRadius: "8px",
                  border: "1px solid rgba(0, 0, 0, 0.1)",
                  background: "white",
                  color: "var(--text-primary)",
                  fontSize: "13px",
                  fontWeight: "500",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                Open System Settings
              </button>
            </div>
          </div>

          {/* Storage Management */}
          <div className="settings-section">
            <h3>Storage</h3>
            <p className="settings-description">
              Manage cached audio recordings and transcription models.
            </p>
            {storageInfo && (
              <div className="storage-info">
                <div className="storage-item">
                  <div className="storage-label">
                    <span>Audio Recordings</span>
                    <span className="storage-count">({storageInfo.recordings_count} files)</span>
                  </div>
                  <div className="storage-actions">
                    <span className="storage-size">{formatBytes(storageInfo.recordings_size_bytes)}</span>
                    <button
                      className="storage-clear-btn"
                      onClick={() => setConfirmAction("recordings")}
                      disabled={storageInfo.recordings_count === 0}
                    >
                      <Trash2 size={14} />
                      Clear
                    </button>
                  </div>
                </div>
                <div className="storage-item">
                  <div className="storage-label">
                    <span>Whisper Models</span>
                    <span className="storage-count">({storageInfo.models_count} files)</span>
                  </div>
                  <div className="storage-actions">
                    <span className="storage-size">{formatBytes(storageInfo.models_size_bytes)}</span>
                    <button
                      className="storage-clear-btn"
                      onClick={() => setConfirmAction("models")}
                      disabled={storageInfo.models_count === 0}
                    >
                      <Trash2 size={14} />
                      Clear
                    </button>
                  </div>
                </div>
                <div className="storage-total">
                  <div className="storage-label">
                    <strong>Total Storage</strong>
                  </div>
                  <div className="storage-actions">
                    <span className="storage-size">
                      <strong>{formatBytes(storageInfo.total_size_bytes)}</strong>
                    </span>
                    <button
                      className="storage-clear-btn storage-clear-all"
                      onClick={() => setConfirmAction("all")}
                      disabled={storageInfo.total_size_bytes === 0}
                    >
                      <Trash2 size={14} />
                      Clear All
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Confirmation Dialog */}
        {confirmAction && (
          <div className="confirm-overlay" onClick={() => setConfirmAction(null)}>
            <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
              <h3>Confirm Deletion</h3>
              <p className="confirm-message">
                {confirmAction === "recordings" &&
                  "Delete all audio recordings? Notes will keep their transcripts, but audio playback will be unavailable."}
                {confirmAction === "models" &&
                  "Delete all Whisper models? You'll need to re-download a model (75MB-466MB) before recording again."}
                {confirmAction === "all" &&
                  "Delete all recordings and models? This will free up all storage used by Jot."}
              </p>
              <div className="confirm-actions">
                <button className="confirm-cancel" onClick={() => setConfirmAction(null)}>
                  Cancel
                </button>
                <button
                  className="confirm-delete"
                  onClick={() => handleClearStorage(confirmAction)}
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
