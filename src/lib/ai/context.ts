/**
 * Context Management System
 * 
 * Handles intelligent context compression for long conversations and notes.
 * Prevents API errors by staying within model token limits.
 */

import type { AIProvider } from "./types";
import { 
  estimateTokens, 
  estimateMessagesTokens, 
  getContextLimit,
} from "./tokens";
import { complete } from "./client";
import { getProvider } from "./providers";

/**
 * Strategy for managing context when it exceeds limits
 */
export interface ContextStrategy {
  maxNoteTokens: number;        // Max tokens for note content
  maxConversationTokens: number; // Max tokens for conversation history
  keepRecentMessages: number;     // Always keep last N messages
  compressionThreshold: number;   // Start compressing when history exceeds this
}

/**
 * Default strategies per provider
 * Conservative to work with all models in the provider
 */
const DEFAULT_STRATEGIES: Record<AIProvider, ContextStrategy> = {
  openai: {
    maxNoteTokens: 8000,
    maxConversationTokens: 4000,
    keepRecentMessages: 10,
    compressionThreshold: 3000,
  },
  anthropic: {
    maxNoteTokens: 12000,
    maxConversationTokens: 6000,
    keepRecentMessages: 12,
    compressionThreshold: 4500,
  },
  deepseek: {
    maxNoteTokens: 6000,
    maxConversationTokens: 3000,
    keepRecentMessages: 8,
    compressionThreshold: 2000,
  },
  moonshot: {
    maxNoteTokens: 6000,
    maxConversationTokens: 3000,
    keepRecentMessages: 8,
    compressionThreshold: 2000,
  },
};

/**
 * Get strategy for a provider
 */
export function getContextStrategy(provider: AIProvider): ContextStrategy {
  return DEFAULT_STRATEGIES[provider];
}

/**
 * Truncate note content to fit within token budget
 * Uses intelligent truncation: keep beginning and end, summarize middle
 */
export function truncateNoteContent(content: string, maxTokens: number): string {
  const currentTokens = estimateTokens(content);
  
  if (currentTokens <= maxTokens) {
    return content;
  }
  
  // For very long notes, keep first 40% and last 40%, ellipsis in middle
  const targetChars = Math.floor(maxTokens * 4);
  const keepStart = Math.floor(targetChars * 0.4);
  const keepEnd = Math.floor(targetChars * 0.4);
  
  const start = content.slice(0, keepStart);
  const end = content.slice(-keepEnd);
  
  return `${start}\n\n[...middle section truncated for length...]\n\n${end}`;
}

/**
 * Compress old messages in conversation by summarizing them
 * Uses AI to create concise summary of older exchanges
 */
export async function compressConversationHistory(
  provider: AIProvider,
  apiKey: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  keepRecentCount: number
): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
  // If conversation is short, no compression needed
  if (messages.length <= keepRecentCount) {
    return messages;
  }
  
  // Split into old (to compress) and recent (to keep)
  const oldMessages = messages.slice(0, -keepRecentCount);
  const recentMessages = messages.slice(-keepRecentCount);
  
  // Don't compress if old messages are already short
  const oldTokens = estimateMessagesTokens(oldMessages.map(m => ({ role: m.role, content: m.content })));
  if (oldTokens < 1000) {
    return messages; // Not worth compressing
  }
  
  try {
    // Build conversation summary prompt
    const conversationText = oldMessages
      .map(m => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
      .join("\n\n");
    
    // IMPORTANT: For Moonshot, skip AI compression due to API issues
    // Just use sliding window instead (fallback to recent messages)
    if (provider === "moonshot") {
      console.log("Moonshot: Skipping AI compression, using sliding window");
      return recentMessages;
    }
    
    const config = getProvider(provider);
    if (!config) {
      return messages; // Fallback: return original
    }
    
    // Use AI to compress the conversation
    const response = await complete(provider, apiKey, {
      model: config.defaultModel,
      messages: [
        {
          role: "system",
          content: "You are a conversation summarizer. Condense the following conversation into a brief summary (2-3 sentences) that captures the key points discussed. Be concise.",
        },
        {
          role: "user",
          content: `Summarize this conversation:\n\n${conversationText}`,
        },
      ],
      temperature: 0.3,
      maxTokens: 300,
    });
    
    // Create compressed history: summary + recent messages
    return [
      {
        role: "assistant",
        content: `[Previous conversation summary: ${response.content}]`,
      },
      ...recentMessages,
    ];
  } catch (error) {
    console.error("Failed to compress conversation:", error);
    // Fallback: just keep recent messages
    return recentMessages;
  }
}

/**
 * Apply sliding window: keep system prompt + recent N messages
 * Simple strategy when compression isn't needed
 */
export function applySlidingWindow(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  keepRecentCount: number
): Array<{ role: "user" | "assistant"; content: string }> {
  if (messages.length <= keepRecentCount) {
    return messages;
  }
  
  return messages.slice(-keepRecentCount);
}

/**
 * Main context management function
 * Intelligently manages note content and conversation to fit within limits
 */
export async function manageContext(options: {
  provider: AIProvider;
  apiKey: string;
  model: string;
  noteContent: string;
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>;
  systemPrompt: string;
  userMessage: string;
}): Promise<{
  noteContent: string;
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>;
  systemPrompt: string;
  wasCompressed: boolean;
}> {
  const { provider, apiKey, model, noteContent, conversationHistory, systemPrompt, userMessage } = options;
  
  const strategy = getContextStrategy(provider);
  const contextLimit = getContextLimit(model);
  
  // Calculate token usage
  const systemTokens = estimateTokens(systemPrompt);
  const noteTokens = estimateTokens(noteContent);
  const conversationTokens = estimateMessagesTokens(
    conversationHistory.map(m => ({ role: m.role, content: m.content }))
  );
  const userMessageTokens = estimateTokens(userMessage);
  const responseBuffer = 1000; // Reserve for AI response
  
  const totalTokens = systemTokens + noteTokens + conversationTokens + userMessageTokens + responseBuffer;
  
  // If we fit comfortably, no compression needed
  if (totalTokens < contextLimit * 0.7) {
    return {
      noteContent,
      conversationHistory,
      systemPrompt,
      wasCompressed: false,
    };
  }
  
  let managedNote = noteContent;
  let managedConversation = conversationHistory;
  let wasCompressed = false;
  
  // Step 1: Truncate note if too long
  if (noteTokens > strategy.maxNoteTokens) {
    managedNote = truncateNoteContent(noteContent, strategy.maxNoteTokens);
    wasCompressed = true;
  }
  
  // Step 2: Compress conversation if too long
  if (conversationTokens > strategy.compressionThreshold) {
    try {
      managedConversation = await compressConversationHistory(
        provider,
        apiKey,
        conversationHistory,
        strategy.keepRecentMessages
      );
      wasCompressed = true;
    } catch (error) {
      // Fallback: apply sliding window
      managedConversation = applySlidingWindow(conversationHistory, strategy.keepRecentMessages);
      wasCompressed = true;
    }
  }
  
  // Step 3: If still too long, apply sliding window to conversation
  const finalTokens = 
    systemTokens + 
    estimateTokens(managedNote) + 
    estimateMessagesTokens(managedConversation.map(m => ({ role: m.role, content: m.content }))) +
    userMessageTokens + 
    responseBuffer;
  
  if (finalTokens > contextLimit * 0.9) {
    // Emergency: aggressive sliding window
    managedConversation = applySlidingWindow(managedConversation, Math.min(5, strategy.keepRecentMessages));
    wasCompressed = true;
  }
  
  return {
    noteContent: managedNote,
    conversationHistory: managedConversation,
    systemPrompt,
    wasCompressed,
  };
}

/**
 * Estimate if context management will be needed
 * Quick check before making API call
 */
export function needsContextManagement(
  provider: AIProvider,
  noteContent: string,
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>
): boolean {
  const strategy = getContextStrategy(provider);
  
  const noteTokens = estimateTokens(noteContent);
  const conversationTokens = estimateMessagesTokens(
    conversationHistory.map(m => ({ role: m.role, content: m.content }))
  );
  
  return noteTokens > strategy.maxNoteTokens || conversationTokens > strategy.compressionThreshold;
}
