import { useState, useRef, useEffect, useCallback, lazy, Suspense, useMemo } from "react";
import { Search, SquarePen, Pin, Settings as SettingsIcon, Upload } from "lucide-react";
import { format, isToday, isYesterday, differenceInDays } from "date-fns";
import { useNoteStore } from "../store/useNoteStore";
import { useRecordingStore } from "../store/useRecordingStore";
import type { Note } from "../lib/types";

const Settings = lazy(() => import("./Settings"));
const ImportModal = lazy(() => import("./ImportModal"));

/** Parse a timestamp string, handling both ISO (with Z) and bare UTC strings from SQLite. */
function parseTimestamp(ts: string): Date {
  return new Date(ts.endsWith("Z") ? ts : ts + "Z");
}

/** Format a note's date for display in the sidebar. */
function formatNoteDate(ts: string): string {
  const date = parseTimestamp(ts);
  if (isToday(date)) return format(date, "h:mm a");
  if (isYesterday(date)) return "Yesterday";
  const now = new Date();
  if (now.getFullYear() === date.getFullYear()) return format(date, "MMM d");
  return format(date, "MMM d, yyyy");
}

interface NoteGroup {
  label: string;
  notes: Note[];
}

/** Group notes into Apple Notes-style sections. */
function groupNotes(notes: Note[]): NoteGroup[] {
  const pinned: Note[] = [];
  const today: Note[] = [];
  const yesterday: Note[] = [];
  const previous7: Note[] = [];
  const previous30: Note[] = [];
  const older: Note[] = [];

  const now = new Date();

  for (const note of notes) {
    if (note.is_pinned) {
      pinned.push(note);
      continue;
    }
    const date = parseTimestamp(note.updated_at);
    const days = differenceInDays(now, date);
    if (isToday(date)) today.push(note);
    else if (isYesterday(date)) yesterday.push(note);
    else if (days < 7) previous7.push(note);
    else if (days < 30) previous30.push(note);
    else older.push(note);
  }

  const groups: NoteGroup[] = [];
  if (pinned.length) groups.push({ label: "Pinned", notes: pinned });
  if (today.length) groups.push({ label: "Today", notes: today });
  if (yesterday.length) groups.push({ label: "Yesterday", notes: yesterday });
  if (previous7.length) groups.push({ label: "Previous 7 Days", notes: previous7 });
  if (previous30.length) groups.push({ label: "Previous 30 Days", notes: previous30 });
  if (older.length) groups.push({ label: "Older", notes: older });
  return groups;
}

interface ContextMenuState {
  noteId: number;
  x: number;
  y: number;
}

export default function Sidebar() {
  const notes = useNoteStore((s) => s.notes);
  const activeNoteId = useNoteStore((s) => s.activeNoteId);
  const searchQuery = useNoteStore((s) => s.searchQuery);
  const setSearchQuery = useNoteStore((s) => s.setSearchQuery);
  const selectNote = useNoteStore((s) => s.selectNote);
  const createNote = useNoteStore((s) => s.createNote);
  const deleteNote = useNoteStore((s) => s.deleteNote);
  const togglePin = useNoteStore((s) => s.togglePin);
  const duplicateNote = useNoteStore((s) => s.duplicateNote);

  const isRecording = useRecordingStore((s) => s.isRecording);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const isResizing = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Extract plain text from Tiptap JSON for full-text search
  const extractPlainText = useCallback((json: string): string => {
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
  }, []);

  // Filter notes based on search query (full-text search)
  const filteredNotes = useMemo(
    () =>
      searchQuery.trim()
        ? notes.filter((n) => {
            const query = searchQuery.toLowerCase();
            const plainText = extractPlainText(n.content).toLowerCase();
            return (
              (n.title || "").toLowerCase().includes(query) ||
              (n.preview || "").toLowerCase().includes(query) ||
              plainText.includes(query)
            );
          })
        : notes,
    [notes, searchQuery, extractPlainText]
  );

  const groups = useMemo(() => groupNotes(filteredNotes), [filteredNotes]);

  // Close context menu on outside click or Escape
  const closeMenu = useCallback(() => setContextMenu(null), []);

  useEffect(() => {
    if (!contextMenu) return;

    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };

    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [contextMenu, closeMenu]);

  const handleContextMenu = (e: React.MouseEvent, noteId: number) => {
    e.preventDefault();
    setContextMenu({ noteId, x: e.clientX, y: e.clientY });
  };

  // Sidebar resize
  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizing.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing.current) return;
      const newWidth = Math.min(Math.max(e.clientX, 200), 500);
      setSidebarWidth(newWidth);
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

  const contextNote = contextMenu
    ? notes.find((n) => n.id === contextMenu.noteId)
    : null;

  return (
    <aside className="sidebar" style={{ width: sidebarWidth }}>
      {/* Resize handle */}
      <div className="sidebar-resize-handle" onMouseDown={startResize} />
      {/* Titlebar drag region with compose button */}
      <div
        className="titlebar sidebar-titlebar"
        data-tauri-drag-region
        style={{ paddingLeft: "var(--traffic-light-padding)" }}
      />

      {/* Header with search and action buttons */}
      <div className="sidebar-header">
        <div className="sidebar-search-wrapper">
          <Search size={14} className="sidebar-search-icon" />
          <input
            className="sidebar-search"
            type="text"
            placeholder="Search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <button
          className="settings-btn"
          onClick={() => setShowImport(true)}
          title="Import Notes"
        >
          <Upload size={16} />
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
          onClick={createNote}
          title="New Note (⌘N)"
        >
          <SquarePen size={18} />
        </button>
      </div>

      {/* Note count */}
      <div className="note-count">
        {isRecording && <div className="recording-indicator" title="Recording in progress" />}
        {filteredNotes.length} {filteredNotes.length === 1 ? "Note" : "Notes"}
      </div>

      {/* Note list */}
      <div className="note-list">
        {groups.map((group) => (
          <div key={group.label} className="note-group">
            <div className="note-list-header">{group.label}</div>
            {group.notes.map((note) => (
              <div
                key={note.id}
                className={`note-list-item ${note.id === activeNoteId ? "selected" : ""}`}
                onClick={() => selectNote(note.id)}
                onContextMenu={(e) => handleContextMenu(e, note.id)}
              >
                <div className="note-title">
                  {note.is_pinned ? <Pin size={12} className="pin-icon" /> : null}
                  {note.title || "New Note"}
                </div>
                <div className="note-subtitle">
                  <span className="note-date">
                    {formatNoteDate(note.updated_at)}
                  </span>
                  <span className="note-subtitle-preview">
                    {note.preview || "No additional text"}
                  </span>
                </div>
                <div className="note-preview-line">
                  {note.preview
                    ? note.preview.slice((note.title || "").length).trim() ||
                      "No additional text"
                    : "No additional text"}
                </div>
              </div>
            ))}
          </div>
        ))}

        {filteredNotes.length === 0 && (
          <div style={{ padding: "20px 16px", textAlign: "center" }}>
            <span style={{ color: "var(--sidebar-text-secondary)", fontSize: 13 }}>
              {searchQuery ? "No matching notes" : "No notes yet"}
            </span>
          </div>
        )}
      </div>

      {/* Context menu */}
      {contextMenu && contextNote && (
        <div
          ref={menuRef}
          className="context-menu"
          style={{ top: contextMenu.y, left: contextMenu.x }}
        >
          <button
            className="context-menu-item"
            onClick={() => {
              togglePin(contextMenu.noteId);
              closeMenu();
            }}
          >
            {contextNote.is_pinned ? "Unpin Note" : "Pin Note"}
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              duplicateNote(contextMenu.noteId);
              closeMenu();
            }}
          >
            Duplicate Note
          </button>
          <div className="context-menu-separator" />
          <button
            className="context-menu-item danger"
            onClick={() => {
              deleteNote(contextMenu.noteId);
              closeMenu();
            }}
          >
            Delete Note
          </button>
        </div>
      )}

      {/* Settings modal */}
      {showSettings && (
        <Suspense fallback={null}>
          <Settings onClose={() => setShowSettings(false)} />
        </Suspense>
      )}

      {/* Import modal */}
      {showImport && (
        <Suspense fallback={null}>
          <ImportModal onClose={() => setShowImport(false)} />
        </Suspense>
      )}
    </aside>
  );
}
