import type { AIProvider } from "./types";
import { complete } from "./client";
import { getProvider } from "./providers";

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

  const systemPrompt = isModificationRequest
    ? `You are a helpful assistant that can answer questions about meeting notes AND modify them when requested.

The user can ask you to add, update, or change content in their note. When they do:
1. Acknowledge what you're adding/changing
2. Return the modification in your response

Current note content:
${noteContent}

When modifying the note, be concise and match the existing style.`
    : `You are a helpful assistant that answers questions about meeting notes.

Current note content:
${noteContent}

Answer questions based on the note content. Be concise and specific.`;

  const config = getProvider(provider);
  if (!config) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  try {
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...conversationHistory.map((msg) => ({
        role: msg.role as "user" | "assistant",
        content: msg.content,
      })),
      { role: "user" as const, content: userMessage },
    ];

    // Moonshot/Kimi requires temperature=1, others use 0.7
    const temperature = provider === "moonshot" ? 1 : 0.7;

    const response = await complete(provider, apiKey, {
      model: config.defaultModel,
      messages,
      temperature,
      maxTokens: 500,
    });

    return {
      message: response.content,
      // Note: noteUpdate would require more sophisticated parsing
      // For MVP, we'll just return the message and let users manually update
    };
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Failed to chat with note");
  }
}
