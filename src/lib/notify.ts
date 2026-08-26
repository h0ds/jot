import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./platform";
import { extractDisplayName } from "./gmail/client";
import type { MailMessage } from "./types";

export async function ensureNotifyPermission(): Promise<boolean> {
  if (!isTauri()) {
    if (!("Notification" in window)) return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission === "denied") return false;
    return (await Notification.requestPermission()) === "granted";
  }
  let granted = await isPermissionGranted();
  if (!granted) {
    granted = (await requestPermission()) === "granted";
  }
  return granted;
}

export async function notifyNewMail(messages: MailMessage[]): Promise<void> {
  if (messages.length === 0) return;
  if (!(await ensureNotifyPermission())) return;

  const first = messages[0];
  const title =
    messages.length === 1
      ? extractDisplayName(first.from) || "New mail"
      : `${messages.length} new messages`;
  const body =
    messages.length === 1
      ? first.subject
      : messages
          .slice(0, 3)
          .map((m) => m.subject)
          .join(" · ");

  if (isTauri()) {
    sendNotification({ title, body });
    return;
  }
  new Notification(title, { body });
}

export async function syncUnreadChrome(count: number): Promise<void> {
  const title = count > 0 ? `Jot (${count})` : "Jot";
  if (isTauri()) {
    const tooltip = count > 0 ? `Jot — ${count} unread` : "Jot";
    await invoke("set_tray_tooltip", { tooltip });
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTitle(title);
    return;
  }
  document.title = title;
}
