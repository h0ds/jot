import { create } from "zustand";
import * as db from "../lib/db";
import * as gmail from "../lib/gmail/client";
import type { ComposeMode, MailMessage } from "../lib/types";
import { useSettingsStore } from "./useSettingsStore";

interface MailStore {
  messages: MailMessage[];
  activeMessageId: string | null;
  activeMessage: MailMessage | null;
  searchQuery: string;
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingBody: boolean;
  isSending: boolean;
  error: string | null;
  composeMode: ComposeMode;

  init: () => Promise<void>;
  refreshInbox: () => Promise<void>;
  selectMessage: (id: string) => Promise<void>;
  setSearchQuery: (query: string) => void;
  openCompose: () => void;
  openReply: (messageId: string) => void;
  closeCompose: () => void;
  sendMail: (args: {
    to: string;
    subject: string;
    body: string;
  }) => Promise<void>;
  clearError: () => void;
}

export const useMailStore = create<MailStore>((set, get) => ({
  messages: [],
  activeMessageId: null,
  activeMessage: null,
  searchQuery: "",
  isLoading: true,
  isRefreshing: false,
  isLoadingBody: false,
  isSending: false,
  error: null,
  composeMode: { kind: "closed" },

  init: async () => {
    await db.initSchema();
    const cached = await db.getCachedMessages();
    set({
      messages: cached,
      activeMessageId: cached[0]?.id ?? null,
      activeMessage: cached[0]
        ? cached[0].bodyHtml || cached[0].bodyText
          ? cached[0]
          : null
        : null,
      isLoading: false,
    });

    const tokens = useSettingsStore.getState().tokens;
    if (tokens) {
      void get().refreshInbox();
      if (cached[0]) void get().selectMessage(cached[0].id);
    }
  },

  refreshInbox: async () => {
    const accessToken =
      await useSettingsStore.getState().getValidAccessToken();
    if (!accessToken) {
      set({ error: "Connect Gmail in Settings to load your inbox." });
      return;
    }

    set({ isRefreshing: true, error: null });
    try {
      const messages = await gmail.listInboxMessages(accessToken, 50);
      await db.upsertMessages(messages);
      const { activeMessageId } = get();
      set({
        messages,
        activeMessageId:
          activeMessageId && messages.some((m) => m.id === activeMessageId)
            ? activeMessageId
            : messages[0]?.id ?? null,
        isRefreshing: false,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to refresh inbox";
      set({ isRefreshing: false, error: message });
    }
  },

  selectMessage: async (id) => {
    set({ activeMessageId: id, isLoadingBody: true, error: null });

    const cached = get().messages.find((m) => m.id === id) ?? null;
    if (cached?.bodyHtml || cached?.bodyText) {
      set({ activeMessage: cached, isLoadingBody: false });
    }

    const accessToken =
      await useSettingsStore.getState().getValidAccessToken();
    if (!accessToken) {
      set({
        activeMessage: cached,
        isLoadingBody: false,
        error: cached ? null : "Not connected to Gmail",
      });
      return;
    }

    try {
      const full = await gmail.getMessage(accessToken, id);
      await db.upsertMessages([full]);
      await db.updateCachedBody(id, full.bodyHtml, full.bodyText);

      if (full.unread) {
        void gmail.markAsRead(accessToken, id).then(() => db.markCachedRead(id));
      }

      set((state) => ({
        activeMessage: full,
        isLoadingBody: false,
        messages: state.messages.map((m) =>
          m.id === id
            ? {
                ...full,
                unread: false,
              }
            : m
        ),
      }));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to load message";
      set({
        activeMessage: cached,
        isLoadingBody: false,
        error: message,
      });
    }
  },

  setSearchQuery: (query) => set({ searchQuery: query }),

  openCompose: () => set({ composeMode: { kind: "new" } }),

  openReply: (messageId) =>
    set({ composeMode: { kind: "reply", messageId } }),

  closeCompose: () => set({ composeMode: { kind: "closed" } }),

  sendMail: async ({ to, subject, body }) => {
    const accessToken =
      await useSettingsStore.getState().getValidAccessToken();
    const email = useSettingsStore.getState().tokens?.email;
    if (!accessToken || !email) {
      set({ error: "Connect Gmail before sending." });
      return;
    }

    const { composeMode, activeMessage } = get();
    set({ isSending: true, error: null });

    try {
      let threadId: string | null = null;
      let inReplyTo: string | null = null;
      let references: string | null = null;
      let finalSubject = subject;

      if (composeMode.kind === "reply" && activeMessage) {
        threadId = activeMessage.threadId;
        inReplyTo = activeMessage.id;
        references = activeMessage.id;
        if (!/^re:/i.test(finalSubject)) {
          finalSubject = `Re: ${activeMessage.subject}`;
        }
      }

      await gmail.sendMessage({
        accessToken,
        from: email,
        to,
        subject: finalSubject,
        body,
        threadId,
        inReplyTo,
        references,
      });

      set({ isSending: false, composeMode: { kind: "closed" } });
      void get().refreshInbox();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to send";
      set({ isSending: false, error: message });
    }
  },

  clearError: () => set({ error: null }),
}));
