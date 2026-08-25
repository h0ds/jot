import { useMemo } from "react";
import { format } from "date-fns";
import { Reply, Loader2 } from "lucide-react";
import { useMailStore } from "../store/useMailStore";
import { useSettingsStore } from "../store/useSettingsStore";
import Compose from "./Compose";

function buildSrcDoc(html: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>
    html, body { margin: 0; padding: 16px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 14px; line-height: 1.5; color: #1d1d1f; word-wrap: break-word; }
    img { max-width: 100%; height: auto; }
    a { color: #007aff; }
    pre, code { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  </style></head><body>${html}</body></html>`;
}

export default function MessageView() {
  const activeMessage = useMailStore((s) => s.activeMessage);
  const activeMessageId = useMailStore((s) => s.activeMessageId);
  const isLoadingBody = useMailStore((s) => s.isLoadingBody);
  const composeMode = useMailStore((s) => s.composeMode);
  const openReply = useMailStore((s) => s.openReply);
  const error = useMailStore((s) => s.error);
  const tokens = useSettingsStore((s) => s.tokens);

  const srcDoc = useMemo(() => {
    if (!activeMessage) return "";
    if (activeMessage.bodyHtml) return buildSrcDoc(activeMessage.bodyHtml);
    const text = activeMessage.bodyText || activeMessage.snippet || "";
    const escaped = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    return buildSrcDoc(`<pre style="white-space:pre-wrap;font-family:inherit">${escaped}</pre>`);
  }, [activeMessage]);

  if (composeMode.kind !== "closed") {
    return <Compose />;
  }

  if (!tokens) {
    return (
      <div className="editor-area mail-empty">
        <div className="mail-empty-card">
          <h1>Letter</h1>
          <p>Connect your Gmail account in Settings to read and send mail.</p>
        </div>
      </div>
    );
  }

  if (!activeMessageId) {
    return (
      <div className="editor-area mail-empty">
        <div className="mail-empty-card">
          <h1>Inbox</h1>
          <p>Select a message, or compose a new one.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-area">
      <div className="editor-titlebar mail-titlebar" data-tauri-drag-region>
        <div className="mail-titlebar-actions">
          <button
            className="mail-action-btn"
            onClick={() => activeMessageId && openReply(activeMessageId)}
            disabled={!activeMessage}
            title="Reply"
          >
            <Reply size={16} />
            Reply
          </button>
        </div>
      </div>

      {error && <div className="mail-banner error">{error}</div>}

      {isLoadingBody && !activeMessage ? (
        <div className="mail-loading">
          <Loader2 className="spin" size={20} />
          Loading message…
        </div>
      ) : activeMessage ? (
        <div className="mail-reader">
          <header className="mail-headers">
            <h1 className="mail-subject">{activeMessage.subject}</h1>
            <div className="mail-meta">
              <div>
                <span className="mail-meta-label">From</span>
                <span>{activeMessage.from}</span>
              </div>
              <div>
                <span className="mail-meta-label">To</span>
                <span>{activeMessage.to}</span>
              </div>
              <div>
                <span className="mail-meta-label">Date</span>
                <span>
                  {format(new Date(activeMessage.date), "MMM d, yyyy · h:mm a")}
                </span>
              </div>
            </div>
          </header>
          <iframe
            className="mail-iframe"
            title="Email body"
            sandbox=""
            srcDoc={srcDoc}
          />
        </div>
      ) : null}
    </div>
  );
}
