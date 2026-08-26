import type { MailMessage } from "./types";
import { extractDisplayName } from "./gmail/client";

export interface MailThread {
  id: string;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
  messageCount: number;
  fromLabel: string;
  latest: MailMessage;
  messages: MailMessage[];
}

export function sortByDateAsc(messages: MailMessage[]): MailMessage[] {
  return [...messages].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
}

export function collateThreads(messages: MailMessage[]): MailThread[] {
  const buckets = new Map<string, MailMessage[]>();
  for (const message of messages) {
    const key = message.threadId || message.id;
    const list = buckets.get(key);
    if (list) list.push(message);
    else buckets.set(key, [message]);
  }

  const threads: MailThread[] = [];
  for (const [id, raw] of buckets) {
    const ordered = sortByDateAsc(raw);
    const latest = ordered[ordered.length - 1];
    const names: string[] = [];
    const seen = new Set<string>();
    for (const message of ordered) {
      const name = extractDisplayName(message.from) || message.from;
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    threads.push({
      id,
      subject: latest.subject,
      snippet: latest.snippet,
      date: latest.date,
      unread: ordered.some((m) => m.unread),
      messageCount: ordered.length,
      fromLabel:
        names.length > 3
          ? `${names.slice(0, 2).join(", ")} +${names.length - 2}`
          : names.join(", ") || latest.from,
      latest,
      messages: ordered,
    });
  }

  threads.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  return threads;
}
