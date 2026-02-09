import Database from "@tauri-apps/plugin-sql";
import type { Note } from "./types";

let db: Database | null = null;

async function getDb(): Promise<Database> {
  if (!db) {
    db = await Database.load("sqlite:jot.db");
  }
  return db;
}

/** Create the notes table if it doesn't exist. */
export async function initSchema(): Promise<void> {
  const conn = await getDb();
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS notes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      title       TEXT NOT NULL DEFAULT '',
      content     TEXT NOT NULL DEFAULT '',
      preview     TEXT NOT NULL DEFAULT '',
      is_pinned   INTEGER NOT NULL DEFAULT 0,
      audio_path  TEXT,
      chat_history TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  // Migration: add is_pinned column if it doesn't exist (for existing DBs)
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0");
  } catch {
    // Column already exists — ignore
  }
  // Migration: add audio_path column if it doesn't exist
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN audio_path TEXT");
  } catch {
    // Column already exists — ignore
  }
  // Migration: add chat_history column if it doesn't exist
  try {
    await conn.execute("ALTER TABLE notes ADD COLUMN chat_history TEXT");
  } catch {
    // Column already exists — ignore
  }
  
  // Create chat_sessions table for storing multiple chat histories per note
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS chat_sessions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id     INTEGER NOT NULL,
      title       TEXT NOT NULL DEFAULT 'Untitled Chat',
      messages    TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
    )
  `);
}

/** Return all notes, pinned first, then most recently updated. */
export async function getAllNotes(): Promise<Note[]> {
  const conn = await getDb();
  return conn.select<Note[]>(
    "SELECT * FROM notes ORDER BY is_pinned DESC, updated_at DESC"
  );
}

/** Create a new blank note and return it. */
export async function createNote(): Promise<Note> {
  const conn = await getDb();
  const now = new Date().toISOString();
  const result = await conn.execute(
    "INSERT INTO notes (title, content, preview, created_at, updated_at) VALUES ('', '', '', $1, $2)",
    [now, now]
  );
  const id = result.lastInsertId;
  const rows = await conn.select<Note[]>(
    "SELECT * FROM notes WHERE id = $1",
    [id]
  );
  return rows[0];
}

/** Update a note's title, content, and preview. */
export async function updateNote(
  id: number,
  title: string,
  content: string,
  preview: string
): Promise<void> {
  const conn = await getDb();
  const now = new Date().toISOString();
  await conn.execute(
    `UPDATE notes
       SET title = $1, content = $2, preview = $3, updated_at = $4
     WHERE id = $5`,
    [title, content, preview, now, id]
  );
}

/** Update a note's audio path. */
export async function updateNoteAudio(
  id: number,
  audioPath: string | null
): Promise<void> {
  const conn = await getDb();
  await conn.execute(
    `UPDATE notes SET audio_path = $1 WHERE id = $2`,
    [audioPath, id]
  );
}

/** Update a note's chat history. */
export async function updateNoteChatHistory(
  id: number,
  chatHistory: string | null
): Promise<void> {
  const conn = await getDb();
  await conn.execute(
    `UPDATE notes SET chat_history = $1 WHERE id = $2`,
    [chatHistory, id]
  );
}

/** Permanently delete a note. */
export async function deleteNote(id: number): Promise<void> {
  const conn = await getDb();
  await conn.execute("DELETE FROM notes WHERE id = $1", [id]);
}

/** Toggle a note's pinned state. Returns the new is_pinned value. */
export async function togglePin(id: number): Promise<number> {
  const conn = await getDb();
  await conn.execute(
    "UPDATE notes SET is_pinned = CASE WHEN is_pinned = 1 THEN 0 ELSE 1 END WHERE id = $1",
    [id]
  );
  const rows = await conn.select<{ is_pinned: number }[]>(
    "SELECT is_pinned FROM notes WHERE id = $1",
    [id]
  );
  return rows[0].is_pinned;
}

/** Chat session interface */
export interface ChatSession {
  id: number;
  note_id: number;
  title: string;
  messages: string;
  created_at: string;
}

/** Save a new chat session */
export async function saveChatSession(
  noteId: number,
  title: string,
  messages: string
): Promise<number> {
  const conn = await getDb();
  const result = await conn.execute(
    `INSERT INTO chat_sessions (note_id, title, messages) VALUES ($1, $2, $3)`,
    [noteId, title, messages]
  );
  return result.lastInsertId ?? 0;
}

/** Get all chat sessions for a note */
export async function getChatSessions(noteId: number): Promise<ChatSession[]> {
  const conn = await getDb();
  const rows = await conn.select<ChatSession[]>(
    `SELECT * FROM chat_sessions WHERE note_id = $1 ORDER BY created_at DESC`,
    [noteId]
  );
  return rows;
}

/** Delete a chat session */
export async function deleteChatSession(id: number): Promise<void> {
  const conn = await getDb();
  await conn.execute("DELETE FROM chat_sessions WHERE id = $1", [id]);
}


/** Duplicate a note. Returns the new note. */
export async function duplicateNote(id: number): Promise<Note> {
  const conn = await getDb();
  const now = new Date().toISOString();
  const result = await conn.execute(
    `INSERT INTO notes (title, content, preview, is_pinned, created_at, updated_at)
     SELECT title, content, preview, 0, $1, $2 FROM notes WHERE id = $3`,
    [now, now, id]
  );
  const newId = result.lastInsertId;
  const rows = await conn.select<Note[]>(
    "SELECT * FROM notes WHERE id = $1",
    [newId]
  );
  return rows[0];
}
