import type { AIProviderConfig } from "./types";

export const AI_PROVIDERS: Record<string, AIProviderConfig> = {
  openai: {
    id: "openai",
    name: "OpenAI",
    apiKeyLabel: "OpenAI API Key",
    models: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo"],
    defaultModel: "gpt-4o-mini",
    endpoint: "https://api.openai.com/v1/chat/completions",
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    apiKeyLabel: "Anthropic API Key",
    models: ["claude-3-5-sonnet-20241022", "claude-3-5-haiku-20241022", "claude-3-opus-20240229"],
    defaultModel: "claude-3-5-sonnet-20241022",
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
    models: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
    defaultModel: "moonshot-v1-8k",
    endpoint: "https://api.moonshot.cn/v1/chat/completions",
  },
};

export function getProvider(id: string): AIProviderConfig | undefined {
  return AI_PROVIDERS[id];
}

export function getAllProviders(): AIProviderConfig[] {
  return Object.values(AI_PROVIDERS);
}
