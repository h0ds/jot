import { useMemo, useState, useRef, useCallback, lazy, Suspense, useEffect } from "react";
import { Search, SquarePen, Settings as SettingsIcon, RefreshCw } from "lucide-react";
import { format, isToday, isYesterday, differenceInDays } from "date-fns";
import { useMailStore } from "../store/useMailStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { collateThreads, type MailThread } from "../lib/threads";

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

function formatSyncAge(ts: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 45) return "Just now";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
  if (seconds < 86400) return `${Math.max(1, Math.round(seconds / 3600))}h ago`;
  return `${Math.max(1, Math.round(seconds / 86400))}d ago`;
}

interface ThreadGroup {
  label: string;
  threads: MailThread[];
}

function groupThreads(threads: MailThread[]): ThreadGroup[] {
  const today: MailThread[] = [];
  const yesterday: MailThread[] = [];
  const previous7: MailThread[] = [];
  const previous30: MailThread[] = [];
  const older: MailThread[] = [];
  const now = new Date();

  for (const thread of threads) {
    const date = parseTimestamp(thread.date);
    const days = differenceInDays(now, date);
    if (isToday(date)) today.push(thread);
    else if (isYesterday(date)) yesterday.push(thread);
    else if (days < 7) previous7.push(thread);
    else if (days < 30) previous30.push(thread);
    else older.push(thread);
  }

  const groups: ThreadGroup[] = [];
  if (today.length) groups.push({ label: "Today", threads: today });
  if (yesterday.length) groups.push({ label: "Yesterday", threads: yesterday });
  if (previous7.length) groups.push({ label: "Previous 7 Days", threads: previous7 });
  if (previous30.length) groups.push({ label: "Previous 30 Days", threads: previous30 });
  if (older.length) groups.push({ label: "Older", threads: older });
  return groups;
}

export default function Sidebar() {
  const messages = useMailStore((s) => s.messages);
  const activeThreadId = useMailStore((s) => s.activeThreadId);
  const searchQuery = useMailStore((s) => s.searchQuery);
  const setSearchQuery = useMailStore((s) => s.setSearchQuery);
  const selectThread = useMailStore((s) => s.selectThread);
  const openCompose = useMailStore((s) => s.openCompose);
  const refreshInbox = useMailStore((s) => s.refreshInbox);
  const searchGmail = useMailStore((s) => s.searchGmail);
  const isRefreshing = useMailStore((s) => s.isRefreshing);
  const lastSyncedAt = useMailStore((s) => s.lastSyncedAt);
  const isSearchMode = useMailStore((s) => s.isSearchMode);
  const archiveMessage = useMailStore((s) => s.archiveMessage);
  const trashMessage = useMailStore((s) => s.trashMessage);
  const markUnread = useMailStore((s) => s.markUnread);
  const markRead = useMailStore((s) => s.markRead);
  const tokens = useSettingsStore((s) => s.tokens);
  const isLoaded = useSettingsStore((s) => s.isLoaded);

  const [showSettings, setShowSettings] = useState(false);
  const [dismissedConnectPrompt, setDismissedConnectPrompt] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(
    null
  );
  const isResizing = useRef(false);

  const settingsOpen =
    showSettings || (isLoaded && !tokens && !dismissedConnectPrompt);

  const filtered = useMemo(() => {
    if (isSearchMode) return messages;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.subject.toLowerCase().includes(q) ||
        m.from.toLowerCase().includes(q) ||
        m.snippet.toLowerCase().includes(q) ||
        m.to.toLowerCase().includes(q)
    );
  }, [messages, searchQuery, isSearchMode]);

  const threads = useMemo(() => collateThreads(filtered), [filtered]);
  const groups = useMemo(() => groupThreads(threads), [threads]);
  const unreadCount = useMemo(
    () => collateThreads(messages).filter((thread) => thread.unread).length,
    [messages]
  );
  const menuThread = menu
    ? threads.find((thread) => thread.id === menu.id) ?? null
    : null;

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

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
            placeholder="Search mail"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void searchGmail();
              }
            }}
          />
        </div>
        <button
          className="settings-btn"
          onClick={() => void refreshInbox()}
          title="Refresh (Ctrl+R)"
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
          onClick={() => openCompose()}
          title="Compose (Ctrl+N)"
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
        <span className="note-count-status">
          {isSearchMode
            ? "Search"
            : unreadCount > 0
              ? `${unreadCount} unread`
              : lastSyncedAt
                ? formatSyncAge(lastSyncedAt)
                : `${threads.length} ${threads.length === 1 ? "conversation" : "conversations"}`}
        </span>
      </div>

      <div className="note-list">
        {groups.map((group) => (
          <div key={group.label} className="note-group">
            <div className="note-list-header">{group.label}</div>
            {group.threads.map((thread) => (
              <div
                key={thread.id}
                className={`note-list-item ${thread.id === activeThreadId ? "selected" : ""} ${thread.unread ? "unread" : ""}`}
                onClick={() => void selectThread(thread.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, id: thread.id });
                }}
              >
                <div className="note-title">
                  <span className="note-title-text">{thread.fromLabel}</span>
                  {thread.messageCount > 1 && (
                    <span className="thread-count">{thread.messageCount}</span>
                  )}
                </div>
                <div className="note-subtitle">
                  <span className="note-date">{formatMessageDate(thread.date)}</span>
                  <span className="note-subtitle-preview">{thread.subject}</span>
                </div>
                <div className="note-preview-line">
                  {thread.snippet || "No preview"}
                </div>
              </div>
            ))}
          </div>
        ))}

        {threads.length === 0 && (
          <div style={{ padding: "20px 16px", textAlign: "center" }}>
            <span style={{ color: "var(--sidebar-text-secondary)", fontSize: 13 }}>
              {!tokens
                ? "Connect Gmail in Settings"
                : searchQuery
                  ? isSearchMode
                    ? "No matching mail"
                    : "No matches here — press Enter to search Gmail"
                  : "Inbox is empty"}
            </span>
          </div>
        )}
      </div>

      {menu && menuThread && (
        <div
          className="mail-context-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              void archiveMessage(menu.id);
              setMenu(null);
            }}
          >
            Archive
          </button>
          <button
            onClick={() => {
              void trashMessage(menu.id);
              setMenu(null);
            }}
          >
            Delete
          </button>
          {menuThread.unread ? (
            <button
              onClick={() => {
                void markRead(menu.id);
                setMenu(null);
              }}
            >
              Mark as read
            </button>
          ) : (
            <button
              onClick={() => {
                void markUnread(menu.id);
                setMenu(null);
              }}
            >
              Mark as unread
            </button>
          )}
        </div>
      )}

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
