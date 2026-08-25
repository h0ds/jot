export interface MailMessage {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
  bodyHtml: string | null;
  bodyText: string | null;
  labelIds: string[];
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
  | { kind: "new" }
  | { kind: "reply"; messageId: string };
