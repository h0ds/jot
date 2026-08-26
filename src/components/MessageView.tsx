import { useMemo, useState } from "react";
import { format } from "date-fns";
import {
  Archive,
  Forward,
  Loader2,
  Mail,
  Paperclip,
  Reply,
  ReplyAll,
  Trash2,
  ExternalLink,
} from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { useMailStore } from "../store/useMailStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { downloadAttachment, extractDisplayName } from "../lib/gmail/client";
import { gmailThreadUrl, openExternal } from "../lib/open";
import { isTauri } from "../lib/platform";
import { buildMailSrcDoc, buildPlainSrcDoc } from "../lib/mailHtml";
import Compose from "./Compose";
import type { MailAttachment, MailMessage } from "../lib/types";

async function saveAttachment(
  messageId: string,
  attachment: MailAttachment
): Promise<void> {
  const accessToken = await useSettingsStore.getState().getValidAccessToken();
  if (!accessToken) throw new Error("Not connected to Gmail");
  const bytes = await downloadAttachment({
    accessToken,
    messageId,
    attachmentId: attachment.id,
  });
  if (isTauri()) {
    const path = await save({
      defaultPath: attachment.filename,
      title: "Save attachment",
    });
    if (!path) return;
    await writeFile(path, bytes);
    return;
  }
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], {
    type: attachment.mimeType,
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = attachment.filename;
  link.click();
  URL.revokeObjectURL(url);
}

function MailBody({ message }: { message: MailMessage }) {
  const srcDoc = useMemo(() => {
    if (message.bodyHtml) return buildMailSrcDoc(message.bodyHtml);
    const text = message.bodyText || message.snippet || "";
    return buildPlainSrcDoc(text);
  }, [message]);

  return (
    <iframe
      className="mail-iframe"
      title={message.subject}
      sandbox="allow-scripts"
      srcDoc={srcDoc}
    />
  );
}

function CollapsedRow({
  message,
  onOpen,
}: {
  message: MailMessage;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={`mail-thread-collapsed${message.unread ? " unread" : ""}`}
      onClick={onOpen}
    >
      <strong>{extractDisplayName(message.from) || message.from}</strong>
      <span className="mail-thread-collapsed-snippet">
        {message.snippet || "No preview"}
      </span>
      <span className="mail-thread-collapsed-date">
        {format(new Date(message.date), "MMM d")}
      </span>
    </button>
  );
}

function ExpandedMessage({
  message,
  savingId,
  onSave,
}: {
  message: MailMessage;
  savingId: string | null;
  onSave: (messageId: string, file: MailAttachment) => void;
}) {
  const hasBody = Boolean(message.bodyHtml || message.bodyText);
  return (
    <article className="mail-thread-item expanded">
      <header className="mail-thread-meta">
        <strong>{message.from}</strong>
        <span>{format(new Date(message.date), "MMM d, yyyy · h:mm a")}</span>
      </header>
      {message.attachments.length > 0 && (
        <div className="mail-attachments">
          {message.attachments.map((file) => (
            <button
              key={file.id}
              className="mail-attachment"
              disabled={savingId === file.id}
              onClick={() => onSave(message.id, file)}
              title="Save attachment"
            >
              {savingId === file.id ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Paperclip size={14} />
              )}
              {file.filename}
            </button>
          ))}
        </div>
      )}
      {hasBody ? (
        <MailBody message={message} />
      ) : (
        <div className="mail-loading">
          <Loader2 className="spin" size={20} />
          Loading…
        </div>
      )}
    </article>
  );
}

export default function MessageView() {
  const activeThreadId = useMailStore((s) => s.activeThreadId);
  const activeMessageId = useMailStore((s) => s.activeMessageId);
  const activeMessage = useMailStore((s) => s.activeMessage);
  const activeThread = useMailStore((s) => s.activeThread);
  const isLoadingBody = useMailStore((s) => s.isLoadingBody);
  const composeMode = useMailStore((s) => s.composeMode);
  const expandMessage = useMailStore((s) => s.expandMessage);
  const openReply = useMailStore((s) => s.openReply);
  const openReplyAll = useMailStore((s) => s.openReplyAll);
  const openForward = useMailStore((s) => s.openForward);
  const archiveMessage = useMailStore((s) => s.archiveMessage);
  const trashMessage = useMailStore((s) => s.trashMessage);
  const markUnread = useMailStore((s) => s.markUnread);
  const error = useMailStore((s) => s.error);
  const tokens = useSettingsStore((s) => s.tokens);
  const [savingId, setSavingId] = useState<string | null>(null);

  const thread =
    activeThread.length > 0
      ? activeThread
      : activeMessage
        ? [activeMessage]
        : [];
  const latest = thread[thread.length - 1] ?? activeMessage;
  const expanded =
    thread.find((message) => message.id === activeMessageId) ?? latest;
  const inlineCompose =
    composeMode.kind === "reply" ||
    composeMode.kind === "replyAll" ||
    composeMode.kind === "forward";

  if (composeMode.kind === "new") {
    return <Compose variant="page" />;
  }

  if (!tokens) {
    return (
      <div className="editor-area mail-empty">
        <div className="mail-empty-card">
          <h1>Jot</h1>
          <p>Connect your Gmail account in Settings to read and send mail.</p>
        </div>
      </div>
    );
  }

  if (!activeThreadId) {
    return (
      <div className="editor-area mail-empty">
        <div className="mail-empty-card">
          <h1>Inbox</h1>
          <p>Select a conversation, or compose a new one.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-area">
      <div className="editor-titlebar mail-titlebar" data-tauri-drag-region>
        <div className="mail-titlebar-actions">
          <div className="mail-titlebar-group">
            <button
              className="mail-action-btn"
              onClick={() => void archiveMessage()}
              disabled={!latest}
              title="Archive (E)"
            >
              <Archive size={16} />
              Archive
            </button>
            <button
              className="mail-action-btn"
              onClick={() => void trashMessage()}
              disabled={!latest}
              title="Delete (Del)"
            >
              <Trash2 size={16} />
            </button>
            <button
              className="mail-action-btn"
              onClick={() => void markUnread()}
              disabled={!latest}
              title="Mark unread (U)"
            >
              <Mail size={16} />
              Unread
            </button>
          </div>
          <div className="mail-titlebar-group">
            <button
              className="mail-action-btn"
              onClick={() => openReply()}
              disabled={!latest}
              title="Reply (R)"
            >
              <Reply size={16} />
              Reply
            </button>
            <button
              className="mail-action-btn"
              onClick={() => openReplyAll()}
              disabled={!latest}
              title="Reply all (A)"
            >
              <ReplyAll size={16} />
            </button>
            <button
              className="mail-action-btn"
              onClick={() => openForward()}
              disabled={!latest}
              title="Forward (F)"
            >
              <Forward size={16} />
            </button>
            <button
              className="mail-action-btn"
              onClick={() => {
                if (latest) void openExternal(gmailThreadUrl(latest.threadId));
              }}
              disabled={!latest}
              title="Open in Gmail (O)"
            >
              <ExternalLink size={16} />
            </button>
          </div>
        </div>
      </div>

      {error && <div className="mail-banner error">{error}</div>}

      {isLoadingBody && thread.length === 0 ? (
        <div className="mail-loading">
          <Loader2 className="spin" size={20} />
          Loading conversation…
        </div>
      ) : latest && expanded ? (
        <div className="mail-reader">
          <header className="mail-headers">
            <h1 className="mail-subject">{latest.subject}</h1>
            <div className="mail-meta">
              <div>
                <span className="mail-meta-label">To</span>
                <span>{expanded.to}</span>
              </div>
              {expanded.cc ? (
                <div>
                  <span className="mail-meta-label">Cc</span>
                  <span>{expanded.cc}</span>
                </div>
              ) : null}
            </div>
          </header>
          <div className="mail-thread">
            {thread.map((message) =>
              message.id === expanded.id ? (
                <ExpandedMessage
                  key={message.id}
                  message={message}
                  savingId={savingId}
                  onSave={(messageId, file) => {
                    setSavingId(file.id);
                    void saveAttachment(messageId, file).finally(() =>
                      setSavingId(null)
                    );
                  }}
                />
              ) : (
                <CollapsedRow
                  key={message.id}
                  message={message}
                  onOpen={() => expandMessage(message.id)}
                />
              )
            )}
          </div>
          {inlineCompose ? <Compose variant="inline" /> : null}
        </div>
      ) : null}
    </div>
  );
}
