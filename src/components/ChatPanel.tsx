import { useState, useRef, useEffect } from "react";
import { Send, X, Sparkles, Minimize2 } from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { chatWithNote } from "../lib/ai/chat";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface ChatPanelProps {
  noteContent: string; // Tiptap JSON as string
  onClose: () => void;
  onUpdateNote: (newContent: string) => void; // Callback to update note content
}

export default function ChatPanel({ noteContent, onClose, onUpdateNote }: ChatPanelProps) {
  const { aiProvider, getCurrentApiKey } = useSettingsStore();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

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

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const apiKey = getCurrentApiKey();
    if (!apiKey) {
      alert("Please add your API key in Settings first.");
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

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: response.message },
      ]);

      // If the AI suggests note modifications, apply them
      if (response.noteUpdate) {
        onUpdateNote(response.noteUpdate);
      }
    } catch (error) {
      console.error("Chat error:", error);
      const errorMsg = error instanceof Error ? error.message : "Failed to get response";
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: `Error: ${errorMsg}` },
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

  return (
    <div className={`chat-panel-floating ${isMinimized ? "minimized" : ""}`}>
      {/* Header */}
      <div className="chat-panel-header">
        <div className="flex items-center gap-2">
          <div className="chat-panel-icon">
            <Sparkles size={16} />
          </div>
          <div>
            <h3 className="chat-panel-title">Chat with Jot</h3>
            <p className="chat-panel-subtitle">Ask questions about this note</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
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

      {/* Messages */}
      {!isMinimized && (
        <>
          <div className="chat-panel-messages">
            {messages.length === 0 ? (
              <div className="chat-panel-empty">
                <div className="chat-panel-empty-icon">
                  <Sparkles size={24} />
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
                      <Sparkles size={12} />
                    </div>
                  )}
                  <div className="chat-message-bubble">
                    {msg.role === "assistant" && (
                      <div className="chat-message-name">Jot</div>
                    )}
                    <p className="chat-message-content">{msg.content}</p>
                  </div>
                </div>
              ))
            )}
            {isLoading && (
              <div className="chat-message assistant">
                <div className="chat-message-avatar">
                  <Sparkles size={12} />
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
