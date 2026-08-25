import { useMemo, useState, useRef, useCallback, lazy, Suspense } from "react";
import { Search, SquarePen, Settings as SettingsIcon, RefreshCw } from "lucide-react";
import { format, isToday, isYesterday, differenceInDays } from "date-fns";
import { useMailStore } from "../store/useMailStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { extractDisplayName } from "../lib/gmail/client";
import type { MailMessage } from "../lib/types";

const Settings = lazy(() => import("./Settings"));

function parseTimestamp(ts: string): Date {
  return new Date(ts.endsWith("Z") ? ts : ts + "Z");
}

function formatMessageDate(ts: string): string {
  const date = parseTimestamp(ts);
  if (isToday(date)) return format(date, "h:mm a");
  if (isYesterday(date)) return "Yesterday";
  const now = new Date();
  if (now.getFullYear() === date.getFullYear()) return format(date, "MMM d");
  return format(date, "MMM d, yyyy");
}

interface MessageGroup {
  label: string;
  messages: MailMessage[];
}

function groupMessages(messages: MailMessage[]): MessageGroup[] {
  const today: MailMessage[] = [];
  const yesterday: MailMessage[] = [];
  const previous7: MailMessage[] = [];
  const previous30: MailMessage[] = [];
  const older: MailMessage[] = [];
  const now = new Date();

  for (const message of messages) {
    const date = parseTimestamp(message.date);
    const days = differenceInDays(now, date);
    if (isToday(date)) today.push(message);
    else if (isYesterday(date)) yesterday.push(message);
    else if (days < 7) previous7.push(message);
    else if (days < 30) previous30.push(message);
    else older.push(message);
  }

  const groups: MessageGroup[] = [];
  if (today.length) groups.push({ label: "Today", messages: today });
  if (yesterday.length) groups.push({ label: "Yesterday", messages: yesterday });
  if (previous7.length) groups.push({ label: "Previous 7 Days", messages: previous7 });
  if (previous30.length) groups.push({ label: "Previous 30 Days", messages: previous30 });
  if (older.length) groups.push({ label: "Older", messages: older });
  return groups;
}

export default function Sidebar() {
  const messages = useMailStore((s) => s.messages);
  const activeMessageId = useMailStore((s) => s.activeMessageId);
  const searchQuery = useMailStore((s) => s.searchQuery);
  const setSearchQuery = useMailStore((s) => s.setSearchQuery);
  const selectMessage = useMailStore((s) => s.selectMessage);
  const openCompose = useMailStore((s) => s.openCompose);
  const refreshInbox = useMailStore((s) => s.refreshInbox);
  const isRefreshing = useMailStore((s) => s.isRefreshing);
  const tokens = useSettingsStore((s) => s.tokens);
  const isLoaded = useSettingsStore((s) => s.isLoaded);

  const [showSettings, setShowSettings] = useState(false);
  const [dismissedConnectPrompt, setDismissedConnectPrompt] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const isResizing = useRef(false);

  const settingsOpen =
    showSettings || (isLoaded && !tokens && !dismissedConnectPrompt);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.subject.toLowerCase().includes(q) ||
        m.from.toLowerCase().includes(q) ||
        m.snippet.toLowerCase().includes(q) ||
        m.to.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const groups = useMemo(() => groupMessages(filtered), [filtered]);

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizing.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isResizing.current) return;
      setSidebarWidth(Math.min(Math.max(ev.clientX, 200), 500));
    };
    const handleMouseUp = () => {
      isResizing.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  }, []);

  return (
    <aside className="sidebar" style={{ width: sidebarWidth }}>
      <div className="sidebar-resize-handle" onMouseDown={startResize} />
      <div
        className="titlebar sidebar-titlebar"
        data-tauri-drag-region
        style={{ paddingLeft: "var(--traffic-light-padding)" }}
      />

      <div className="sidebar-header">
        <div className="sidebar-search-wrapper">
          <Search size={14} className="sidebar-search-icon" />
          <input
            className="sidebar-search"
            type="text"
            placeholder="Search inbox"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <button
          className="settings-btn"
          onClick={() => void refreshInbox()}
          title="Refresh"
          disabled={!tokens || isRefreshing}
        >
          <RefreshCw size={16} className={isRefreshing ? "spin" : undefined} />
        </button>
        <button
          className="settings-btn"
          onClick={() => setShowSettings(true)}
          title="Settings"
        >
          <SettingsIcon size={16} />
        </button>
        <button
          className="compose-btn"
          onClick={openCompose}
          title="Compose (⌘N)"
          disabled={!tokens}
        >
          <SquarePen size={18} />
        </button>
      </div>

      <div className="note-count">
        {tokens?.email ? (
          <span className="account-chip" title={tokens.email}>
            {tokens.email}
          </span>
        ) : (
          "Not connected"
        )}
        <span>
          {filtered.length} {filtered.length === 1 ? "message" : "messages"}
        </span>
      </div>

      <div className="note-list">
        {groups.map((group) => (
          <div key={group.label} className="note-group">
            <div className="note-list-header">{group.label}</div>
            {group.messages.map((message) => (
              <div
                key={message.id}
                className={`note-list-item ${message.id === activeMessageId ? "selected" : ""} ${message.unread ? "unread" : ""}`}
                onClick={() => void selectMessage(message.id)}
              >
                <div className="note-title">
                  {extractDisplayName(message.from) || message.from}
                </div>
                <div className="note-subtitle">
                  <span className="note-date">{formatMessageDate(message.date)}</span>
                  <span className="note-subtitle-preview">{message.subject}</span>
                </div>
                <div className="note-preview-line">
                  {message.snippet || "No preview"}
                </div>
              </div>
            ))}
          </div>
        ))}

        {filtered.length === 0 && (
          <div style={{ padding: "20px 16px", textAlign: "center" }}>
            <span style={{ color: "var(--sidebar-text-secondary)", fontSize: 13 }}>
              {!tokens
                ? "Connect Gmail in Settings"
                : searchQuery
                  ? "No matching messages"
                  : "Inbox is empty"}
            </span>
          </div>
        )}
      </div>

      {settingsOpen && (
        <Suspense fallback={null}>
          <Settings
            onClose={() => {
              setShowSettings(false);
              setDismissedConnectPrompt(true);
            }}
          />
        </Suspense>
      )}
    </aside>
  );
}
