import type { AIProvider } from "./types";
import { complete } from "./client";
import { getProvider } from "./providers";

export interface CleanupTranscriptOptions {
  provider: AIProvider;
  apiKey: string;
  rawTranscript: string;
}

const CLEANUP_SYSTEM_PROMPT = `You are a transcript editor that fixes speech recognition errors and improves readability.

Your task is to:
1. Fix obvious mishearings (e.g., "tired and sorely ten" → "Tyrannosaurus rex")
2. Correct grammar and punctuation
3. Fix sentence structure and flow BETWEEN segments (not just within each segment)
4. Remove filler words (um, uh, like, you know) unless they add meaningful context
5. Merge fragmented sentences across segments into coherent thoughts
6. Fix awkward transitions between segments
7. Keep timestamps intact - don't remove them
8. Keep speaker labels intact (Speaker:, You:, etc.)
9. Preserve speaker attribution HTML (yellow highlights for "You:")
10. Maintain the original meaning and tone
11. Don't add information that wasn't said
12. Keep informal language if appropriate (casual meetings)

IMPORTANT: Look at the full context - sentences often continue across multiple segments. Fix flow and grammar across segment boundaries.

Format: Return the cleaned transcript with timestamps and speaker labels in the EXACT same format as input.

Example input:
[0:00] Speaker: tired and sorely ten, but run ten of a tournament.
[0:05] Speaker: The
[0:06] You: And you don't have someone telling you.

Example output:
[0:00] Speaker: Tyrannosaurus rex, but round 10 of a tournament.
[0:06] You: And you don't have someone telling you.`;

/**
 * Clean up a raw transcript to fix mishearings, grammar, and improve readability.
 * Preserves timestamps and speaker attribution.
 */
export async function cleanupTranscript(
  options: CleanupTranscriptOptions
): Promise<string> {
  const { provider, apiKey, rawTranscript } = options;

  if (!apiKey) {
    throw new Error("API key is required");
  }

  if (!rawTranscript || rawTranscript.trim().length === 0) {
    throw new Error("Transcript is empty");
  }

  const config = getProvider(provider);
  if (!config) {
    throw new Error(`Unknown provider: ${provider}`);
  }

  try {
    const response = await complete(provider, apiKey, {
      model: config.defaultModel,
      messages: [
        {
          role: "system",
          content: CLEANUP_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: `Clean up this transcript:\n\n${rawTranscript}`,
        },
      ],
      temperature: 0.3, // Low temperature for consistent editing
    });

    return response.content.trim();
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Failed to cleanup transcript");
  }
}
