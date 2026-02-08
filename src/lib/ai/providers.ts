import type { AIProviderConfig } from "./types";

export const AI_PROVIDERS: Record<string, AIProviderConfig> = {
  openai: {
    id: "openai",
    name: "OpenAI",
    apiKeyLabel: "OpenAI API Key",
    models: ["gpt-5.2", "gpt-5-mini", "gpt-5-nano"],
    defaultModel: "gpt-5-mini",
    endpoint: "https://api.openai.com/v1/chat/completions",
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    apiKeyLabel: "Anthropic API Key",
    models: ["claude-4-6-opus", "claude-4-5-sonnet", "claude-4-5-haiku"],
    defaultModel: "claude-4-5-sonnet",
    endpoint: "https://api.anthropic.com/v1/messages",
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    apiKeyLabel: "DeepSeek API Key",
    models: ["deepseek-chat", "deepseek-reasoner"],
    defaultModel: "deepseek-chat",
    endpoint: "https://api.deepseek.com/chat/completions",
  },
  moonshot: {
    id: "moonshot",
    name: "Moonshot AI",
    apiKeyLabel: "Moonshot API Key",
    models: ["kimi-k2.5"],
    defaultModel: "kimi-k2.5",
    endpoint: "https://api.moonshot.cn/v1/chat/completions",
  },
};

export function getProvider(id: string): AIProviderConfig | undefined {
  return AI_PROVIDERS[id];
}

export function getAllProviders(): AIProviderConfig[] {
  return Object.values(AI_PROVIDERS);
}
