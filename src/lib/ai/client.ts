import type {
  AIProvider,
  AICompletionRequest,
  AICompletionResponse,
} from "./types";
import { getProvider } from "./providers";

/**
 * OpenAI-compatible API client
 * Used for OpenAI, DeepSeek, and Moonshot (all use the same API format)
 */
async function callOpenAICompatible(
  apiKey: string,
  endpoint: string,
  request: AICompletionRequest
): Promise<AICompletionResponse> {
  const requestBody = {
    model: request.model,
    messages: request.messages,
    temperature: request.temperature ?? 0.7,
    max_tokens: request.maxTokens,
    ...(request.responseFormat === "json" && {
      response_format: { type: "json_object" },
    }),
  };

  console.log("API Request:", {
    endpoint,
    model: request.model,
    apiKeyPrefix: apiKey.substring(0, 10) + "...",
  });

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const error = await response.text();
    console.error("API Error:", {
      status: response.status,
      error,
      endpoint,
      model: request.model,
    });
    throw new Error(`API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  
  // Debug: Log full response for troubleshooting
  console.log("API Response:", {
    endpoint,
    model: request.model,
    choices: data.choices,
    hasContent: !!data.choices?.[0]?.message?.content,
  });
  
  const content = data.choices?.[0]?.message?.content;

  if (!content) {
    console.error("No content in API response:", JSON.stringify(data, null, 2));
    throw new Error("No response from API - check console for details");
  }

  return {
    content,
    finishReason: data.choices?.[0]?.finish_reason,
    usage: data.usage && {
      promptTokens: data.usage.prompt_tokens,
      completionTokens: data.usage.completion_tokens,
      totalTokens: data.usage.total_tokens,
    },
  };
}

/**
 * Anthropic API client
 * Uses different API format than OpenAI
 */
async function callAnthropic(
  apiKey: string,
  endpoint: string,
  request: AICompletionRequest
): Promise<AICompletionResponse> {
  // Anthropic requires system message to be separate
  const systemMessage = request.messages.find((m) => m.role === "system");
  const messages = request.messages.filter((m) => m.role !== "system");

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: request.model,
      messages: messages.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
      ...(systemMessage && { system: systemMessage.content }),
      temperature: request.temperature ?? 0.7,
      max_tokens: request.maxTokens ?? 4096,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Anthropic API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  const content = data.content?.[0]?.text;

  if (!content) {
    throw new Error("No response from Anthropic");
  }

  return {
    content,
    finishReason: data.stop_reason,
    usage: data.usage && {
      promptTokens: data.usage.input_tokens,
      completionTokens: data.usage.output_tokens,
      totalTokens: data.usage.input_tokens + data.usage.output_tokens,
    },
  };
}

/**
 * Universal AI completion function
 * Routes to appropriate provider based on AIProvider type
 */
export async function complete(
  provider: AIProvider,
  apiKey: string,
  request: AICompletionRequest
): Promise<AICompletionResponse> {
  if (!apiKey) {
    throw new Error("API key is required");
  }

  const config = getProvider(provider);
  if (!config) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  switch (provider) {
    case "openai":
    case "deepseek":
    case "moonshot":
      return callOpenAICompatible(apiKey, config.endpoint, request);
    case "anthropic":
      return callAnthropic(apiKey, config.endpoint, request);
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}
