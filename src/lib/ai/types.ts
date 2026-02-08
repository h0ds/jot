// AI Provider types and interfaces
export type AIProvider = "openai" | "anthropic" | "deepseek" | "moonshot";

export interface AIProviderConfig {
  id: AIProvider;
  name: string;
  apiKeyLabel: string;
  models: string[];
  defaultModel: string;
  endpoint: string;
}

export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AICompletionRequest {
  model: string;
  messages: AIMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "json" | "text";
}

export interface AICompletionResponse {
  content: string;
  finishReason?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}
