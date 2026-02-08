import { X, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSettingsStore } from "../store/useSettingsStore";
import { useRecordingStore } from "../store/useRecordingStore";

interface RecordingOptionsProps {
  onClose: () => void;
  onStartRecording: () => void;
}

export default function RecordingOptions({ onClose, onStartRecording }: RecordingOptionsProps) {
  const captureSystemAudio = useSettingsStore((s) => s.captureSystemAudio);
  const captureMicrophone = useSettingsStore((s) => s.captureMicrophone);
  const setCaptureSystemAudio = useSettingsStore((s) => s.setCaptureSystemAudio);
  const setCaptureMicrophone = useSettingsStore((s) => s.setCaptureMicrophone);
  
  const keepAudio = useRecordingStore((s) => s.keepAudio);
  const setKeepAudio = useRecordingStore((s) => s.setKeepAudio);

  const [isStarting, setIsStarting] = useState(false);
  const canStart = captureSystemAudio || captureMicrophone;

  const handleStart = async () => {
    if (!canStart || isStarting) return;
    setIsStarting(true);
    await onStartRecording();
    // Modal will close, so no need to setIsStarting(false)
    onClose();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "Enter" && canStart) {
        handleStart();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canStart, onClose]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "500px" }}>
        <div className="settings-header">
          <h2>Recording Options</h2>
          <button className="settings-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-content">
          {/* Audio Sources */}
          <div className="settings-section">
            <h3>Audio Sources</h3>
            <p className="settings-description">
              Choose which audio sources to capture during this recording.
            </p>
            <div className="audio-source-options">
              <button
                className={`audio-source-option ${captureSystemAudio ? "active" : ""}`}
                onClick={() => setCaptureSystemAudio(!captureSystemAudio)}
              >
                <div className="audio-source-icon">🔊</div>
                <div className="audio-source-label">
                  <div className="audio-source-name">System Audio</div>
                  <div className="audio-source-desc">Meeting participants</div>
                </div>
              </button>
              <button
                className={`audio-source-option ${captureMicrophone ? "active" : ""}`}
                onClick={() => setCaptureMicrophone(!captureMicrophone)}
              >
                <div className="audio-source-icon">🎤</div>
                <div className="audio-source-label">
                  <div className="audio-source-name">Microphone</div>
                  <div className="audio-source-desc">Your voice</div>
                </div>
              </button>
            </div>
          </div>

          {/* Keep Audio */}
          <div className="settings-section">
            <h3>Audio Storage</h3>
            <p className="settings-description">
              Save the audio file for later playback. If disabled, only the transcript will be kept.
            </p>
            <label className="settings-checkbox-label">
              <input
                type="checkbox"
                checked={keepAudio}
                onChange={(e) => setKeepAudio(e.target.checked)}
              />
              <span>Keep audio file</span>
            </label>
          </div>

          {/* Start Button */}
          <div style={{ marginTop: "24px" }}>
            <button
              className="download-model-btn"
              onClick={handleStart}
              disabled={!canStart || isStarting}
            >
              {isStarting ? (
                <>
                  <Loader2 size={14} style={{ marginRight: "6px", display: "inline", animation: "spin 1s linear infinite" }} />
                  Starting...
                </>
              ) : (
                "Start Recording"
              )}
            </button>
            {!canStart && !isStarting && (
              <p className="settings-hint" style={{ marginTop: "8px", textAlign: "center" }}>
                Select at least one audio source to start recording
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
