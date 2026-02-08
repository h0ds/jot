import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { useSettingsStore } from "./useSettingsStore";

// Tauri command types
interface AppStatus {
  model_exists: boolean;
  model_downloading: boolean;
  model_download_percent: number;
  model_error: string | null;
  transcriber_ready: boolean;
  has_screen_recording_permission: boolean;
  is_recording: boolean;
}

interface RecordingOptions {
  capture_system_audio: boolean;
  capture_microphone: boolean;
  keep_audio: boolean;
}

interface RecordingStopResult {
  recording_id: string;
  system_audio_path: string | null;
  mic_audio_path: string | null;
}

interface TranscriptSegment {
  start_ms: number;
  end_ms: number;
  text: string;
  speaker: string;
}

export interface TranscriptResult {
  segments: TranscriptSegment[];
  system_text: string;
  user_text: string;
}

interface ModelDownloadProgress {
  is_downloading: boolean;
  percent: number;
  error: string | null;
}

// Live transcript types
interface LiveTranscriptSegment {
  start_ms: number;
  end_ms: number;
  text: string;
  speaker: string;
}

interface LiveTranscriptSinceResult {
  segments: LiveTranscriptSegment[];
  total_count: number;
  is_running: boolean;
}

export type SetupState = "idle" | "downloading" | "ready" | "error";

interface RecordingStore {
  // Setup state
  setupState: SetupState;
  downloadProgress: number;
  setupError: string | null;

  // Recording state
  isRecording: boolean;
  isTranscribing: boolean;
  elapsed: number;
  keepAudio: boolean; // User preference for current recording
  recordingError: string | null; // Recording error message

  // Live transcript state
  liveSegments: LiveTranscriptSegment[];
  liveSegmentIndex: number; // Last fetched index for incremental updates

  // Last transcript (for insertion into editor)
  lastTranscript: TranscriptResult | null;
  lastRecordingPaths: { system: string | null; mic: string | null } | null;

  // Actions
  initialize: () => Promise<void>;
  setKeepAudio: (keep: boolean) => void;
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<TranscriptResult | null>;
  tickElapsed: () => void;
  requestPermission: () => Promise<void>;
  clearLiveSegments: () => void;
  clearRecordingError: () => void;
}

// Module-level intervals (outside Zustand for cleaner types)
let elapsedInterval: ReturnType<typeof setInterval> | null = null;
let pollInterval: ReturnType<typeof setInterval> | null = null;
let liveTranscriptPollInterval: ReturnType<typeof setInterval> | null = null;

// Internal poll function
const startPolling = (set: (partial: Partial<RecordingStore>) => void) => {
  if (pollInterval) {
    clearInterval(pollInterval);
  }

  pollInterval = setInterval(async () => {
    try {
      const progress = await invoke<ModelDownloadProgress>("get_model_download_progress");

      if (progress.error) {
        set({ setupState: "error", setupError: progress.error });
        if (pollInterval) clearInterval(pollInterval);
        return;
      }

      set({ downloadProgress: progress.percent });

      if (!progress.is_downloading && progress.percent >= 99) {
        // Download complete, init transcriber
        if (pollInterval) clearInterval(pollInterval);

        try {
          const { whisperModel } = useSettingsStore.getState();
          await invoke("init_transcriber", { model: whisperModel });
          set({ setupState: "ready", downloadProgress: 100 });
        } catch (e) {
          console.error("Failed to init transcriber after download:", e);
          set({ setupState: "error", setupError: String(e) });
        }
      }
    } catch (e) {
      console.error("Poll progress failed:", e);
    }
  }, 500);
};

export const useRecordingStore = create<RecordingStore>((set, get) => ({
  setupState: "idle",
  downloadProgress: 0,
  setupError: null,

  isRecording: false,
  isTranscribing: false,
  elapsed: 0,
  keepAudio: false,
  recordingError: null,

  liveSegments: [],
  liveSegmentIndex: 0,

  lastTranscript: null,
  lastRecordingPaths: null,

  initialize: async () => {
    try {
      // Wait for settings to load first
      const settingsStore = useSettingsStore.getState();
      if (!settingsStore.isLoaded) {
        await settingsStore.loadSettings();
      }
      
      const { whisperModel } = useSettingsStore.getState();
      
      // Get current app status (pass the model so it checks the right one)
      const status = await invoke<AppStatus>("get_app_status", { model: whisperModel });

      // If model exists and transcriber ready, we're good
      if (status.model_exists && status.transcriber_ready) {
        set({ setupState: "ready" });
        return;
      }

      // If model exists but transcriber not ready, init it
      if (status.model_exists && !status.transcriber_ready) {
        try {
          await invoke("init_transcriber", { model: whisperModel });
          set({ setupState: "ready" });
          return;
        } catch (e) {
          console.error("Failed to init transcriber:", e);
          set({ setupState: "error", setupError: String(e) });
          return;
        }
      }

      // If already downloading, poll for progress
      if (status.model_downloading) {
        set({ setupState: "downloading", downloadProgress: status.model_download_percent });
        startPolling(set);
        return;
      }

      // Model doesn't exist - start download automatically
      set({ setupState: "downloading", downloadProgress: 0 });
      await invoke("download_whisper_model", { model: whisperModel });
      startPolling(set);
    } catch (e) {
      console.error("Initialize failed:", e);
      set({ setupState: "error", setupError: String(e) });
    }
  },

  setKeepAudio: (keep) => {
    set({ keepAudio: keep });
  },

  startRecording: async () => {
    const state = get();

    // Check if setup is ready
    if (state.setupState !== "ready") {
      console.warn("Cannot start recording: setup not ready");
      return;
    }

    // Get audio capture settings from settings store
    const { captureSystemAudio, captureMicrophone } = useSettingsStore.getState();

    try {
      const options: RecordingOptions = {
        capture_system_audio: captureSystemAudio,
        capture_microphone: captureMicrophone,
        keep_audio: state.keepAudio,
      };

      await invoke<string>("start_recording", { options });
      set({ isRecording: true, elapsed: 0, liveSegments: [], liveSegmentIndex: 0 });

      // Start live transcription
      try {
        await invoke("start_live_transcription");
      } catch (e) {
        console.warn("Failed to start live transcription:", e);
        // Continue anyway - recording still works without live transcription
      }

      // Start elapsed timer
      elapsedInterval = setInterval(() => {
        get().tickElapsed();
      }, 1000);

      // Start polling for live transcript updates
      liveTranscriptPollInterval = setInterval(async () => {
        try {
          const result = await invoke<LiveTranscriptSinceResult>("get_live_transcript_since", {
            lastIndex: get().liveSegmentIndex,
          });

          if (result.segments.length > 0) {
            set((state) => ({
              liveSegments: [...state.liveSegments, ...result.segments],
              liveSegmentIndex: result.total_count,
            }));
          }
        } catch (e) {
          console.error("Failed to poll live transcript:", e);
        }
      }, 1000); // Poll every second
    } catch (e) {
      console.error("Failed to start recording:", e);
      const errorMsg = String(e);
      set({ recordingError: errorMsg });
      
      // Check if permission error
      const errorStr = errorMsg.toLowerCase();
      if (errorStr.includes("permission") || errorStr.includes("screen capture")) {
        await get().requestPermission();
      }
    }
  },

  stopRecording: async (): Promise<TranscriptResult | null> => {
    // Stop elapsed timer
    if (elapsedInterval) {
      clearInterval(elapsedInterval);
      elapsedInterval = null;
    }

    // Stop live transcript polling
    if (liveTranscriptPollInterval) {
      clearInterval(liveTranscriptPollInterval);
      liveTranscriptPollInterval = null;
    }

    set({ isRecording: false });

    try {
      // Stop live transcription (this will process any remaining audio)
      invoke("stop_live_transcription").catch(console.error);

      const result = await invoke<RecordingStopResult>("stop_recording");

      // Store recording paths for later use (if keep_audio was enabled)
      set({
        lastRecordingPaths: {
          system: result.system_audio_path,
          mic: result.mic_audio_path,
        },
      });

      // Use live segments if we have them, otherwise transcribe the full recording
      const currentLiveSegments = get().liveSegments;
      
      if (currentLiveSegments.length > 0) {
        // Build transcript from live segments
        const segments = currentLiveSegments.map((s) => ({
          start_ms: s.start_ms,
          end_ms: s.end_ms,
          text: s.text,
          speaker: s.speaker === "mic" ? "you" : "participants",
        }));

        const systemText = currentLiveSegments
          .filter((s) => s.speaker === "system")
          .map((s) => s.text)
          .join(" ");
        const userText = currentLiveSegments
          .filter((s) => s.speaker === "mic")
          .map((s) => s.text)
          .join(" ");

        const transcript: TranscriptResult = {
          segments,
          system_text: systemText,
          user_text: userText,
        };

        set({ lastTranscript: transcript });
        return transcript;
      }

      // Fallback: transcribe the full recording if no live segments
      if (result.system_audio_path || result.mic_audio_path) {
        set({ isTranscribing: true });

        try {
          const transcript = await invoke<TranscriptResult>("transcribe_recording", {
            systemAudioPath: result.system_audio_path,
            micAudioPath: result.mic_audio_path,
          });

          set({ lastTranscript: transcript, isTranscribing: false });
          return transcript;
        } catch (e) {
          console.error("Transcription failed:", e);
          set({ isTranscribing: false });
          return null;
        }
      }

      return null;
    } catch (e) {
      console.error("Failed to stop recording:", e);
      return null;
    }
  },

  tickElapsed: () => {
    set((state) => ({ elapsed: state.elapsed + 1 }));
  },

  requestPermission: async () => {
    try {
      await invoke("request_screen_recording_permission");
    } catch (e) {
      console.error("Failed to request permission:", e);
    }
  },

  clearLiveSegments: () => {
    set({ liveSegments: [], liveSegmentIndex: 0 });
  },

  clearRecordingError: () => {
    set({ recordingError: null });
  },
}));
