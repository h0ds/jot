/** Build a RFC 2822 message and base64url-encode it for Gmail API send. */
export function encodeRawMessage(args: {
  to: string;
  from: string;
  subject: string;
  body: string;
  cc?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
}): string {
  const lines = [
    `To: ${args.to}`,
    `From: ${args.from}`,
    `Subject: ${encodeSubject(args.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
  ];
  if (args.cc?.trim()) {
    lines.splice(2, 0, `Cc: ${args.cc.trim()}`);
  }
  if (args.inReplyTo) {
    lines.push(`In-Reply-To: ${args.inReplyTo}`);
  }
  if (args.references) {
    lines.push(`References: ${args.references}`);
  }
  lines.push("", args.body.replace(/\r?\n/g, "\r\n"));

  const raw = lines.join("\r\n");
  const bytes = new TextEncoder().encode(raw);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeSubject(subject: string): string {
  if (/^[\x20-\x7E]*$/.test(subject)) return subject;
  const bytes = new TextEncoder().encode(subject);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}
