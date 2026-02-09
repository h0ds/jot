import { useState, useRef, useEffect } from "react";
import { Send, X, Minimize2, RotateCcw, History, Trash2 } from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { chatWithNote } from "../lib/ai/chat";
import { updateNoteChatHistory, saveChatSession, getChatSessions, deleteChatSession, type ChatSession } from "../lib/db";
import type { AIProvider } from "../lib/ai/types";
import jotLogo from "../assets/jot.png";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface ChatPanelProps {
  noteId: number;
  noteContent: string; // Tiptap JSON as string
  chatHistory: string | null; // JSON string of previous messages
  onClose: () => void;
  onUpdateNote: (newContent: string) => void; // Callback to update note content
}

export default function ChatPanel({ noteId, noteContent, chatHistory, onClose, onUpdateNote }: ChatPanelProps) {
  const { 
    aiProvider, 
    setAIProvider,
    getCurrentApiKey,
    openaiApiKey,
    anthropicApiKey,
    deepseekApiKey,
    moonshotApiKey,
  } = useSettingsStore();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Get available providers (those with API keys configured)
  const availableProviders = [
    { id: "openai" as const, name: "OpenAI", hasKey: !!openaiApiKey },
    { id: "anthropic" as const, name: "Anthropic", hasKey: !!anthropicApiKey },
    { id: "deepseek" as const, name: "DeepSeek", hasKey: !!deepseekApiKey },
    { id: "moonshot" as const, name: "Moonshot", hasKey: !!moonshotApiKey },
  ].filter(p => p.hasKey);

  // Load chat history when noteId or chatHistory changes (handles note switching)
  useEffect(() => {
    if (chatHistory) {
      try {
        const parsed = JSON.parse(chatHistory);
        if (Array.isArray(parsed)) {
          setMessages(parsed);
        } else {
          setMessages([]);
        }
      } catch (error) {
        console.error("Failed to parse chat history:", error);
        setMessages([]);
      }
    } else {
      setMessages([]);
    }
    
    // Load chat sessions for this note
    loadChatSessions();
  }, [noteId, chatHistory]);
  
  // Load available chat sessions
  const loadChatSessions = async () => {
    try {
      const sessions = await getChatSessions(noteId);
      setChatSessions(sessions);
    } catch (error) {
      console.error("Failed to load chat sessions:", error);
    }
  };

  // Save chat history whenever messages change
  useEffect(() => {
    if (messages.length > 0) {
      const historyJson = JSON.stringify(messages);
      updateNoteChatHistory(noteId, historyJson).catch((error) => {
        console.error("Failed to save chat history:", error);
      });
    }
  }, [messages, noteId]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Extract plain text from Tiptap JSON for context
  const extractPlainText = (json: string): string => {
    try {
      const parsed = JSON.parse(json);
      let text = "";
      function walk(node: Record<string, unknown>) {
        if (node.text && typeof node.text === "string") {
          text += node.text + " ";
        }
        if (Array.isArray(node.content)) {
          for (const child of node.content) walk(child as Record<string, unknown>);
        }
      }
      walk(parsed);
      return text.trim();
    } catch {
      return "";
    }
  };

  // Simple markdown to HTML conversion for chat messages
  const renderMarkdown = (text: string): string => {
    return text
      // Bold: **text** or __text__
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g, '<strong>$1</strong>')
      // Italic: *text* or _text_
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/_(.+?)_/g, '<em>$1</em>')
      // Code: `text`
      .replace(/`(.+?)`/g, '<code>$1</code>')
      // Strikethrough: ~~text~~
      .replace(/~~(.+?)~~/g, '<del>$1</del>')
      // Lists (preserve line breaks for proper list rendering)
      .replace(/^- (.+)$/gm, '<li>$1</li>')
      .replace(/^(\d+)\. (.+)$/gm, '<li>$2</li>')
      // Line breaks
      .replace(/\n/g, '<br>');
  };

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const apiKey = getCurrentApiKey();
    if (!apiKey) {
      const providerNames: Record<string, string> = {
        openai: "OpenAI",
        anthropic: "Anthropic",
        deepseek: "DeepSeek",
        moonshot: "Moonshot",
      };
      const providerName = providerNames[aiProvider] || aiProvider;
      setMessages((prev) => [
        ...prev,
        { role: "user", content: input.trim() },
        {
          role: "assistant",
          content: `Please add your ${providerName} API key in Settings first. Click the gear icon in the sidebar to configure your API key.`,
        },
      ]);
      setInput("");
      return;
    }

    const userMessage = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: userMessage }]);
    setIsLoading(true);

    try {
      const plainText = extractPlainText(noteContent);
      
      const response = await chatWithNote({
        provider: aiProvider,
        apiKey,
        noteContent: plainText,
        conversationHistory: messages,
        userMessage,
      });

      // Add assistant response
      const assistantMessage = response.message;
      
      // Optionally add compression notice
      if (response.wasCompressed && response.compressionNote) {
        // Add subtle notice about compression (users usually don't need to see this)
        console.log("Context compressed:", response.compressionNote);
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: assistantMessage },
      ]);

      // If the AI suggests note modifications, apply them
      if (response.noteUpdate) {
        onUpdateNote(response.noteUpdate);
      }
    } catch (error) {
      console.error("Chat error:", error);
      let errorMsg = "Failed to get response. Please check your API key and try again.";
      if (error instanceof Error) {
        if (error.message.includes("401")) {
          errorMsg = "Invalid API key. Please check your API key in Settings and make sure it's correct for the selected provider.";
        } else if (error.message.includes("429")) {
          errorMsg = "Rate limit exceeded. Please wait a moment and try again.";
        } else if (error.message.includes("500") || error.message.includes("503")) {
          errorMsg = "The AI service is temporarily unavailable. Please try again in a moment.";
        }
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: errorMsg },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleNewChat = async () => {
    // Save current conversation as a session if it has messages
    if (messages.length > 0) {
      try {
        // Generate title from first user message
        const firstUserMsg = messages.find(m => m.role === "user");
        const title = firstUserMsg 
          ? firstUserMsg.content.slice(0, 50) + (firstUserMsg.content.length > 50 ? "..." : "")
          : "Untitled Chat";
        
        await saveChatSession(noteId, title, JSON.stringify(messages));
        await loadChatSessions();
      } catch (error) {
        console.error("Failed to save chat session:", error);
      }
    }
    
    setMessages([]);
    await updateNoteChatHistory(noteId, null);
    inputRef.current?.focus();
  };
  
  const handleRestoreSession = async (session: ChatSession) => {
    try {
      const parsed = JSON.parse(session.messages);
      if (Array.isArray(parsed)) {
        setMessages(parsed);
        await updateNoteChatHistory(noteId, session.messages);
        setShowHistory(false);
      }
    } catch (error) {
      console.error("Failed to restore session:", error);
    }
  };
  
  const handleDeleteSession = async (sessionId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteChatSession(sessionId);
      await loadChatSessions();
    } catch (error) {
      console.error("Failed to delete session:", error);
    }
  };

  return (
    <div className={`chat-panel-floating ${isMinimized ? "minimized" : ""}`}>
      {/* Header */}
      <div className="chat-panel-header">
        <div className="flex items-center gap-2">
          <div className="chat-panel-icon">
            <img src={jotLogo} alt="Jot" style={{ width: 16, height: 16 }} />
          </div>
          <div className="flex-1">
            <h3 className="chat-panel-title">Chat with Jot</h3>
            <div className="flex items-center gap-1">
              <p className="chat-panel-subtitle">Powered by</p>
              {availableProviders.length > 1 ? (
                <select
                  value={aiProvider}
                  onChange={(e) => setAIProvider(e.target.value as AIProvider)}
                  className="chat-provider-select"
                  disabled={isLoading}
                >
                  {availableProviders.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="chat-panel-subtitle">
                  {availableProviders[0]?.name || "API Key Required"}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {chatSessions.length > 0 && (
            <button
              onClick={() => setShowHistory(!showHistory)}
              className="chat-panel-btn"
              aria-label="Chat history"
              title="View Past Chats"
            >
              <History size={16} />
            </button>
          )}
          {messages.length > 0 && (
            <button
              onClick={handleNewChat}
              className="chat-panel-btn"
              aria-label="New chat"
              title="New Chat"
            >
              <RotateCcw size={16} />
            </button>
          )}
          <button
            onClick={() => setIsMinimized(!isMinimized)}
            className="chat-panel-btn"
            aria-label="Minimize"
          >
            <Minimize2 size={16} />
          </button>
          <button
            onClick={onClose}
            className="chat-panel-btn"
            aria-label="Close chat"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Chat History Dropdown */}
      {showHistory && !isMinimized && (
        <div className="chat-history-dropdown">
          <div className="chat-history-header">
            <span className="chat-history-title">Past Conversations</span>
            <button onClick={() => setShowHistory(false)} className="chat-history-close">
              <X size={14} />
            </button>
          </div>
          {chatSessions.length === 0 ? (
            <div className="chat-history-empty">No past conversations</div>
          ) : (
            <div className="chat-history-list">
              {chatSessions.map((session) => (
                <div
                  key={session.id}
                  className="chat-history-item"
                  onClick={() => handleRestoreSession(session)}
                >
                  <div className="chat-history-item-title">{session.title}</div>
                  <div className="chat-history-item-meta">
                    <span className="chat-history-item-date">
                      {new Date(session.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit'
                      })}
                    </span>
                    <button
                      onClick={(e) => handleDeleteSession(session.id, e)}
                      className="chat-history-item-delete"
                      title="Delete"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Messages */}
      {!isMinimized && (
        <>
          <div className="chat-panel-messages">
            {messages.length === 0 ? (
              <div className="chat-panel-empty">
                <div className="chat-panel-empty-icon">
                  <img src={jotLogo} alt="Jot" style={{ width: 28, height: 28 }} />
                </div>
                <p className="chat-panel-empty-title">Start a conversation</p>
                <p className="chat-panel-empty-subtitle">
                  Try: "What were the key decisions?" or "Add action items"
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`chat-message ${msg.role === "user" ? "user" : "assistant"}`}
                >
                  {msg.role === "assistant" && (
                    <div className="chat-message-avatar">
                      <img src={jotLogo} alt="Jot" style={{ width: 14, height: 14 }} />
                    </div>
                  )}
                  <div className="chat-message-bubble">
                    {msg.role === "assistant" && (
                      <div className="chat-message-name">Jot</div>
                    )}
                    <div 
                      className="chat-message-content"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content) }}
                    />
                  </div>
                </div>
              ))
            )}
            {isLoading && (
              <div className="chat-message assistant">
                <div className="chat-message-avatar">
                  <img src={jotLogo} alt="Jot" style={{ width: 14, height: 14 }} />
                </div>
                <div className="chat-message-bubble">
                  <div className="chat-message-name">Jot</div>
                  <div className="chat-typing-indicator">
                    <span></span>
                    <span></span>
                    <span></span>
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="chat-panel-input">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question or request changes..."
              className="chat-panel-textarea"
              rows={1}
              disabled={isLoading}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || isLoading}
              className="chat-panel-send"
              aria-label="Send message"
            >
              <Send size={18} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
