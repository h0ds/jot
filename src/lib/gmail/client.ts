import type { MailMessage } from "../types";
import { encodeRawMessage } from "./mime";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

interface GmailListResponse {
  messages?: { id: string; threadId: string }[];
  nextPageToken?: string;
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailPayload {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number };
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
    subject: headerValue(headers, "Subject") || "(no subject)",
    snippet: resource.snippet ?? "",
    date: new Date(internalMs).toISOString(),
    unread: labelIds.includes("UNREAD"),
    bodyHtml: findPart(resource.payload, "text/html"),
    bodyText: findPart(resource.payload, "text/plain"),
    labelIds,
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

export async function listInboxMessages(
  accessToken: string,
  maxResults = 50
): Promise<MailMessage[]> {
  const listRes = await gmailFetch(
    accessToken,
    `/messages?labelIds=INBOX&maxResults=${maxResults}`
  );
  if (!listRes.ok) {
    throw new Error(`Failed to list messages: ${await listRes.text()}`);
  }
  const list = (await listRes.json()) as GmailListResponse;
  const refs = list.messages ?? [];
  if (refs.length === 0) return [];

  // Fetch metadata in parallel batches
  const batchSize = 10;
  const messages: MailMessage[] = [];
  for (let i = 0; i < refs.length; i += batchSize) {
    const chunk = refs.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (ref) => {
        const res = await gmailFetch(
          accessToken,
          `/messages/${ref.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`
        );
        if (!res.ok) return null;
        const resource = (await res.json()) as GmailMessageResource;
        return resourceToMessage(resource);
      })
    );
    for (const m of results) {
      if (m) messages.push(m);
    }
  }

  messages.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  return messages;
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
  const res = await gmailFetch(accessToken, `/messages/${id}/modify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
  });
  if (!res.ok) {
    throw new Error(`Failed to mark as read: ${await res.text()}`);
  }
}

export async function sendMessage(args: {
  accessToken: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
}): Promise<void> {
  const raw = encodeRawMessage({
    to: args.to,
    from: args.from,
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
