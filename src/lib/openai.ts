// OpenAI API integration for meeting summarization
// Uses GPT-4o-mini for cost-effective summarization

export interface SummarizeOptions {
  apiKey: string;
  transcript: string;
  meetingType?: MeetingType;
}

export interface SummarizeResult {
  summary: string;
  actionItems: string[];
  keyPoints: string[];
  decisions?: string[];
  nextSteps?: string[];
}

export type MeetingType = 
  | "auto"
  | "standup"
  | "planning"
  | "brainstorm"
  | "review"
  | "one-on-one"
  | "client"
  | "general";

const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const MODEL = "gpt-4o-mini";

/** 
 * Contextual prompts optimized for different meeting types.
 * Inspired by Granola.ai's intelligent summarization approach.
 */
const MEETING_PROMPTS: Record<MeetingType, string> = {
  auto: `Analyze this meeting transcript and intelligently determine its type and purpose. Provide:

1. A concise summary (2-3 sentences) that captures the meeting's purpose and outcomes
2. Action items with clear owners when mentioned
3. Key points and decisions made
4. Next steps if discussed

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,

  standup: `This is a standup/daily sync meeting. Extract:

1. A brief summary of team progress and blockers
2. Action items to address blockers or follow-ups
3. What each person is working on (key points)
4. Any decisions made about priorities

Focus on: progress updates, blockers, dependencies, and quick decisions.

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."]
}`,

  planning: `This is a planning or roadmap meeting. Extract:

1. Summary of goals and timeline discussed
2. Action items with clear owners and deadlines
3. Key initiatives or features discussed
4. Strategic decisions made
5. Next steps for moving forward

Focus on: goals, timelines, scope, priorities, and commitments.

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,

  brainstorm: `This is a brainstorming or ideation session. Extract:

1. Summary of the problem or opportunity explored
2. Action items for prototyping or research
3. Key ideas and concepts discussed
4. Decisions on which ideas to pursue
5. Next steps for validation

Focus on: ideas, creativity, feasibility, and validation plans.

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,

  review: `This is a review or retrospective meeting. Extract:

1. Summary of what was reviewed (sprint, project, performance)
2. Action items for improvements
3. Key observations (what went well, what didn't)
4. Decisions on process changes
5. Next steps for implementation

Focus on: feedback, learnings, improvements, and commitments.

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,

  "one-on-one": `This is a one-on-one meeting. Extract:

1. Summary of topics discussed (career, feedback, goals)
2. Action items for both manager and direct report
3. Key discussion points and feedback shared
4. Decisions made about growth or projects
5. Next steps for follow-up

Focus on: personal development, feedback, alignment, and support.

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,

  client: `This is a client or external stakeholder meeting. Extract:

1. Summary of client needs and project status
2. Action items with clear owners and timelines
3. Key requirements or concerns discussed
4. Decisions on scope, timeline, or deliverables
5. Next steps and follow-up commitments

Focus on: requirements, expectations, commitments, and relationship management.

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,

  general: `Analyze this meeting transcript and provide:

1. A concise summary (2-3 sentences)
2. Action items with clear owners when mentioned
3. Key points discussed
4. Decisions made
5. Next steps if discussed

Format as JSON:
{
  "summary": "...",
  "actionItems": ["...", "..."],
  "keyPoints": ["...", "..."],
  "decisions": ["...", "..."],
  "nextSteps": ["...", "..."]
}`,
};

/**
 * Detect meeting type from transcript content.
 * Simple heuristic-based detection.
 */
function detectMeetingType(transcript: string): MeetingType {
  const lower = transcript.toLowerCase();
  
  // Standup patterns
  if (
    (lower.includes("yesterday") || lower.includes("today") || lower.includes("tomorrow")) &&
    (lower.includes("working on") || lower.includes("blocker") || lower.includes("stuck"))
  ) {
    return "standup";
  }
  
  // Planning patterns
  if (
    (lower.includes("roadmap") || lower.includes("timeline") || lower.includes("milestone")) &&
    (lower.includes("quarter") || lower.includes("sprint") || lower.includes("release"))
  ) {
    return "planning";
  }
  
  // Brainstorming patterns
  if (
    (lower.includes("idea") || lower.includes("brainstorm") || lower.includes("think about")) &&
    (lower.includes("what if") || lower.includes("could we") || lower.includes("maybe"))
  ) {
    return "brainstorm";
  }
  
  // Review patterns
  if (
    (lower.includes("retrospective") || lower.includes("went well") || lower.includes("improve")) &&
    (lower.includes("last sprint") || lower.includes("last week") || lower.includes("feedback"))
  ) {
    return "review";
  }
  
  // One-on-one patterns
  if (
    (lower.includes("career") || lower.includes("growth") || lower.includes("feedback")) &&
    (lower.includes("goals") || lower.includes("development") || lower.includes("performance"))
  ) {
    return "one-on-one";
  }
  
  // Client patterns
  if (
    lower.includes("client") || lower.includes("customer") ||
    (lower.includes("requirement") && lower.includes("deliverable"))
  ) {
    return "client";
  }
  
  return "general";
}

export async function summarizeTranscript(
  options: SummarizeOptions
): Promise<SummarizeResult> {
  const { apiKey, transcript, meetingType = "auto" } = options;

  if (!apiKey) {
    throw new Error("OpenAI API key is required");
  }

  if (!transcript || transcript.trim().length === 0) {
    throw new Error("Transcript is empty");
  }

  // Detect meeting type if auto
  const detectedType = meetingType === "auto" ? detectMeetingType(transcript) : meetingType;
  const prompt = MEETING_PROMPTS[detectedType];

  try {
    const response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          {
            role: "system",
            content:
              "You are an expert meeting assistant that creates clear, actionable summaries. Always return valid JSON with all required fields.",
          },
          {
            role: "user",
            content: `${prompt}\n\nTranscript:\n${transcript}`,
          },
        ],
        temperature: 0.3,
        response_format: { type: "json_object" },
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error("No response from OpenAI");
    }

    let result: Partial<SummarizeResult>;
    try {
      result = JSON.parse(content);
    } catch (parseError) {
      console.error("Failed to parse OpenAI response:", content);
      throw new Error("Invalid JSON response from OpenAI");
    }

    // Validate and provide defaults for missing fields
    if (!result.summary || typeof result.summary !== 'string') {
      throw new Error("Invalid response format: missing or invalid summary");
    }

    return {
      summary: result.summary,
      actionItems: Array.isArray(result.actionItems) ? result.actionItems : [],
      keyPoints: Array.isArray(result.keyPoints) ? result.keyPoints : [],
      decisions: Array.isArray(result.decisions) ? result.decisions : [],
      nextSteps: Array.isArray(result.nextSteps) ? result.nextSteps : [],
    };
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Failed to summarize transcript");
  }
}

/**
 * Two-pass summarization: First generates a detailed summary, 
 * then refines it for clarity and actionability.
 * Use this for longer/complex meetings.
 */
/**
 * Chat with note - Q&A about note content and ability to modify the note
 */
export interface ChatOptions {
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
  const { apiKey, noteContent, conversationHistory, userMessage } = options;

  if (!apiKey) {
    throw new Error("OpenAI API key is required");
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

  try {
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...conversationHistory.map(msg => ({
        role: msg.role as "user" | "assistant",
        content: msg.content,
      })),
      { role: "user" as const, content: userMessage },
    ];

    const response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.7,
        max_tokens: 500,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    const assistantMessage = data.choices?.[0]?.message?.content;

    if (!assistantMessage) {
      throw new Error("No response from OpenAI");
    }

    return {
      message: assistantMessage,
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

export async function summarizeTranscriptTwoPass(
  options: SummarizeOptions
): Promise<SummarizeResult> {
  const { apiKey, transcript, meetingType = "auto" } = options;

  // First pass: detailed analysis
  const firstPass = await summarizeTranscript({ apiKey, transcript, meetingType });

  // Second pass: refinement
  const refinementPrompt = `Review and refine this meeting summary for maximum clarity and actionability:

Summary: ${firstPass.summary}

Action Items:
${firstPass.actionItems.map((item, i) => `${i + 1}. ${item}`).join("\n")}

Key Points:
${firstPass.keyPoints.map((item, i) => `${i + 1}. ${item}`).join("\n")}

${firstPass.decisions && firstPass.decisions.length > 0 ? `Decisions:\n${firstPass.decisions.map((item, i) => `${i + 1}. ${item}`).join("\n")}` : ""}

${firstPass.nextSteps && firstPass.nextSteps.length > 0 ? `Next Steps:\n${firstPass.nextSteps.map((item, i) => `${i + 1}. ${item}`).join("\n")}` : ""}

Refine this by:
1. Making the summary more concise and impactful
2. Ensuring action items have clear owners and deadlines where mentioned
3. Removing redundancy between sections
4. Prioritizing the most important information

Return the same JSON structure with improved content.`;

  try {
    const response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          {
            role: "system",
            content: "You are an expert editor refining meeting summaries for clarity.",
          },
          {
            role: "user",
            content: refinementPrompt,
          },
        ],
        temperature: 0.2,
        response_format: { type: "json_object" },
      }),
    });

    if (!response.ok) {
      // If refinement fails, return first pass
      console.warn("Refinement pass failed, returning first pass");
      return firstPass;
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      return firstPass;
    }

    const refined = JSON.parse(content) as SummarizeResult;

    return {
      summary: refined.summary || firstPass.summary,
      actionItems: refined.actionItems || firstPass.actionItems,
      keyPoints: refined.keyPoints || firstPass.keyPoints,
      decisions: refined.decisions || firstPass.decisions,
      nextSteps: refined.nextSteps || firstPass.nextSteps,
    };
  } catch {
    // If anything fails, return first pass
    return firstPass;
  }
}
