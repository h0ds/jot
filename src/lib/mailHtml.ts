const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export type MailHref =
  | { kind: "mail"; to: string; subject?: string; body?: string }
  | { kind: "url"; url: string }
  | { kind: "ignore" };

export function parseMailHref(raw: string): MailHref {
  const href = raw.trim();
  if (!href || href.startsWith("#") || href.startsWith("cid:")) {
    return { kind: "ignore" };
  }
  if (/^(javascript|data|file|blob):/i.test(href)) {
    return { kind: "ignore" };
  }

  if (/^mailto:/i.test(href)) {
    try {
      const parsed = new URL(href);
      const to = decodeURIComponent(parsed.pathname).trim();
      if (!to) return { kind: "ignore" };
      const subject = parsed.searchParams.get("subject") ?? undefined;
      const body = parsed.searchParams.get("body") ?? undefined;
      return { kind: "mail", to, subject, body };
    } catch {
      const to = href.replace(/^mailto:/i, "").split("?")[0].trim();
      if (!to) return { kind: "ignore" };
      return { kind: "mail", to };
    }
  }

  const bare = href.replace(/^<|>$/g, "").trim();
  if (EMAIL_RE.test(bare)) {
    return { kind: "mail", to: bare };
  }

  if (/^https?:\/\//i.test(href)) {
    return { kind: "url", url: href };
  }
  if (href.startsWith("//")) {
    return { kind: "url", url: `https:${href}` };
  }
  if (/^www\./i.test(href)) {
    return { kind: "url", url: `https://${href}` };
  }
  return { kind: "ignore" };
}

function wrapQuotes(doc: Document): void {
  const candidates = [
    ...doc.querySelectorAll("div.gmail_quote, blockquote.gmail_quote, .yahoo_quoted"),
    ...[...doc.querySelectorAll("blockquote")].filter(
      (el) => !el.closest(".gmail_quote, .jot-quote, .yahoo_quoted")
    ),
  ];
  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest(".jot-quote")) continue;
    const wrap = doc.createElement("details");
    wrap.className = "jot-quote";
    const summary = doc.createElement("summary");
    summary.textContent = "Quoted text";
    el.replaceWith(wrap);
    wrap.append(summary, el);
  }
}

function stripUnsafe(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc
    .querySelectorAll("script, iframe, object, embed, form, meta, base, link")
    .forEach((el) => el.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of [...el.attributes]) {
      if (attr.name.startsWith("on")) el.removeAttribute(attr.name);
    }
    if (el.tagName === "A") {
      const href = el.getAttribute("href") || "";
      if (/^(javascript|data):/i.test(href)) el.removeAttribute("href");
    }
  });
  wrapQuotes(doc);
  return doc.body.innerHTML;
}

function foldPlainQuotes(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let split = -1;
  for (let i = 0; i < lines.length; i++) {
    if (
      /^>+/.test(lines[i]) ||
      /^On .+wrote:\s*$/i.test(lines[i]) ||
      /^-----Original Message-----/i.test(lines[i])
    ) {
      split = i;
      break;
    }
  }
  if (split <= 0) {
    return `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(text)}</pre>`;
  }
  const visible = lines.slice(0, split).join("\n").trimEnd();
  const quoted = lines.slice(split).join("\n");
  return `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(visible)}</pre>
<details class="jot-quote"><summary>Quoted text</summary>
<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(quoted)}</pre>
</details>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const INTERCEPTOR = `<script>
document.addEventListener("click", function (e) {
  var node = e.target;
  var a = node && node.closest ? node.closest("a") : null;
  if (!a) return;
  var href = a.getAttribute("href");
  if (!href || href.charAt(0) === "#") return;
  e.preventDefault();
  e.stopPropagation();
  parent.postMessage({ type: "jot-link", href: href }, "*");
}, true);
</script>`;

export function buildMailSrcDoc(html: string): string {
  const safe = stripUnsafe(html);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; padding: 16px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 14px; line-height: 1.5; color: #1d1d1f; word-wrap: break-word; }
    img { max-width: 100%; height: auto; }
    a { color: #007aff; cursor: pointer; }
    pre, code { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    details.jot-quote { margin-top: 12px; color: #86868b; font-size: 13px; }
    details.jot-quote summary { cursor: pointer; color: #8e8e93; user-select: none; }
    details.jot-quote[open] summary { margin-bottom: 8px; }
  </style></head><body>${safe}${INTERCEPTOR}</body></html>`;
}

export function buildPlainSrcDoc(text: string): string {
  return buildMailSrcDoc(foldPlainQuotes(text));
}
