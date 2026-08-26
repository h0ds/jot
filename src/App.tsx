import { useEffect, useState } from "react";
import Sidebar from "./components/Sidebar";
import MessageView from "./components/MessageView";
import { useMailStore } from "./store/useMailStore";
import { useSettingsStore } from "./store/useSettingsStore";
import { maybeHandleWebOAuthRedirect } from "./lib/gmail/connect";
import { ensureNotifyPermission } from "./lib/notify";
import { gmailThreadUrl, openExternal } from "./lib/open";
import { parseMailHref } from "./lib/mailHtml";

const POLL_MS = 60_000;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.isContentEditable
  );
}

const SHORTCUTS = [
  ["Ctrl+N", "Compose"],
  ["Ctrl+R", "Refresh"],
  ["/", "Search"],
  ["Enter", "Search Gmail"],
  ["J / K", "Next / previous"],
  ["R", "Reply"],
  ["A", "Reply all"],
  ["F", "Forward"],
  ["E", "Archive"],
  ["Del", "Delete"],
  ["U", "Mark unread"],
  ["O", "Open in Gmail"],
  ["?", "Shortcuts"],
];

export default function App() {
  const init = useMailStore((s) => s.init);
  const isLoading = useMailStore((s) => s.isLoading);
  const openCompose = useMailStore((s) => s.openCompose);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const tokens = useSettingsStore((s) => s.tokens);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const boot = async () => {
      await loadSettings();
      await maybeHandleWebOAuthRedirect();
      await init();
      void ensureNotifyPermission();
    };
    void boot();
  }, [init, loadSettings]);

  useEffect(() => {
    if (!tokens || isLoading) return;
    void useMailStore.getState().refreshInbox();
    const timer = window.setInterval(() => {
      void useMailStore.getState().refreshInbox({ notify: true });
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [tokens, isLoading]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; href?: string } | null;
      if (!data || data.type !== "jot-link" || typeof data.href !== "string") {
        return;
      }
      const parsed = parseMailHref(data.href);
      if (parsed.kind === "mail") {
        useMailStore.getState().openCompose({
          to: parsed.to,
          subject: parsed.subject,
          body: parsed.body,
        });
        return;
      }
      if (parsed.kind === "url") void openExternal(parsed.url);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      const typing = isTypingTarget(e.target);
      const mail = useMailStore.getState();
      const signedIn = Boolean(useSettingsStore.getState().tokens);
      const composing = mail.composeMode.kind !== "closed";

      if (e.key === "Escape") {
        if (showHelp) {
          e.preventDefault();
          setShowHelp(false);
          return;
        }
        if (composing) {
          e.preventDefault();
          mail.closeCompose();
        }
        return;
      }

      if (e.key === "?" && !typing) {
        e.preventDefault();
        setShowHelp((open) => !open);
        return;
      }

      if (showHelp) return;

      if (meta && e.key === "n") {
        e.preventDefault();
        if (signedIn) openCompose();
        return;
      }
      if (meta && e.key.toLowerCase() === "r" && !typing) {
        e.preventDefault();
        void mail.refreshInbox({ notify: false });
        return;
      }
      if (e.key === "/" && !typing && !composing) {
        e.preventDefault();
        const search = document.querySelector<HTMLInputElement>(".sidebar-search");
        search?.focus();
        search?.select();
        return;
      }

      if (typing || !signedIn || composing) return;

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        void mail.selectAdjacent(1);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        void mail.selectAdjacent(-1);
      } else if (e.key === "e") {
        e.preventDefault();
        void mail.archiveMessage();
      } else if (e.key === "Delete" || e.key === "#") {
        e.preventDefault();
        void mail.trashMessage();
      } else if (e.key === "u") {
        e.preventDefault();
        void mail.markUnread();
      } else if (e.key === "r" && !meta) {
        e.preventDefault();
        mail.openReply();
      } else if (e.key === "a") {
        e.preventDefault();
        mail.openReplyAll();
      } else if (e.key === "f") {
        e.preventDefault();
        mail.openForward();
      } else if (e.key === "o") {
        e.preventDefault();
        const threadId = mail.activeThreadId ?? mail.activeMessage?.threadId;
        if (threadId) void openExternal(gmailThreadUrl(threadId));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openCompose, showHelp]);

  if (isLoading) {
    return (
      <div className="app-container">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            height: "100%",
            color: "var(--editor-text-secondary)",
          }}
        >
          Loading…
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <div className="app-body">
        <Sidebar />
        <MessageView />
      </div>
      {showHelp && (
        <div className="shortcuts-overlay" onClick={() => setShowHelp(false)}>
          <div
            className="shortcuts-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Keyboard shortcuts"
          >
            <h2>Shortcuts</h2>
            <dl>
              {SHORTCUTS.map(([key, label]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
