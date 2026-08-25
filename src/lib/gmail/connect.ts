import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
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

export async function connectGmail(): Promise<void> {
  const { clientId, setConnecting, setAuthError, completeOAuth } =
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
      const authUrl = buildAuthUrl({
        clientId,
        redirectUri,
        codeChallenge,
        state,
      });

      const callbackPromise = invoke<string>("wait_oauth_callback", {
        port: OAUTH_PORT,
      });
      await openUrl(authUrl);
      const redirectUrl = await callbackPromise;
      const parsed = parseOAuthRedirect(redirectUrl);
      if (parsed.error) {
        throw new Error(`Google authorization error: ${parsed.error}`);
      }
      if (!parsed.code) throw new Error("No authorization code received.");
      if (parsed.state !== state) throw new Error("OAuth state mismatch.");

      await completeOAuth({
        code: parsed.code,
        codeVerifier,
        redirectUri,
      });
    } else {
      const redirectUri = getWebRedirectUri();
      stashWebPkce(state, codeVerifier);
      const authUrl = buildAuthUrl({
        clientId,
        redirectUri,
        codeChallenge,
        state,
      });
      window.location.assign(authUrl);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to connect Gmail";
    setAuthError(message);
    throw e;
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
    setAuthError(e instanceof Error ? e.message : "OAuth failed");
  }
  return true;
}
