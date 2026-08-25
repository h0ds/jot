import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../platform";
import {
  buildAuthUrl,
  getLoopbackRedirectUri,
  getWebRedirectUri,
  OAUTH_PORT,
  parseOAuthRedirect,
  preparePkce,
  stashWebPkce,
  takeWebPkce,
} from "./oauth";
import { useSettingsStore } from "../../store/useSettingsStore";

function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === "string" && e.trim()) return e;
  return fallback;
}

export async function completeFromRedirectUrl(redirectUrl: string): Promise<void> {
  const pending = useSettingsStore.getState().pendingPkce;
  if (!pending) {
    throw new Error("No sign-in in progress. Click Connect Gmail and try again.");
  }
  const parsed = parseOAuthRedirect(redirectUrl.trim());
  if (parsed.error) {
    throw new Error(`Google authorization error: ${parsed.error}`);
  }
  if (!parsed.code) throw new Error("That URL is missing an authorization code.");
  if (parsed.state !== pending.state) {
    throw new Error("OAuth state mismatch. Click Connect Gmail to start a new sign-in.");
  }
  await useSettingsStore.getState().completeOAuth({
    code: parsed.code,
    codeVerifier: pending.codeVerifier,
    redirectUri: `http://127.0.0.1:${new URL(redirectUrl.trim()).port || String(OAUTH_PORT)}/`,
  });
}

export async function connectGmail(): Promise<void> {
  const { clientId, setConnecting, setAuthError, setPendingPkce, completeOAuth } =
    useSettingsStore.getState();

  if (!clientId.trim()) {
    throw new Error("Add your Google OAuth Client ID in Settings first.");
  }

  setConnecting(true);
  setAuthError(null);

  try {
    const { codeVerifier, codeChallenge, state } = await preparePkce();

    if (isTauri()) {
      const redirectUri = getLoopbackRedirectUri();
      setPendingPkce({ codeVerifier, state, redirectUri });
      const authUrl = buildAuthUrl({
        clientId,
        redirectUri,
        codeChallenge,
        state,
      });

      const redirectUrl = await invoke<string>("wait_oauth_callback", {
        port: OAUTH_PORT,
        authUrl,
      });
      const parsed = parseOAuthRedirect(redirectUrl);
      if (parsed.error) {
        throw new Error(`Google authorization error: ${parsed.error}`);
      }
      if (!parsed.code) throw new Error("No authorization code received.");
      if (parsed.state !== state) throw new Error("OAuth state mismatch.");

      const callback = new URL(redirectUrl);
      const redirectUsed = `http://127.0.0.1:${callback.port || String(OAUTH_PORT)}/`;
      await completeOAuth({
        code: parsed.code,
        codeVerifier,
        redirectUri: redirectUsed,
      });
    } else {
      const redirectUri = getWebRedirectUri();
      stashWebPkce(state, codeVerifier);
      setPendingPkce({ codeVerifier, state, redirectUri });
      const authUrl = buildAuthUrl({
        clientId,
        redirectUri,
        codeChallenge,
        state,
      });
      window.location.assign(authUrl);
    }
  } catch (e) {
    const message = errorMessage(e, "Failed to connect Gmail");
    setAuthError(message);
    throw new Error(message);
  } finally {
    setConnecting(false);
  }
}

/** Handle OAuth redirect when running as a Vite web app. */
export async function maybeHandleWebOAuthRedirect(): Promise<boolean> {
  if (isTauri()) return false;
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const error = params.get("error");
  if (!code && !error) return false;

  const pkce = takeWebPkce();
  window.history.replaceState({}, "", window.location.pathname);

  const { setAuthError, completeOAuth } = useSettingsStore.getState();
  if (error) {
    setAuthError(`Google authorization error: ${error}`);
    return true;
  }
  if (!pkce || pkce.state !== state || !code) {
    setAuthError("OAuth state mismatch. Try connecting again.");
    return true;
  }

  try {
    await completeOAuth({
      code,
      codeVerifier: pkce.codeVerifier,
      redirectUri: getWebRedirectUri(),
    });
  } catch (e) {
    setAuthError(errorMessage(e, "OAuth failed"));
  }
  return true;
}
