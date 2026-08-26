import { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useMailStore } from "../store/useMailStore";
import { useSettingsStore } from "../store/useSettingsStore";
import {
  extractEmail,
  quotePlain,
  splitAddresses,
  uniqueEmails,
} from "../lib/gmail/client";

export default function Compose({
  variant = "page",
}: {
  variant?: "page" | "inline";
}) {
  const composeMode = useMailStore((s) => s.composeMode);
  const activeMessage = useMailStore((s) => s.activeMessage);
  const messages = useMailStore((s) => s.messages);
  const closeCompose = useMailStore((s) => s.closeCompose);
  const isSending = useMailStore((s) => s.isSending);
  const error = useMailStore((s) => s.error);
  const email = useSettingsStore((s) => s.tokens?.email);

  const source = useMemo(() => {
    if (composeMode.kind === "closed" || composeMode.kind === "new") return null;
    return (
      messages.find((m) => m.id === composeMode.messageId) ??
      (activeMessage?.id === composeMode.messageId ? activeMessage : null)
    );
  }, [composeMode, messages, activeMessage]);

  const composeKey =
    composeMode.kind === "closed"
      ? "closed"
      : composeMode.kind === "new"
        ? `new:${composeMode.to ?? ""}:${composeMode.subject ?? ""}`
        : `${composeMode.kind}:${composeMode.messageId}`;

  const initial = useMemo(() => {
    if (composeMode.kind === "new") {
      return {
        to: composeMode.to ?? "",
        cc: "",
        subject: composeMode.subject ?? "",
        body: composeMode.body ?? "",
      };
    }
    if (!source || composeMode.kind === "closed") {
      return { to: "", cc: "", subject: "", body: "" };
    }
    if (composeMode.kind === "reply") {
      return {
        to: extractEmail(source.from),
        cc: "",
        subject: /^re:/i.test(source.subject)
          ? source.subject
          : `Re: ${source.subject}`,
        body: "",
      };
    }
    if (composeMode.kind === "replyAll") {
      const to = uniqueEmails(
        [source.from, ...splitAddresses(source.to)],
        email
      );
      const cc = uniqueEmails(splitAddresses(source.cc), email).filter(
        (addr) => !to.some((t) => t.toLowerCase() === addr.toLowerCase())
      );
      return {
        to: to.join(", "),
        cc: cc.join(", "),
        subject: /^re:/i.test(source.subject)
          ? source.subject
          : `Re: ${source.subject}`,
        body: "",
      };
    }
    return {
      to: "",
      cc: "",
      subject: /^fwd:/i.test(source.subject)
        ? source.subject
        : `Fwd: ${source.subject}`,
      body: quotePlain(source),
    };
  }, [composeMode, source, email]);

  const title =
    composeMode.kind === "reply"
      ? "Reply"
      : composeMode.kind === "replyAll"
        ? "Reply all"
        : composeMode.kind === "forward"
          ? "Forward"
          : "New Message";

  const form = (
    <ComposeForm
      key={composeKey}
      title={title}
      variant={variant}
      initialTo={initial.to}
      initialCc={initial.cc}
      initialSubject={initial.subject}
      initialBody={initial.body}
      error={error}
      isSending={isSending}
      onClose={closeCompose}
    />
  );

  if (variant === "inline") {
    return <div className="mail-compose-inline">{form}</div>;
  }
  return <div className="editor-area">{form}</div>;
}

function ComposeForm(props: {
  title: string;
  variant: "page" | "inline";
  initialTo: string;
  initialCc: string;
  initialSubject: string;
  initialBody: string;
  error: string | null;
  isSending: boolean;
  onClose: () => void;
}) {
  const [to, setTo] = useState(props.initialTo);
  const [cc, setCc] = useState(props.initialCc);
  const [subject, setSubject] = useState(props.initialSubject);
  const [body, setBody] = useState(props.initialBody);
  const canSend = Boolean(to.trim() && !props.isSending);
  const focusTo = props.title === "New Message" || props.title === "Forward";
  const focusBody = props.title === "Reply" || props.title === "Reply all";

  return (
    <>
      {props.variant === "page" ? (
        <div className="editor-titlebar mail-titlebar" data-tauri-drag-region>
          <div className="mail-titlebar-actions">
            <strong>{props.title}</strong>
            <button
              className="mail-action-btn ghost"
              onClick={props.onClose}
              title="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      ) : (
        <div className="compose-inline-head">
          <strong>{props.title}</strong>
          <button
            className="mail-action-btn ghost"
            onClick={props.onClose}
            title="Close"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {props.error && <div className="mail-banner error">{props.error}</div>}

      <form
        className={
          props.variant === "inline" ? "compose-form inline" : "compose-form"
        }
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSend) return;
          void useMailStore.getState().sendMail({
            to: to.trim(),
            cc: cc.trim() || undefined,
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
            autoFocus={focusTo}
          />
        </label>
        <label className="compose-row">
          <span>Cc</span>
          <input
            value={cc}
            onChange={(e) => setCc(e.target.value)}
            placeholder="optional"
          />
        </label>
        {props.variant === "page" || props.title === "Forward" ? (
          <label className="compose-row">
            <span>Subject</span>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
            />
          </label>
        ) : null}
        <textarea
          className="compose-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            props.title === "Reply" || props.title === "Reply all"
              ? "Write a reply…"
              : "Write your message…"
          }
          autoFocus={focusBody}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && canSend) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="compose-footer">
          <button type="submit" className="compose-send" disabled={!canSend}>
            {props.isSending ? (
              <>
                <Loader2 size={14} className="spin" /> Sending…
              </>
            ) : (
              "Send (Ctrl+Enter)"
            )}
          </button>
          <button
            type="button"
            className="compose-cancel"
            onClick={props.onClose}
          >
            Discard
          </button>
        </div>
      </form>
    </>
  );
}
