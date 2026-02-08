import { create } from "zustand";
import { Store } from "@tauri-apps/plugin-store";
import type { AIProvider } from "../lib/ai/types";

// Settings store keys
const AI_PROVIDER = "ai_provider";
const OPENAI_API_KEY = "openai_api_key";
const ANTHROPIC_API_KEY = "anthropic_api_key";
const DEEPSEEK_API_KEY = "deepseek_api_key";
const MOONSHOT_API_KEY = "moonshot_api_key";
const WHISPER_MODEL = "whisper_model";
const CAPTURE_SYSTEM_AUDIO = "capture_system_audio";
const CAPTURE_MICROPHONE = "capture_microphone";

interface SettingsStore {
  // AI Provider settings
  aiProvider: AIProvider;
  openaiApiKey: string;
  anthropicApiKey: string;
  deepseekApiKey: string;
  moonshotApiKey: string;

  // Whisper settings
  whisperModel: "tiny" | "base" | "small";
  captureSystemAudio: boolean;
  captureMicrophone: boolean;

  // Loading state
  isLoaded: boolean;

  // Actions
  loadSettings: () => Promise<void>;
  setAIProvider: (provider: AIProvider) => Promise<void>;
  setOpenaiApiKey: (key: string) => Promise<void>;
  setAnthropicApiKey: (key: string) => Promise<void>;
  setDeepseekApiKey: (key: string) => Promise<void>;
  setMoonshotApiKey: (key: string) => Promise<void>;
  setWhisperModel: (model: "tiny" | "base" | "small") => Promise<void>;
  setCaptureSystemAudio: (enabled: boolean) => Promise<void>;
  setCaptureMicrophone: (enabled: boolean) => Promise<void>;
  
  // Helper to get current API key
  getCurrentApiKey: () => string;
}

// Initialize tauri-plugin-store
let store: Store | null = null;

async function getStore(): Promise<Store> {
  if (!store) {
    store = await Store.load("settings.json");
  }
  return store;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  aiProvider: "openai",
  openaiApiKey: "",
  anthropicApiKey: "",
  deepseekApiKey: "",
  moonshotApiKey: "",
  whisperModel: "tiny",
  captureSystemAudio: true,
  captureMicrophone: false,
  isLoaded: false,

  loadSettings: async () => {
    try {
      const s = await getStore();

      const aiProvider = (await s.get<AIProvider>(AI_PROVIDER)) || "openai";
      const openaiApiKey = (await s.get<string>(OPENAI_API_KEY)) || "";
      const anthropicApiKey = (await s.get<string>(ANTHROPIC_API_KEY)) || "";
      const deepseekApiKey = (await s.get<string>(DEEPSEEK_API_KEY)) || "";
      const moonshotApiKey = (await s.get<string>(MOONSHOT_API_KEY)) || "";
      const whisperModel = (await s.get<string>(WHISPER_MODEL)) || "tiny";
      const captureSystemAudio = (await s.get<boolean>(CAPTURE_SYSTEM_AUDIO)) ?? true;
      const captureMicrophone = (await s.get<boolean>(CAPTURE_MICROPHONE)) ?? false;

      set({
        aiProvider,
        openaiApiKey,
        anthropicApiKey,
        deepseekApiKey,
        moonshotApiKey,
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

  setAIProvider: async (provider: AIProvider) => {
    try {
      const s = await getStore();
      await s.set(AI_PROVIDER, provider);
      await s.save();
      set({ aiProvider: provider });
    } catch (e) {
      console.error("Failed to save AI provider:", e);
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

  setAnthropicApiKey: async (key: string) => {
    try {
      const s = await getStore();
      await s.set(ANTHROPIC_API_KEY, key);
      await s.save();
      set({ anthropicApiKey: key });
    } catch (e) {
      console.error("Failed to save Anthropic API key:", e);
    }
  },

  setDeepseekApiKey: async (key: string) => {
    try {
      const s = await getStore();
      await s.set(DEEPSEEK_API_KEY, key);
      await s.save();
      set({ deepseekApiKey: key });
    } catch (e) {
      console.error("Failed to save DeepSeek API key:", e);
    }
  },

  setMoonshotApiKey: async (key: string) => {
    try {
      const s = await getStore();
      await s.set(MOONSHOT_API_KEY, key);
      await s.save();
      set({ moonshotApiKey: key });
    } catch (e) {
      console.error("Failed to save Moonshot API key:", e);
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

  getCurrentApiKey: () => {
    const state = get();
    switch (state.aiProvider) {
      case "openai":
        return state.openaiApiKey;
      case "anthropic":
        return state.anthropicApiKey;
      case "deepseek":
        return state.deepseekApiKey;
      case "moonshot":
        return state.moonshotApiKey;
      default:
        return "";
    }
  },
}));
