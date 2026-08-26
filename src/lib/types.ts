export interface MailAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface MailMessage {
  id: string;
  threadId: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
  bodyHtml: string | null;
  bodyText: string | null;
  labelIds: string[];
  attachments: MailAttachment[];
}

export interface ComposeDraft {
  to: string;
  subject: string;
  body: string;
  threadId: string | null;
  inReplyTo: string | null;
  references: string | null;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string | null;
}

export interface PendingPkce {
  codeVerifier: string;
  state: string;
  redirectUri: string;
}

export type ComposeMode =
  | { kind: "closed" }
  | { kind: "new"; to?: string; subject?: string; body?: string }
  | { kind: "reply"; messageId: string }
  | { kind: "replyAll"; messageId: string }
  | { kind: "forward"; messageId: string };
