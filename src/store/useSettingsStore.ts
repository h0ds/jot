import { create } from "zustand";
import { Store } from "@tauri-apps/plugin-store";

// Settings store keys
const OPENAI_API_KEY = "openai_api_key";
const WHISPER_MODEL = "whisper_model";
const CAPTURE_SYSTEM_AUDIO = "capture_system_audio";
const CAPTURE_MICROPHONE = "capture_microphone";

interface SettingsStore {
  // Settings values
  openaiApiKey: string;
  whisperModel: "tiny" | "base" | "small";
  captureSystemAudio: boolean;
  captureMicrophone: boolean;

  // Loading state
  isLoaded: boolean;

  // Actions
  loadSettings: () => Promise<void>;
  setOpenaiApiKey: (key: string) => Promise<void>;
  setWhisperModel: (model: "tiny" | "base" | "small") => Promise<void>;
  setCaptureSystemAudio: (enabled: boolean) => Promise<void>;
  setCaptureMicrophone: (enabled: boolean) => Promise<void>;
}

// Initialize tauri-plugin-store
let store: Store | null = null;

async function getStore(): Promise<Store> {
  if (!store) {
    store = await Store.load("settings.json");
  }
  return store;
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  openaiApiKey: "",
  whisperModel: "tiny",
  captureSystemAudio: true,
  captureMicrophone: false,
  isLoaded: false,

  loadSettings: async () => {
    try {
      const s = await getStore();

      const openaiApiKey = (await s.get<string>(OPENAI_API_KEY)) || "";
      const whisperModel = (await s.get<string>(WHISPER_MODEL)) || "tiny";
      const captureSystemAudio = (await s.get<boolean>(CAPTURE_SYSTEM_AUDIO)) ?? true;
      const captureMicrophone = (await s.get<boolean>(CAPTURE_MICROPHONE)) ?? false;

      set({
        openaiApiKey,
        whisperModel: whisperModel as "tiny" | "base" | "small",
        captureSystemAudio,
        captureMicrophone,
        isLoaded: true,
      });
    } catch (e) {
      console.error("Failed to load settings:", e);
      set({ isLoaded: true });
    }
  },

  setOpenaiApiKey: async (key: string) => {
    try {
      const s = await getStore();
      await s.set(OPENAI_API_KEY, key);
      await s.save();
      set({ openaiApiKey: key });
    } catch (e) {
      console.error("Failed to save OpenAI API key:", e);
    }
  },

  setWhisperModel: async (model: "tiny" | "base" | "small") => {
    try {
      const s = await getStore();
      await s.set(WHISPER_MODEL, model);
      await s.save();
      set({ whisperModel: model });
    } catch (e) {
      console.error("Failed to save Whisper model:", e);
    }
  },

  setCaptureSystemAudio: async (enabled: boolean) => {
    try {
      const s = await getStore();
      await s.set(CAPTURE_SYSTEM_AUDIO, enabled);
      await s.save();
      set({ captureSystemAudio: enabled });
    } catch (e) {
      console.error("Failed to save capture system audio:", e);
    }
  },

  setCaptureMicrophone: async (enabled: boolean) => {
    try {
      const s = await getStore();
      await s.set(CAPTURE_MICROPHONE, enabled);
      await s.save();
      set({ captureMicrophone: enabled });
    } catch (e) {
      console.error("Failed to save capture microphone:", e);
    }
  },
}));
