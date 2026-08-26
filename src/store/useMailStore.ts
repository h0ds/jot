import { create } from "zustand";
import * as db from "../lib/db";
import * as gmail from "../lib/gmail/client";
import { notifyNewMail, syncUnreadChrome } from "../lib/notify";
import { collateThreads, sortByDateAsc } from "../lib/threads";
import type { ComposeMode, MailMessage } from "../lib/types";
import { useSettingsStore } from "./useSettingsStore";

const INBOX_THREADS = 25;

interface MailStore {
  messages: MailMessage[];
  activeThreadId: string | null;
  activeMessageId: string | null;
  activeMessage: MailMessage | null;
  activeThread: MailMessage[];
  searchQuery: string;
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingBody: boolean;
  isSending: boolean;
  error: string | null;
  composeMode: ComposeMode;
  hasFetchedInbox: boolean;
  lastSyncedAt: number | null;
  isSearchMode: boolean;

  init: () => Promise<void>;
  refreshInbox: (opts?: { notify?: boolean }) => Promise<void>;
  searchGmail: () => Promise<void>;
  selectThread: (threadId: string) => Promise<void>;
  selectMessage: (id: string) => Promise<void>;
  expandMessage: (messageId: string) => void;
  setSearchQuery: (query: string) => void;
  openCompose: (draft?: { to?: string; subject?: string; body?: string }) => void;
  openReply: (messageId?: string) => void;
  openReplyAll: (messageId?: string) => void;
  openForward: (messageId?: string) => void;
  closeCompose: () => void;
  archiveMessage: (id?: string) => Promise<void>;
  trashMessage: (id?: string) => Promise<void>;
  markUnread: (id?: string) => Promise<void>;
  markRead: (id?: string) => Promise<void>;
  selectAdjacent: (direction: -1 | 1) => Promise<void>;
  resetInbox: () => void;
  sendMail: (args: {
    to: string;
    cc?: string;
    subject: string;
    body: string;
  }) => Promise<void>;
  clearError: () => void;
}

function mergeCachedBodies(
  incoming: MailMessage[],
  previous: MailMessage[]
): MailMessage[] {
  if (previous.length === 0) return incoming;
  const prev = new Map(previous.map((m) => [m.id, m]));
  return incoming.map((message) => {
    const old = prev.get(message.id);
    if (!old || !(old.bodyHtml || old.bodyText)) return message;
    return {
      ...message,
      bodyHtml: old.bodyHtml,
      bodyText: old.bodyText,
      attachments: old.attachments.length > 0 ? old.attachments : message.attachments,
    };
  });
}

function unreadThreadCount(messages: MailMessage[]): number {
  return collateThreads(messages).filter((thread) => thread.unread).length;
}

function threadMessages(
  messages: MailMessage[],
  threadId: string | null | undefined
): MailMessage[] {
  if (!threadId) return [];
  return sortByDateAsc(messages.filter((m) => m.threadId === threadId));
}

function neighborThreadId(
  messages: MailMessage[],
  currentThreadId: string | null,
  direction: -1 | 1
): string | null {
  const threads = collateThreads(messages);
  if (threads.length === 0) return null;
  const index = threads.findIndex((thread) => thread.id === currentThreadId);
  if (index < 0) return threads[0]?.id ?? null;
  return threads[index + direction]?.id ?? threads[index]?.id ?? null;
}

function nextThreadAfterRemove(
  messages: MailMessage[],
  removedThreadId: string
): string | null {
  const threads = collateThreads(messages);
  const index = threads.findIndex((thread) => thread.id === removedThreadId);
  if (index < 0) return threads[0]?.id ?? null;
  return threads[index + 1]?.id ?? threads[index - 1]?.id ?? null;
}

function resolveThreadId(
  messages: MailMessage[],
  id: string | null | undefined,
  activeThreadId: string | null
): string | null {
  if (!id) return activeThreadId;
  const seed = messages.find((m) => m.id === id);
  if (seed) return seed.threadId;
  if (messages.some((m) => m.threadId === id)) return id;
  return activeThreadId ?? id;
}

function replyTargetId(state: {
  activeMessageId: string | null;
  activeThread: MailMessage[];
}): string | null {
  return (
    state.activeMessageId ??
    state.activeThread[state.activeThread.length - 1]?.id ??
    null
  );
}

async function tokenOrError(): Promise<string | null> {
  return useSettingsStore.getState().getValidAccessToken();
}

let threadLoadSeq = 0;

async function removeThread(
  get: () => MailStore,
  set: (
    partial: Partial<MailStore> | ((state: MailStore) => Partial<MailStore>)
  ) => void,
  id: string | undefined,
  action: "archive" | "trash"
): Promise<void> {
  const targetId = id ?? get().activeThreadId ?? get().activeMessageId;
  if (!targetId) return;
  const accessToken = await tokenOrError();
  if (!accessToken) return;
  const { messages, activeThreadId } = get();
  const threadId = resolveThreadId(messages, targetId, activeThreadId);
  if (!threadId) return;
  const wasActive = activeThreadId === threadId;
  try {
    if (action === "archive") {
      await gmail.archiveThread(accessToken, threadId);
    } else {
      await gmail.trashThread(accessToken, threadId);
    }
    await db.deleteCachedThread(threadId);
    const remaining = messages.filter((m) => m.threadId !== threadId);
    const nextId = wasActive
      ? nextThreadAfterRemove(messages, threadId)
      : activeThreadId;
    set({
      messages: remaining,
      activeThreadId: nextId,
      ...(wasActive
        ? { activeMessage: null, activeMessageId: null, activeThread: [] }
        : {}),
    });
    void syncUnreadChrome(unreadThreadCount(remaining));
    if (wasActive && nextId) void get().selectThread(nextId);
  } catch (e) {
    set({
      error:
        e instanceof Error
          ? e.message
          : action === "archive"
            ? "Failed to archive"
            : "Failed to delete",
    });
  }
}

export const useMailStore = create<MailStore>((set, get) => ({
  messages: [],
  activeThreadId: null,
  activeMessageId: null,
  activeMessage: null,
  activeThread: [],
  searchQuery: "",
  isLoading: true,
  isRefreshing: false,
  isLoadingBody: false,
  isSending: false,
  error: null,
  composeMode: { kind: "closed" },
  hasFetchedInbox: false,
  lastSyncedAt: null,
  isSearchMode: false,

  init: async () => {
    await db.initSchema();
    const cached = await db.getCachedMessages();
    const first = collateThreads(cached)[0] ?? null;
    const firstThread = first?.messages ?? [];
    const latest = first?.latest ?? null;
    set({
      messages: cached,
      activeThreadId: first?.id ?? null,
      activeMessageId: latest?.id ?? null,
      activeMessage:
        latest?.bodyHtml || latest?.bodyText ? latest : null,
      activeThread: firstThread,
      isLoading: false,
    });
    void syncUnreadChrome(unreadThreadCount(cached));
  },

  refreshInbox: async (opts) => {
    if (get().isRefreshing) return;
    const accessToken = await tokenOrError();
    if (!accessToken) {
      set({ error: "Connect Gmail in Settings to load your inbox." });
      return;
    }

    const previousIds = new Set(get().messages.map((m) => m.id));
    const hadInbox = get().hasFetchedInbox;
    set({ isRefreshing: true, error: null });
    try {
      if (hadInbox && opts?.notify) {
        const startHistoryId = await db.getHistoryId();
        if (startHistoryId) {
          const { changed, historyId } =
            await gmail.historyHasChanges(accessToken, startHistoryId);
          if (!changed) {
            if (historyId !== startHistoryId) await db.setHistoryId(historyId);
            set({ isRefreshing: false, lastSyncedAt: Date.now() });
            return;
          }
        }
      }

      const incoming = await gmail.listInboxMessages(accessToken, INBOX_THREADS);
      const messages = mergeCachedBodies(incoming, get().messages);
      await db.upsertMessages(messages);
      await db.pruneCachedMessages(messages.map((m) => m.id));
      const historyId = await gmail.getProfileHistoryId(accessToken);
      if (historyId) await db.setHistoryId(historyId);

      const { activeThreadId } = get();
      const stillHere =
        Boolean(activeThreadId) &&
        messages.some((m) => m.threadId === activeThreadId);
      const nextId = stillHere
        ? activeThreadId
        : collateThreads(messages)[0]?.id ?? null;

      const searching = Boolean(get().searchQuery.trim()) || get().isSearchMode;
      if (!searching) {
        set({
          messages,
          activeThreadId: nextId,
          isRefreshing: false,
          hasFetchedInbox: true,
          lastSyncedAt: Date.now(),
          isSearchMode: false,
        });
        void syncUnreadChrome(unreadThreadCount(messages));

        const threadHasBody = get().activeThread.some(
          (m) => m.bodyHtml || m.bodyText
        );
        if (
          nextId &&
          (!stillHere || !threadHasBody || opts?.notify !== true)
        ) {
          void get().selectThread(nextId);
        }
      } else {
        set({
          isRefreshing: false,
          hasFetchedInbox: true,
          lastSyncedAt: Date.now(),
        });
        void syncUnreadChrome(unreadThreadCount(messages));
      }

      if (opts?.notify && hadInbox) {
        const newcomers = messages.filter(
          (m) => m.unread && !previousIds.has(m.id)
        );
        if (newcomers.length) void notifyNewMail(newcomers);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to refresh inbox";
      set({ isRefreshing: false, error: message });
    }
  },

  searchGmail: async () => {
    const query = get().searchQuery.trim();
    if (!query) {
      set({ isSearchMode: false });
      await get().refreshInbox();
      return;
    }
    const accessToken = await tokenOrError();
    if (!accessToken) return;
    set({ isRefreshing: true, error: null, isSearchMode: true });
    try {
      const messages = await gmail.searchMessages(accessToken, query, INBOX_THREADS);
      const nextId = collateThreads(messages)[0]?.id ?? null;
      set({
        messages,
        isRefreshing: false,
        activeThreadId: nextId,
        activeMessageId: null,
        activeMessage: null,
        activeThread: [],
      });
      if (nextId) void get().selectThread(nextId);
    } catch (e) {
      set({
        isRefreshing: false,
        error: e instanceof Error ? e.message : "Search failed",
      });
    }
  },

  selectThread: async (threadId) => {
    const switching = get().activeThreadId !== threadId;
    const cachedThread = threadMessages(get().messages, threadId);
    const latest = cachedThread[cachedThread.length - 1] ?? null;
    const hasCachedBody = cachedThread.some((m) => m.bodyHtml || m.bodyText);
    const loadId = ++threadLoadSeq;
    const keepExpanded =
      !switching &&
      Boolean(
        get().activeMessageId &&
          cachedThread.some((m) => m.id === get().activeMessageId)
      );
    const expanded = keepExpanded
      ? (cachedThread.find((m) => m.id === get().activeMessageId) ?? latest)
      : latest;

    set({
      activeThreadId: threadId,
      activeMessageId: expanded?.id ?? null,
      activeThread: cachedThread,
      activeMessage: expanded,
      isLoadingBody: !hasCachedBody,
      error: null,
      ...(switching ? { composeMode: { kind: "closed" as const } } : {}),
    });

    const accessToken = await tokenOrError();
    if (!accessToken) {
      set({
        isLoadingBody: false,
        error: latest ? null : "Not connected to Gmail",
      });
      return;
    }

    try {
      const fullThread = await gmail.getThread(accessToken, threadId);
      if (loadId !== threadLoadSeq) return;
      await db.upsertMessages(fullThread);
      const merged = sortByDateAsc(
        fullThread.map((full) => ({ ...full, unread: false }))
      );
      const mergedLatest = merged[merged.length - 1] ?? latest;
      set((state) => {
        if (state.activeThreadId !== threadId) return {};
        const keep =
          Boolean(state.activeMessageId) &&
          merged.some((m) => m.id === state.activeMessageId);
        const nextExpanded = keep
          ? (merged.find((m) => m.id === state.activeMessageId) ?? mergedLatest)
          : mergedLatest;
        const others = state.messages.filter((m) => m.threadId !== threadId);
        return {
          activeThread: merged,
          activeMessage: nextExpanded,
          activeMessageId: nextExpanded?.id ?? state.activeMessageId,
          isLoadingBody: false,
          messages: [...others, ...merged].sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          ),
        };
      });

      if (cachedThread.some((m) => m.unread)) {
        void gmail.markThreadRead(accessToken, threadId).then(async () => {
          await db.markCachedThreadRead(threadId);
          set((state) => {
            if (state.activeThreadId !== threadId) return {};
            const messages = state.messages.map((m) =>
              m.threadId === threadId ? { ...m, unread: false } : m
            );
            void syncUnreadChrome(unreadThreadCount(messages));
            return {
              messages,
              activeThread: state.activeThread.map((m) => ({
                ...m,
                unread: false,
              })),
              activeMessage: state.activeMessage
                ? { ...state.activeMessage, unread: false }
                : null,
            };
          });
        });
      }
    } catch (e) {
      if (loadId !== threadLoadSeq) return;
      const message = e instanceof Error ? e.message : "Failed to load conversation";
      set({
        isLoadingBody: false,
        error: message,
      });
    }
  },

  selectMessage: async (id) => {
    const threadId = resolveThreadId(
      get().messages,
      id,
      get().activeThreadId
    );
    if (!threadId) return;
    await get().selectThread(threadId);
    if (get().activeThread.some((m) => m.id === id)) {
      get().expandMessage(id);
    }
  },

  expandMessage: (messageId) => {
    const message = get().activeThread.find((m) => m.id === messageId);
    if (!message) return;
    set({
      activeMessageId: message.id,
      activeMessage: message,
    });
  },

  setSearchQuery: (query) => {
    const wasSearch = get().isSearchMode;
    set({ searchQuery: query });
    if (wasSearch && !query.trim()) {
      set({ isSearchMode: false });
      void get().refreshInbox();
    }
  },

  openCompose: (draft) =>
    set({
      composeMode: {
        kind: "new",
        to: draft?.to,
        subject: draft?.subject,
        body: draft?.body,
      },
    }),

  openReply: (messageId) => {
    const id = messageId ?? replyTargetId(get());
    if (!id) return;
    set({ composeMode: { kind: "reply", messageId: id } });
  },

  openReplyAll: (messageId) => {
    const id = messageId ?? replyTargetId(get());
    if (!id) return;
    set({ composeMode: { kind: "replyAll", messageId: id } });
  },

  openForward: (messageId) => {
    const id = messageId ?? replyTargetId(get());
    if (!id) return;
    set({ composeMode: { kind: "forward", messageId: id } });
  },

  closeCompose: () => set({ composeMode: { kind: "closed" } }),

  resetInbox: () => {
    set({
      messages: [],
      activeThreadId: null,
      activeMessageId: null,
      activeMessage: null,
      activeThread: [],
      hasFetchedInbox: false,
      lastSyncedAt: null,
      isSearchMode: false,
      composeMode: { kind: "closed" },
      error: null,
    });
    void syncUnreadChrome(0);
  },

  archiveMessage: async (id) => {
    await removeThread(get, set, id, "archive");
  },

  trashMessage: async (id) => {
    await removeThread(get, set, id, "trash");
  },

  markUnread: async (id) => {
    const { messages, activeThreadId } = get();
    const threadId = resolveThreadId(messages, id, activeThreadId);
    if (!threadId) return;
    const accessToken = await tokenOrError();
    if (!accessToken) return;
    try {
      await gmail.markThreadUnread(accessToken, threadId);
      await db.markCachedThreadUnread(threadId);
      set((state) => {
        const next = state.messages.map((m) =>
          m.threadId === threadId ? { ...m, unread: true } : m
        );
        void syncUnreadChrome(unreadThreadCount(next));
        return {
          messages: next,
          activeThread:
            state.activeThreadId === threadId
              ? state.activeThread.map((m) => ({ ...m, unread: true }))
              : state.activeThread,
          activeMessage:
            state.activeMessage?.threadId === threadId
              ? { ...state.activeMessage, unread: true }
              : state.activeMessage,
        };
      });
    } catch (e) {
      set({
        error: e instanceof Error ? e.message : "Failed to mark unread",
      });
    }
  },

  markRead: async (id) => {
    const { messages, activeThreadId } = get();
    const threadId = resolveThreadId(messages, id, activeThreadId);
    if (!threadId) return;
    const accessToken = await tokenOrError();
    if (!accessToken) return;
    try {
      await gmail.markThreadRead(accessToken, threadId);
      await db.markCachedThreadRead(threadId);
      set((state) => {
        const next = state.messages.map((m) =>
          m.threadId === threadId ? { ...m, unread: false } : m
        );
        void syncUnreadChrome(unreadThreadCount(next));
        return {
          messages: next,
          activeThread:
            state.activeThreadId === threadId
              ? state.activeThread.map((m) => ({ ...m, unread: false }))
              : state.activeThread,
          activeMessage: state.activeMessage
            ? { ...state.activeMessage, unread: false }
            : null,
        };
      });
    } catch (e) {
      set({
        error: e instanceof Error ? e.message : "Failed to mark read",
      });
    }
  },

  selectAdjacent: async (direction) => {
    const { messages, searchQuery, activeThreadId, isSearchMode } = get();
    const q = searchQuery.trim().toLowerCase();
    const list =
      !isSearchMode && q
        ? messages.filter(
            (m) =>
              m.subject.toLowerCase().includes(q) ||
              m.from.toLowerCase().includes(q) ||
              m.snippet.toLowerCase().includes(q) ||
              m.to.toLowerCase().includes(q)
          )
        : messages;
    const nextId = neighborThreadId(list, activeThreadId, direction);
    if (nextId) await get().selectThread(nextId);
  },

  sendMail: async ({ to, cc, subject, body }) => {
    const accessToken = await tokenOrError();
    const email = useSettingsStore.getState().tokens?.email;
    if (!accessToken || !email) {
      set({ error: "Connect Gmail before sending." });
      return;
    }

    const { composeMode, activeMessage, messages } = get();
    set({ isSending: true, error: null });

    try {
      let threadId: string | null = null;
      let inReplyTo: string | null = null;
      let references: string | null = null;
      let finalSubject = subject;

      const sourceId =
        composeMode.kind === "reply" ||
        composeMode.kind === "replyAll" ||
        composeMode.kind === "forward"
          ? composeMode.messageId
          : null;
      const source = sourceId
        ? messages.find((m) => m.id === sourceId) ??
          (activeMessage?.id === sourceId ? activeMessage : null)
        : null;

      if (
        source &&
        (composeMode.kind === "reply" || composeMode.kind === "replyAll")
      ) {
        threadId = source.threadId;
        inReplyTo = source.id;
        references = source.id;
        if (!/^re:/i.test(finalSubject)) {
          finalSubject = `Re: ${source.subject}`;
        }
      }

      if (source && composeMode.kind === "forward" && !/^fwd:/i.test(finalSubject)) {
        finalSubject = `Fwd: ${source.subject}`;
      }

      await gmail.sendMessage({
        accessToken,
        from: email,
        to,
        cc,
        subject: finalSubject,
        body,
        threadId,
        inReplyTo,
        references,
      });

      const stayOnThread =
        composeMode.kind === "reply" || composeMode.kind === "replyAll";
      const threadToReload = stayOnThread ? get().activeThreadId : null;
      set({ isSending: false, composeMode: { kind: "closed" } });
      if (threadToReload) void get().selectThread(threadToReload);
      void get().refreshInbox();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to send";
      set({ isSending: false, error: message });
    }
  },

  clearError: () => set({ error: null }),
}));
