import Database from "@tauri-apps/plugin-sql";
import { isTauri } from "./platform";
import type { MailMessage } from "./types";

let db: Database | null = null;
const memoryCache = new Map<string, MailMessage>();

async function getDb(): Promise<Database | null> {
  if (!isTauri()) return null;
  if (!db) {
    db = await Database.load("sqlite:letter.db");
  }
  return db;
}

export async function initSchema(): Promise<void> {
  const conn = await getDb();
  if (!conn) return;
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS messages (
      id          TEXT PRIMARY KEY,
      thread_id   TEXT NOT NULL,
      from_addr   TEXT NOT NULL DEFAULT '',
      to_addr     TEXT NOT NULL DEFAULT '',
      subject     TEXT NOT NULL DEFAULT '',
      snippet     TEXT NOT NULL DEFAULT '',
      date        TEXT NOT NULL DEFAULT '',
      unread      INTEGER NOT NULL DEFAULT 0,
      body_html   TEXT,
      body_text   TEXT,
      label_ids   TEXT NOT NULL DEFAULT '[]',
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  await conn.execute(`
    CREATE INDEX IF NOT EXISTS idx_messages_date ON messages(date DESC)
  `);
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS sync_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      history_id TEXT
    )
  `);
}

function rowToMessage(row: {
  id: string;
  thread_id: string;
  from_addr: string;
  to_addr: string;
  subject: string;
  snippet: string;
  date: string;
  unread: number;
  body_html: string | null;
  body_text: string | null;
  label_ids: string;
}): MailMessage {
  let labelIds: string[] = [];
  try {
    labelIds = JSON.parse(row.label_ids) as string[];
  } catch {
    labelIds = [];
  }
  return {
    id: row.id,
    threadId: row.thread_id,
    from: row.from_addr,
    to: row.to_addr,
    subject: row.subject,
    snippet: row.snippet,
    date: row.date,
    unread: row.unread === 1,
    bodyHtml: row.body_html,
    bodyText: row.body_text,
    labelIds,
    cc: "",
    attachments: [],
  };
}

export async function getCachedMessages(): Promise<MailMessage[]> {
  const conn = await getDb();
  if (!conn) {
    return Array.from(memoryCache.values()).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }
  const rows = await conn.select<
    {
      id: string;
      thread_id: string;
      from_addr: string;
      to_addr: string;
      subject: string;
      snippet: string;
      date: string;
      unread: number;
      body_html: string | null;
      body_text: string | null;
      label_ids: string;
    }[]
  >("SELECT * FROM messages ORDER BY date DESC LIMIT 100");
  return rows.map(rowToMessage);
}

export async function upsertMessages(messages: MailMessage[]): Promise<void> {
  const conn = await getDb();
  if (!conn) {
    for (const m of messages) {
      const existing = memoryCache.get(m.id);
      memoryCache.set(m.id, {
        ...m,
        bodyHtml: m.bodyHtml ?? existing?.bodyHtml ?? null,
        bodyText: m.bodyText ?? existing?.bodyText ?? null,
        attachments: m.attachments.length
          ? m.attachments
          : (existing?.attachments ?? []),
        cc: m.cc || existing?.cc || "",
      });
    }
    return;
  }

  for (const m of messages) {
    await conn.execute(
      `INSERT INTO messages (id, thread_id, from_addr, to_addr, subject, snippet, date, unread, body_html, body_text, label_ids, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         thread_id = excluded.thread_id,
         from_addr = excluded.from_addr,
         to_addr = excluded.to_addr,
         subject = excluded.subject,
         snippet = excluded.snippet,
         date = excluded.date,
         unread = excluded.unread,
         body_html = COALESCE(excluded.body_html, messages.body_html),
         body_text = COALESCE(excluded.body_text, messages.body_text),
         label_ids = excluded.label_ids,
         updated_at = datetime('now')`,
      [
        m.id,
        m.threadId,
        m.from,
        m.to,
        m.subject,
        m.snippet,
        m.date,
        m.unread ? 1 : 0,
        m.bodyHtml,
        m.bodyText,
        JSON.stringify(m.labelIds),
      ]
    );
  }
}

export async function updateCachedBody(
  id: string,
  bodyHtml: string | null,
  bodyText: string | null
): Promise<void> {
  const conn = await getDb();
  if (!conn) {
    const existing = memoryCache.get(id);
    if (existing) {
      memoryCache.set(id, { ...existing, bodyHtml, bodyText });
    }
    return;
  }
  await conn.execute(
    `UPDATE messages SET body_html = $1, body_text = $2, updated_at = datetime('now') WHERE id = $3`,
    [bodyHtml, bodyText, id]
  );
}

export async function markCachedRead(id: string): Promise<void> {
  const conn = await getDb();
  if (!conn) {
    const existing = memoryCache.get(id);
    if (existing) memoryCache.set(id, { ...existing, unread: false });
    return;
  }
  await conn.execute(`UPDATE messages SET unread = 0 WHERE id = $1`, [id]);
}

export async function markCachedUnread(id: string): Promise<void> {
  const conn = await getDb();
  if (!conn) {
    const existing = memoryCache.get(id);
    if (existing) memoryCache.set(id, { ...existing, unread: true });
    return;
  }
  await conn.execute(`UPDATE messages SET unread = 1 WHERE id = $1`, [id]);
}

export async function deleteCachedMessage(id: string): Promise<void> {
  memoryCache.delete(id);
  const conn = await getDb();
  if (!conn) return;
  await conn.execute("DELETE FROM messages WHERE id = $1", [id]);
}

export async function pruneCachedMessages(keepIds: string[]): Promise<void> {
  const keep = new Set(keepIds);
  for (const id of [...memoryCache.keys()]) {
    if (!keep.has(id)) memoryCache.delete(id);
  }
  const conn = await getDb();
  if (!conn) return;
  if (keepIds.length === 0) {
    await conn.execute("DELETE FROM messages");
    return;
  }
  const placeholders = keepIds.map((_, i) => `$${i + 1}`).join(",");
  await conn.execute(
    `DELETE FROM messages WHERE id NOT IN (${placeholders})`,
    keepIds
  );
}

export async function markCachedThreadRead(threadId: string): Promise<void> {
  for (const [id, existing] of memoryCache) {
    if (existing.threadId === threadId) {
      memoryCache.set(id, { ...existing, unread: false });
    }
  }
  const conn = await getDb();
  if (!conn) return;
  await conn.execute(`UPDATE messages SET unread = 0 WHERE thread_id = $1`, [
    threadId,
  ]);
}

export async function markCachedThreadUnread(threadId: string): Promise<void> {
  for (const [id, existing] of memoryCache) {
    if (existing.threadId === threadId) {
      memoryCache.set(id, { ...existing, unread: true });
    }
  }
  const conn = await getDb();
  if (!conn) return;
  await conn.execute(`UPDATE messages SET unread = 1 WHERE thread_id = $1`, [
    threadId,
  ]);
}

export async function deleteCachedThread(threadId: string): Promise<void> {
  for (const [id, existing] of [...memoryCache.entries()]) {
    if (existing.threadId === threadId) memoryCache.delete(id);
  }
  const conn = await getDb();
  if (!conn) return;
  await conn.execute("DELETE FROM messages WHERE thread_id = $1", [threadId]);
}

export async function getHistoryId(): Promise<string | null> {
  const conn = await getDb();
  if (!conn) return null;
  const rows = await conn.select<{ history_id: string | null }[]>(
    "SELECT history_id FROM sync_state WHERE id = 1"
  );
  return rows[0]?.history_id ?? null;
}

export async function setHistoryId(historyId: string): Promise<void> {
  const conn = await getDb();
  if (!conn) return;
  await conn.execute(
    `INSERT INTO sync_state (id, history_id) VALUES (1, $1)
     ON CONFLICT(id) DO UPDATE SET history_id = excluded.history_id`,
    [historyId]
  );
}

export async function clearMessageCache(): Promise<void> {
  memoryCache.clear();
  const conn = await getDb();
  if (!conn) return;
  await conn.execute("DELETE FROM messages");
  await conn.execute("DELETE FROM sync_state");
}
