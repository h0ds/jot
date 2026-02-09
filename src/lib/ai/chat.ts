import type { AIProvider } from "./types";
import { complete } from "./client";
import { getProvider } from "./providers";
import { getChatSystemPrompt } from "./voice";
import { manageContext } from "./context";
import { getAvailableTokens, estimateTokens } from "./tokens";

export interface ChatOptions {
  provider: AIProvider;
  apiKey: string;
  noteContent: string; // Plain text extracted from Tiptap JSON
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>;
  userMessage: string;
}

export interface ChatResponse {
  message: string;
  noteUpdate?: string; // If the AI suggests updating the note, this contains new Tiptap JSON
  wasCompressed?: boolean; // Indicates if context was compressed
  compressionNote?: string; // Human-readable note about compression
}

export async function chatWithNote(options: ChatOptions): Promise<ChatResponse> {
  const { provider, apiKey, noteContent, conversationHistory, userMessage } = options;

  if (!apiKey) {
    throw new Error("API key is required");
  }

  // Check if user is requesting a note modification
  const isModificationRequest =
    userMessage.toLowerCase().includes("add ") ||
    userMessage.toLowerCase().includes("update ") ||
    userMessage.toLowerCase().includes("change ") ||
    userMessage.toLowerCase().includes("modify ") ||
    userMessage.toLowerCase().includes("insert ") ||
    userMessage.toLowerCase().includes("append ") ||
    userMessage.toLowerCase().includes("write ");

  const config = getProvider(provider);
  if (!config) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  // Build system prompt (without note content yet - context manager will handle it)
  const baseSystemPrompt = getChatSystemPrompt("", isModificationRequest);

  try {
    // Apply context management to fit within token limits
    const managed = await manageContext({
      provider,
      apiKey,
      model: config.defaultModel,
      noteContent,
      conversationHistory,
      systemPrompt: baseSystemPrompt,
      userMessage,
    });

    // Rebuild system prompt with managed note content
    const systemPrompt = getChatSystemPrompt(managed.noteContent, isModificationRequest);

    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...managed.conversationHistory.map((msg) => ({
        role: msg.role as "user" | "assistant",
        content: msg.content,
      })),
      { role: "user" as const, content: userMessage },
    ];

    // Calculate dynamic maxTokens based on available context
    const promptTokens = estimateTokens(systemPrompt) + 
      managed.conversationHistory.reduce((sum, m) => sum + estimateTokens(m.content), 0) +
      estimateTokens(userMessage);
    const availableTokens = getAvailableTokens(config.defaultModel, promptTokens);
    const maxTokens = Math.min(1000, Math.max(300, availableTokens));

    // Moonshot/Kimi requires temperature=1, others use 0.7
    const temperature = provider === "moonshot" ? 1 : 0.7;

    const response = await complete(provider, apiKey, {
      model: config.defaultModel,
      messages,
      temperature,
      maxTokens,
    });

    const result: ChatResponse = {
      message: response.content,
      wasCompressed: managed.wasCompressed,
    };

    // Add compression note if context was compressed
    if (managed.wasCompressed) {
      result.compressionNote = "Note: Long conversation or note was compressed to fit context limits.";
    }

    return result;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Failed to chat with note");
  }
}
