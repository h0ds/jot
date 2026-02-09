/**
 * Token counting and estimation utilities
 * 
 * Provides approximate token counting without requiring tiktoken library.
 * Based on empirical analysis: ~4 characters per token for English text.
 */

import type { AIMessage } from "./types";

/**
 * Rough token estimation based on character count
 * Rule of thumb: 1 token ≈ 4 characters for English text
 * This is conservative (slightly over-estimates) to avoid hitting limits
 */
export function estimateTokens(text: string): number {
  // Count characters
  const chars = text.length;
  
  // Base estimate: 4 chars per token
  let tokens = Math.ceil(chars / 4);
  
  // Add overhead for special characters and formatting
  const specialChars = (text.match(/[^\w\s]/g) || []).length;
  tokens += Math.ceil(specialChars / 2);
  
  return tokens;
}

/**
 * Estimate tokens for a single message (includes role overhead)
 */
export function estimateMessageTokens(message: AIMessage): number {
  // OpenAI format adds ~4 tokens per message for formatting
  const contentTokens = estimateTokens(message.content);
  const roleTokens = estimateTokens(message.role);
  const overhead = 4; // Message formatting overhead
  
  return contentTokens + roleTokens + overhead;
}

/**
 * Estimate total tokens for an array of messages
 */
export function estimateMessagesTokens(messages: AIMessage[]): number {
  return messages.reduce((total, msg) => total + estimateMessageTokens(msg), 0);
}

/**
 * Model context limits (conservative estimates)
 */
export const MODEL_CONTEXT_LIMITS: Record<string, number> = {
  // OpenAI
  "gpt-4o": 128000,
  "gpt-4o-mini": 128000,
  "o1": 200000,
  "o1-mini": 128000,
  // Anthropic
  "claude-opus-4-20250514": 200000,
  "claude-sonnet-4-20250514": 200000,
  "claude-sonnet-3-5-20241022": 200000,
  "claude-haiku-3-5-20241022": 200000,
  // DeepSeek
  "deepseek-chat": 64000,
  "deepseek-reasoner": 64000,
  // Moonshot
  "moonshot-v1-8k": 8000,
  "moonshot-v1-32k": 32000,
  "moonshot-v1-128k": 128000,
  "kimi-k2.5": 128000,
};

/**
 * Get context limit for a model
 * Returns conservative default if model not found
 */
export function getContextLimit(model: string): number {
  return MODEL_CONTEXT_LIMITS[model] || 8000; // Conservative default
}

/**
 * Calculate how many tokens are available for response
 * Given context limit and current prompt tokens
 */
export function getAvailableTokens(model: string, promptTokens: number): number {
  const limit = getContextLimit(model);
  const safetyBuffer = 100; // Leave buffer for safety
  return Math.max(0, limit - promptTokens - safetyBuffer);
}

/**
 * Truncate text to fit within token budget
 */
export function truncateToTokens(text: string, maxTokens: number): string {
  const currentTokens = estimateTokens(text);
  
  if (currentTokens <= maxTokens) {
    return text;
  }
  
  // Estimate characters needed
  const targetChars = Math.floor(maxTokens * 4);
  
  // Truncate with ellipsis
  if (targetChars < text.length) {
    return text.slice(0, targetChars - 3) + "...";
  }
  
  return text;
}

/**
 * Check if messages fit within model's context window
 */
export function fitsInContext(model: string, messages: AIMessage[], maxResponseTokens: number = 2000): boolean {
  const promptTokens = estimateMessagesTokens(messages);
  const limit = getContextLimit(model);
  return (promptTokens + maxResponseTokens) <= limit;
}

/**
 * Get token budget breakdown for debugging
 */
export function getTokenBudget(model: string, messages: AIMessage[]) {
  const limit = getContextLimit(model);
  const used = estimateMessagesTokens(messages);
  const available = Math.max(0, limit - used);
  
  return {
    limit,
    used,
    available,
    percentage: Math.round((used / limit) * 100),
  };
}
