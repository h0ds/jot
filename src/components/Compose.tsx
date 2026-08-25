import { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useMailStore } from "../store/useMailStore";
import { extractEmail } from "../lib/gmail/client";

export default function Compose() {
  const composeMode = useMailStore((s) => s.composeMode);
  const activeMessage = useMailStore((s) => s.activeMessage);
  const messages = useMailStore((s) => s.messages);
  const closeCompose = useMailStore((s) => s.closeCompose);
  const isSending = useMailStore((s) => s.isSending);
  const error = useMailStore((s) => s.error);

  const replySource = useMemo(() => {
    if (composeMode.kind !== "reply") return null;
    return (
      messages.find((m) => m.id === composeMode.messageId) ??
      (activeMessage?.id === composeMode.messageId ? activeMessage : null)
    );
  }, [composeMode, messages, activeMessage]);

  const composeKey =
    composeMode.kind === "reply"
      ? `reply:${composeMode.messageId}`
      : "new";

  const initial = useMemo(() => {
    if (composeMode.kind === "reply" && replySource) {
      return {
        to: extractEmail(replySource.from),
        subject: /^re:/i.test(replySource.subject)
          ? replySource.subject
          : `Re: ${replySource.subject}`,
      };
    }
    return { to: "", subject: "" };
  }, [composeMode, replySource]);

  return (
    <div className="editor-area">
      <ComposeForm
        key={composeKey}
        title={composeMode.kind === "reply" ? "Reply" : "New Message"}
        initialTo={initial.to}
        initialSubject={initial.subject}
        error={error}
        isSending={isSending}
        onClose={closeCompose}
      />
    </div>
  );
}

function ComposeForm(props: {
  title: string;
  initialTo: string;
  initialSubject: string;
  error: string | null;
  isSending: boolean;
  onClose: () => void;
}) {
  const [to, setTo] = useState(props.initialTo);
  const [subject, setSubject] = useState(props.initialSubject);
  const [body, setBody] = useState("");
  const canSend = Boolean(to.trim() && subject.trim() && body.trim() && !props.isSending);

  return (
    <>
      <div className="editor-titlebar mail-titlebar" data-tauri-drag-region>
        <div className="mail-titlebar-actions">
          <strong>{props.title}</strong>
          <button className="mail-action-btn ghost" onClick={props.onClose} title="Close">
            <X size={16} />
          </button>
        </div>
      </div>

      {props.error && <div className="mail-banner error">{props.error}</div>}

      <form
        className="compose-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSend) return;
          void useMailStore.getState().sendMail({
            to: to.trim(),
            subject: subject.trim(),
            body,
          });
        }}
      >
        <label className="compose-row">
          <span>To</span>
          <input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="recipient@example.com"
            autoFocus={props.title === "New Message"}
          />
        </label>
        <label className="compose-row">
          <span>Subject</span>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
          />
        </label>
        <textarea
          className="compose-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write your message…"
          autoFocus={props.title === "Reply"}
        />
        <div className="compose-footer">
          <button type="submit" className="compose-send" disabled={!canSend}>
            {props.isSending ? (
              <>
                <Loader2 size={14} className="spin" /> Sending…
              </>
            ) : (
              "Send"
            )}
          </button>
          <button type="button" className="compose-cancel" onClick={props.onClose}>
            Discard
          </button>
        </div>
      </form>
    </>
  );
}
