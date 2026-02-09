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
  isCleaned?: boolean; // Track if this segment has been cleaned
  wasRecentlyUpdated?: boolean; // For animation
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
  isCleaningLive: boolean; // Whether live cleanup is in progress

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
  cleanupLiveSegments: (apiKey: string, provider: string) => Promise<void>;
  updateCleanedSegmentsByTimestamp: (
    indices: number[], 
    originalSegments: LiveTranscriptSegment[], 
    cleanedSegments: Array<{timestamp: string, speaker: string, text: string}>,
    uncleanedSet: Set<number>
  ) => void;
  clearUpdateFlags: () => void;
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
  isCleaningLive: false,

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
      // Stop live transcription and wait for final chunks to be processed
      try {
        await invoke("stop_live_transcription");
        
        // Give it a moment to process the last audio chunks
        await new Promise(resolve => setTimeout(resolve, 500));
        
        // Poll one more time to get any final segments
        const finalResult = await invoke<LiveTranscriptSinceResult>("get_live_transcript_since", {
          lastIndex: get().liveSegmentIndex,
        });
        
        if (finalResult.segments.length > 0) {
          console.log(`📝 Captured ${finalResult.segments.length} final segments after stop`);
          set((state) => ({
            liveSegments: [...state.liveSegments, ...finalResult.segments],
            liveSegmentIndex: finalResult.total_count,
          }));
        }
      } catch (e) {
        console.error("Failed to finalize live transcription:", e);
      }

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
          speaker: s.speaker,  // Keep "mic" and "system" as-is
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

  cleanupLiveSegments: async (apiKey: string, provider: string) => {
    const state = get();
    if (state.isCleaningLive || !state.isRecording) return;

    // Find segments that haven't been cleaned yet
    const uncleanedIndices: number[] = [];
    
    state.liveSegments.forEach((segment, index) => {
      if (!segment.isCleaned) {
        uncleanedIndices.push(index);
      }
    });

    // Only clean if we have 3+ new segments (batching helps context)
    if (uncleanedIndices.length < 3) return;

    // Strategy: Include context window for better flow
    // Take the last 5 cleaned segments + all uncleaned segments (up to 15 total)
    const contextWindowSize = 5;
    const maxBatchSize = 15;
    
    const firstUncleanedIdx = uncleanedIndices[0];
    const contextStartIdx = Math.max(0, firstUncleanedIdx - contextWindowSize);
    const lastUncleanedIdx = uncleanedIndices[Math.min(uncleanedIndices.length - 1, maxBatchSize - contextWindowSize - 1)];
    
    // Grab context + uncleaned segments
    const segmentsToProcess = state.liveSegments.slice(contextStartIdx, lastUncleanedIdx + 1);
    const actualIndices = Array.from({ length: segmentsToProcess.length }, (_, i) => contextStartIdx + i);
    
    // Track which are actually new (need cleaning)
    const uncleanedInBatch = new Set(uncleanedIndices);

    set({ isCleaningLive: true });

    try {
      // Import cleanup function
      const { cleanupTranscript } = await import("../lib/ai/cleanup");
      
      // Format segments as text for cleaning (include context)
      const batchText = segmentsToProcess
        .map((s) => {
          const timestamp = formatTime(s.start_ms);
          const speaker = s.speaker === "mic" ? "You" : "Speaker";
          return `[${timestamp}] ${speaker}: ${s.text}`;
        })
        .join("\n");

      console.log(`🧹 Cleaning ${uncleanedIndices.length} new segments with ${contextWindowSize} context segments`);

      const cleanedText = await cleanupTranscript({
        provider: provider as any,
        apiKey,
        rawTranscript: batchText,
      });

      // Parse cleaned segments back and match by timestamp
      const cleanedLines = cleanedText.split("\n").filter(line => line.trim());
      const cleanedSegments = cleanedLines.map(line => {
        // Extract timestamp, speaker, and text
        const match = line.match(/\[(\d+:\d+)\]\s+(Speaker|You):\s*(.+)/);
        if (match) {
          return {
            timestamp: match[1],
            speaker: match[2].toLowerCase() === "you" ? "mic" : "system",
            text: match[3].trim()
          };
        }
        return null;
      }).filter(Boolean) as Array<{timestamp: string, speaker: string, text: string}>;

      // Match cleaned segments to original segments by timestamp
      // If AI merged segments, multiple originals might map to one cleaned
      get().updateCleanedSegmentsByTimestamp(actualIndices, segmentsToProcess, cleanedSegments, uncleanedInBatch);
      
    } catch (err) {
      console.error("Failed to cleanup live segments:", err);
    } finally {
      set({ isCleaningLive: false });
    }
  },

  updateCleanedSegmentsByTimestamp: (
    indices: number[], 
    originalSegments: LiveTranscriptSegment[], 
    cleanedSegments: Array<{timestamp: string, speaker: string, text: string}>,
    uncleanedSet: Set<number>
  ) => {
    set((state) => {
      const newSegments = [...state.liveSegments];
      
      // Build a map of timestamp -> cleaned text
      const cleanedMap = new Map<string, string>();
      cleanedSegments.forEach(cleaned => {
        cleanedMap.set(cleaned.timestamp, cleaned.text);
      });
      
      // Update segments by matching timestamps
      indices.forEach((idx, i) => {
        const original = originalSegments[i];
        const timestamp = formatTime(original.start_ms);
        const cleanedText = cleanedMap.get(timestamp);
        
        if (cleanedText) {
          // Found a cleaned version for this timestamp
          newSegments[idx] = {
            ...newSegments[idx],
            text: cleanedText,
            isCleaned: true,
            wasRecentlyUpdated: uncleanedSet.has(idx),
          };
        } else if (uncleanedSet.has(idx)) {
          // This segment was supposed to be cleaned but AI removed/merged it
          // Mark it as cleaned anyway (it was merged into another segment)
          console.log(`⚠️ Segment at ${timestamp} was merged by AI cleanup`);
          newSegments[idx] = {
            ...newSegments[idx],
            isCleaned: true, // Mark as cleaned so we don't try again
          };
        }
      });
      
      // Clear animation flags after a brief delay
      setTimeout(() => {
        get().clearUpdateFlags();
      }, 500);
      
      return { liveSegments: newSegments };
    });
  },

  clearUpdateFlags: () => {
    set((state) => ({
      liveSegments: state.liveSegments.map(s => ({ ...s, wasRecentlyUpdated: false }))
    }));
  },
}));

// Helper to format milliseconds as MM:SS
function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
