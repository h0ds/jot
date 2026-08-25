import { create } from "zustand";
import { storageGet, storageSet, storageDelete } from "../lib/storage";
import type { OAuthTokens, PendingPkce } from "../lib/types";
import {
  exchangeCode,
  fetchUserEmail,
  refreshAccessToken,
} from "../lib/gmail/oauth";

const KEY_CLIENT_ID = "google_client_id";
const KEY_CLIENT_SECRET = "google_client_secret";
const KEY_TOKENS = "google_tokens";

interface SettingsStore {
  clientId: string;
  clientSecret: string;
  tokens: OAuthTokens | null;
  isLoaded: boolean;
  isConnecting: boolean;
  authError: string | null;
  pendingPkce: PendingPkce | null;

  loadSettings: () => Promise<void>;
  setClientId: (id: string) => Promise<void>;
  setClientSecret: (secret: string) => Promise<void>;
  setTokens: (tokens: OAuthTokens | null) => Promise<void>;
  setConnecting: (value: boolean) => void;
  setAuthError: (error: string | null) => void;
  disconnect: () => Promise<void>;
  getValidAccessToken: () => Promise<string | null>;
  setPendingPkce: (pending: PendingPkce | null) => void;
  completeOAuth: (args: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }) => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  clientId: "",
  clientSecret: "",
  tokens: null,
  isLoaded: false,
  isConnecting: false,
  authError: null,
  pendingPkce: null,

  loadSettings: async () => {
    try {
      const clientId = (await storageGet<string>(KEY_CLIENT_ID)) || "";
      const clientSecret = (await storageGet<string>(KEY_CLIENT_SECRET)) || "";
      const tokens = (await storageGet<OAuthTokens>(KEY_TOKENS)) || null;
      set({ clientId, clientSecret, tokens, isLoaded: true });
    } catch (e) {
      console.error("Failed to load settings:", e);
      set({ isLoaded: true });
    }
  },

  setClientId: async (id) => {
    await storageSet(KEY_CLIENT_ID, id);
    set({ clientId: id });
  },

  setClientSecret: async (secret) => {
    await storageSet(KEY_CLIENT_SECRET, secret);
    set({ clientSecret: secret });
  },

  setTokens: async (tokens) => {
    if (tokens) await storageSet(KEY_TOKENS, tokens);
    else await storageDelete(KEY_TOKENS);
    set({ tokens });
  },

  setConnecting: (value) => set({ isConnecting: value }),
  setAuthError: (error) => set({ authError: error }),
  setPendingPkce: (pending) => set({ pendingPkce: pending }),

  disconnect: async () => {
    await storageDelete(KEY_TOKENS);
    set({ tokens: null, authError: null });
  },

  getValidAccessToken: async () => {
    const { tokens, clientId, clientSecret } = get();
    if (!tokens) return null;

    const skewMs = 60_000;
    if (Date.now() < tokens.expiresAt - skewMs) {
      return tokens.accessToken;
    }

    if (!tokens.refreshToken) return null;

    try {
      const refreshed = await refreshAccessToken({
        clientId,
        clientSecret,
        refreshToken: tokens.refreshToken,
      });
      const next: OAuthTokens = {
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token || tokens.refreshToken,
        expiresAt: Date.now() + refreshed.expires_in * 1000,
        email: tokens.email,
      };
      await get().setTokens(next);
      return next.accessToken;
    } catch (e) {
      console.error("Token refresh failed:", e);
      await get().disconnect();
      return null;
    }
  },

  completeOAuth: async ({ code, codeVerifier, redirectUri }) => {
    const { clientId, clientSecret } = get();
    const tokenRes = await exchangeCode({
      clientId,
      clientSecret,
      code,
      codeVerifier,
      redirectUri,
    });
    const email = await fetchUserEmail(tokenRes.access_token).catch(() => "");
    const tokens: OAuthTokens = {
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token || get().tokens?.refreshToken || "",
      expiresAt: Date.now() + tokenRes.expires_in * 1000,
      email: email || null,
    };
    if (!tokens.refreshToken) {
      throw new Error(
        "No refresh token returned. Disconnect any prior grant and try again with prompt=consent."
      );
    }
    await get().setTokens(tokens);
    set({ authError: null, pendingPkce: null });
  },
}));
