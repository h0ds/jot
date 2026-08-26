import type { MailAttachment, MailMessage } from "../types";
import { encodeRawMessage } from "./mime";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

interface GmailThreadListResponse {
  threads?: { id: string; snippet?: string; historyId?: string }[];
  nextPageToken?: string;
}

interface GmailThreadResource {
  id: string;
  historyId?: string;
  messages?: GmailMessageResource[];
}

interface GmailHistoryResponse {
  history?: unknown[];
  historyId?: string;
}

interface GmailProfile {
  historyId?: string;
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailPayload {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPayload[];
}

interface GmailMessageResource {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: GmailPayload;
}

function headerValue(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return "";
  const found = headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return found?.value ?? "";
}

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

function findPart(
  payload: GmailPayload | undefined,
  mimeType: string
): string | null {
  if (!payload) return null;
  if (payload.mimeType === mimeType && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts) {
    for (const part of payload.parts) {
      const found = findPart(part, mimeType);
      if (found) return found;
    }
  }
  // Some plain messages put body directly on root with text/plain missing
  if (
    !payload.parts &&
    payload.body?.data &&
    (payload.mimeType === mimeType ||
      (mimeType === "text/plain" && !payload.mimeType?.includes("html")))
  ) {
    return decodeBase64Url(payload.body.data);
  }
  return null;
}

function findAttachments(payload: GmailPayload | undefined): MailAttachment[] {
  if (!payload) return [];
  const found: MailAttachment[] = [];
  const walk = (part: GmailPayload) => {
    const filename = part.filename?.trim();
    const attachmentId = part.body?.attachmentId;
    if (filename && attachmentId) {
      found.push({
        id: attachmentId,
        filename,
        mimeType: part.mimeType || "application/octet-stream",
        size: part.body?.size ?? 0,
      });
    }
    for (const child of part.parts ?? []) walk(child);
  };
  walk(payload);
  return found;
}

function resourceToMessage(resource: GmailMessageResource): MailMessage {
  const headers = resource.payload?.headers;
  const labelIds = resource.labelIds ?? [];
  const internalMs = resource.internalDate
    ? Number(resource.internalDate)
    : Date.now();
  return {
    id: resource.id,
    threadId: resource.threadId,
    from: headerValue(headers, "From"),
    to: headerValue(headers, "To"),
    cc: headerValue(headers, "Cc"),
    subject: headerValue(headers, "Subject") || "(no subject)",
    snippet: resource.snippet ?? "",
    date: new Date(internalMs).toISOString(),
    unread: labelIds.includes("UNREAD"),
    bodyHtml: findPart(resource.payload, "text/html"),
    bodyText: findPart(resource.payload, "text/plain"),
    labelIds,
    attachments: findAttachments(resource.payload),
  };
}

async function gmailFetch(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  return res;
}

async function fetchThreadMessages(
  accessToken: string,
  path: string,
  format: "metadata" | "full"
): Promise<MailMessage[]> {
  const listRes = await gmailFetch(accessToken, path);
  if (!listRes.ok) {
    throw new Error(`Failed to list threads: ${await listRes.text()}`);
  }
  const list = (await listRes.json()) as GmailThreadListResponse;
  const refs = list.threads ?? [];
  if (refs.length === 0) return [];

  const headerQuery =
    format === "metadata"
      ? "&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date"
      : "";
  const batchSize = 8;
  const messages: MailMessage[] = [];
  for (let i = 0; i < refs.length; i += batchSize) {
    const chunk = refs.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (ref) => {
        const res = await gmailFetch(
          accessToken,
          `/threads/${ref.id}?format=${format}${headerQuery}`
        );
        if (!res.ok) return [] as MailMessage[];
        const resource = (await res.json()) as GmailThreadResource;
        return (resource.messages ?? []).map(resourceToMessage);
      })
    );
    for (const thread of results) messages.push(...thread);
  }

  messages.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  return messages;
}

export async function listInboxMessages(
  accessToken: string,
  maxResults = 25
): Promise<MailMessage[]> {
  return fetchThreadMessages(
    accessToken,
    `/threads?labelIds=INBOX&maxResults=${maxResults}`,
    "metadata"
  );
}

export async function searchMessages(
  accessToken: string,
  query: string,
  maxResults = 25
): Promise<MailMessage[]> {
  return fetchThreadMessages(
    accessToken,
    `/threads?q=${encodeURIComponent(query)}&maxResults=${maxResults}`,
    "metadata"
  );
}

export async function getThread(
  accessToken: string,
  threadId: string
): Promise<MailMessage[]> {
  const res = await gmailFetch(accessToken, `/threads/${threadId}?format=full`);
  if (!res.ok) {
    throw new Error(`Failed to load thread: ${await res.text()}`);
  }
  const resource = (await res.json()) as GmailThreadResource;
  const messages = (resource.messages ?? []).map(resourceToMessage);
  messages.sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  return messages.slice(-30);
}

export async function getProfileHistoryId(
  accessToken: string
): Promise<string | null> {
  const res = await gmailFetch(accessToken, "/profile");
  if (!res.ok) return null;
  const profile = (await res.json()) as GmailProfile;
  return profile.historyId ?? null;
}

export async function historyHasChanges(
  accessToken: string,
  startHistoryId: string
): Promise<{ changed: boolean; historyId: string }> {
  const res = await gmailFetch(
    accessToken,
    `/history?startHistoryId=${encodeURIComponent(startHistoryId)}&maxResults=1`
  );
  if (res.status === 404) {
    return { changed: true, historyId: startHistoryId };
  }
  if (!res.ok) {
    return { changed: true, historyId: startHistoryId };
  }
  const data = (await res.json()) as GmailHistoryResponse;
  return {
    changed: Boolean(data.history && data.history.length > 0),
    historyId: data.historyId ?? startHistoryId,
  };
}

export async function getMessage(
  accessToken: string,
  id: string
): Promise<MailMessage> {
  const res = await gmailFetch(accessToken, `/messages/${id}?format=full`);
  if (!res.ok) {
    throw new Error(`Failed to get message: ${await res.text()}`);
  }
  const resource = (await res.json()) as GmailMessageResource;
  return resourceToMessage(resource);
}

export async function markAsRead(
  accessToken: string,
  id: string
): Promise<void> {
  await modifyLabels(accessToken, id, { removeLabelIds: ["UNREAD"] });
}

export async function markAsUnread(
  accessToken: string,
  id: string
): Promise<void> {
  await modifyLabels(accessToken, id, { addLabelIds: ["UNREAD"] });
}

export async function archiveThread(
  accessToken: string,
  threadId: string
): Promise<void> {
  const res = await gmailFetch(accessToken, `/threads/${threadId}/modify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ removeLabelIds: ["INBOX"] }),
  });
  if (!res.ok) {
    throw new Error(`Failed to archive thread: ${await res.text()}`);
  }
}

export async function trashThread(
  accessToken: string,
  threadId: string
): Promise<void> {
  const res = await gmailFetch(accessToken, `/threads/${threadId}/trash`, {
    method: "POST",
  });
  if (!res.ok) {
    throw new Error(`Failed to delete thread: ${await res.text()}`);
  }
}

export async function markThreadRead(
  accessToken: string,
  threadId: string
): Promise<void> {
  const res = await gmailFetch(accessToken, `/threads/${threadId}/modify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
  });
  if (!res.ok) {
    throw new Error(`Failed to mark thread read: ${await res.text()}`);
  }
}

export async function markThreadUnread(
  accessToken: string,
  threadId: string
): Promise<void> {
  const res = await gmailFetch(accessToken, `/threads/${threadId}/modify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ addLabelIds: ["UNREAD"] }),
  });
  if (!res.ok) {
    throw new Error(`Failed to mark thread unread: ${await res.text()}`);
  }
}

async function modifyLabels(
  accessToken: string,
  id: string,
  body: { addLabelIds?: string[]; removeLabelIds?: string[] }
): Promise<void> {
  const res = await gmailFetch(accessToken, `/messages/${id}/modify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Failed to update message: ${await res.text()}`);
  }
}

export async function sendMessage(args: {
  accessToken: string;
  from: string;
  to: string;
  cc?: string;
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
}): Promise<void> {
  const raw = encodeRawMessage({
    to: args.to,
    from: args.from,
    cc: args.cc,
    subject: args.subject,
    body: args.body,
    inReplyTo: args.inReplyTo,
    references: args.references,
  });
  const payload: { raw: string; threadId?: string } = { raw };
  if (args.threadId) payload.threadId = args.threadId;

  const res = await gmailFetch(args.accessToken, "/messages/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Failed to send message: ${await res.text()}`);
  }
}

export async function downloadAttachment(args: {
  accessToken: string;
  messageId: string;
  attachmentId: string;
}): Promise<Uint8Array> {
  const res = await gmailFetch(
    args.accessToken,
    `/messages/${args.messageId}/attachments/${args.attachmentId}`
  );
  if (!res.ok) {
    throw new Error(`Failed to download attachment: ${await res.text()}`);
  }
  const json = (await res.json()) as { data?: string };
  if (!json.data) throw new Error("Attachment was empty");
  const normalized = json.data.replace(/-/g, "+").replace(/_/g, "/");
  const pad =
    normalized.length % 4 === 0
      ? ""
      : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function extractDisplayName(from: string): string {
  const match = from.match(/^"?([^"<]+)"?\s*</);
  if (match) return match[1].trim();
  return from.split("@")[0] || from;
}

export function extractEmail(from: string): string {
  const match = from.match(/<([^>]+)>/);
  if (match) return match[1].trim();
  return from.trim();
}

export function splitAddresses(header: string): string[] {
  if (!header.trim()) return [];
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const ch of header) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function uniqueEmails(addresses: string[], except?: string | null): string[] {
  const skip = except?.trim().toLowerCase() ?? "";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const address of addresses) {
    const email = extractEmail(address).toLowerCase();
    if (!email || email === skip || seen.has(email)) continue;
    seen.add(email);
    out.push(extractEmail(address));
  }
  return out;
}

export function quotePlain(message: MailMessage): string {
  const text = (message.bodyText || message.snippet || "").trim();
  const quoted = text
    ? text
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join("\n")
    : "> ";
  return `\n\nOn ${message.date.slice(0, 10)}, ${message.from} wrote:\n${quoted}`;
}
