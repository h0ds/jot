import { useState, useRef, useEffect } from "react";
import { Send, X, Loader2, Sparkles } from "lucide-react";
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
    <div className="flex flex-col h-full bg-white border-l border-gray-200">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-orange-500" />
          <h2 className="text-sm font-semibold text-gray-900">Chat with Note</h2>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-gray-100 transition-colors"
          aria-label="Close chat"
        >
          <X size={18} className="text-gray-500" />
        </button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="text-center text-gray-500 text-sm py-8">
            <Sparkles size={32} className="mx-auto mb-3 text-gray-300" />
            <p className="font-medium mb-1">Ask questions about this note</p>
            <p className="text-xs text-gray-400">
              Examples: "What were the key decisions?" or "Add action items to the note"
            </p>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                  msg.role === "user"
                    ? "bg-orange-500 text-white"
                    : "bg-gray-100 text-gray-900"
                }`}
              >
                <p className="whitespace-pre-wrap">{msg.content}</p>
              </div>
            </div>
          ))
        )}
        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-gray-100 rounded-lg px-3 py-2">
              <Loader2 size={16} className="animate-spin text-gray-500" />
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="border-t border-gray-200 px-4 py-3">
        <div className="flex gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question or request changes..."
            className="flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent"
            rows={2}
            disabled={isLoading}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isLoading}
            className="self-end px-3 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label="Send message"
          >
            <Send size={18} />
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-2">
          Press Enter to send, Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}
