import { useEffect, useState } from "react";
import { X, Loader2, Link2, Unlink } from "lucide-react";
import { useSettingsStore } from "../store/useSettingsStore";
import { useMailStore } from "../store/useMailStore";
import { completeFromRedirectUrl, connectGmail } from "../lib/gmail/connect";
import { clearMessageCache } from "../lib/db";
import { getLoopbackRedirectUri, getWebRedirectUri } from "../lib/gmail/oauth";
import { isTauri } from "../lib/platform";

interface SettingsProps {
  onClose: () => void;
}

export default function Settings({ onClose }: SettingsProps) {
  const clientId = useSettingsStore((s) => s.clientId);
  const clientSecret = useSettingsStore((s) => s.clientSecret);
  const tokens = useSettingsStore((s) => s.tokens);
  const isConnecting = useSettingsStore((s) => s.isConnecting);
  const authError = useSettingsStore((s) => s.authError);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const setClientId = useSettingsStore((s) => s.setClientId);
  const setClientSecret = useSettingsStore((s) => s.setClientSecret);
  const disconnect = useSettingsStore((s) => s.disconnect);
  const refreshInbox = useMailStore((s) => s.refreshInbox);

  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftSecret, setDraftSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [redirectPaste, setRedirectPaste] = useState("");
  const pendingPkce = useSettingsStore((s) => s.pendingPkce);

  const localClientId = draftId ?? clientId;
  const localClientSecret = draftSecret ?? clientSecret;

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const redirectUri = isTauri() ? getLoopbackRedirectUri() : getWebRedirectUri();

  const saveCredentials = async () => {
    await setClientId(localClientId.trim());
    await setClientSecret(localClientSecret.trim());
  };

  const handleConnect = async () => {
    setLocalError(null);
    setBusy(true);
    try {
      await saveCredentials();
      await connectGmail();
      await refreshInbox();
      onClose();
    } catch (e) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : typeof e === "string" && e.trim()
            ? e
            : "Connect failed. Quit Jot and try again; on Google's warning click Advanced, then the unsafe continue link.";
      setLocalError(message);
    } finally {
      setBusy(false);
    }
  };

  const handlePasteRedirect = async () => {
    setLocalError(null);
    setBusy(true);
    try {
      await saveCredentials();
      await completeFromRedirectUrl(redirectPaste);
      await refreshInbox();
      onClose();
    } catch (e) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : "Could not finish sign-in from that URL. Click Connect Gmail and try a new sign-in.";
      setLocalError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await disconnect();
      await clearMessageCache();
      useMailStore.getState().resetInbox();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div
        className="settings-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="settings-title"
      >
        <div className="settings-header">
          <h2 id="settings-title">Settings</h2>
          <button className="settings-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="settings-content">
          <section className="settings-section">
            <h3>Gmail</h3>
            <p className="settings-description">
              Create an OAuth Desktop client in Google Cloud, enable the Gmail API,
              and add this redirect URI:
            </p>
            <code className="settings-code">{redirectUri}</code>

            <div className="settings-field">
              <label htmlFor="client-id">Client ID</label>
              <input
                id="client-id"
                className="settings-input"
                value={localClientId}
                onChange={(e) => setDraftId(e.target.value)}
                placeholder="xxxxx.apps.googleusercontent.com"
                spellCheck={false}
              />
            </div>

            <div className="settings-field">
              <label htmlFor="client-secret">Client Secret</label>
              <input
                id="client-secret"
                className="settings-input"
                type="password"
                value={localClientSecret}
                onChange={(e) => setDraftSecret(e.target.value)}
                placeholder="Optional for some Desktop clients"
                spellCheck={false}
              />
              <p className="settings-hint">
                Stored locally on this device. Required if your Google Cloud client
                type includes a secret. If Google says the app isn&apos;t verified,
                click Advanced, then the unsafe continue link — Google shows that
                while the app is in Testing. If you rename the OAuth client to Jot,
                that name is what Google displays.
              </p>
            </div>

            {(localError || authError) && (
              <p className="settings-error">{localError || authError}</p>
            )}

            <div className="settings-actions">
              {tokens ? (
                <>
                  <div className="settings-connected">
                    Connected as <strong>{tokens.email || "Gmail account"}</strong>
                  </div>
                  <button
                    className="settings-secondary-btn"
                    onClick={() => void handleDisconnect()}
                    disabled={busy}
                  >
                    <Unlink size={14} />
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  className="settings-primary-btn"
                  onClick={() => void handleConnect()}
                  disabled={busy || isConnecting || !localClientId.trim()}
                >
                  {busy || isConnecting ? (
                    <>
                      <Loader2 size={14} className="spin" /> Waiting for Google…
                    </>
                  ) : (
                    <>
                      <Link2 size={14} />
                      Connect Gmail
                    </>
                  )}
                </button>
              )}
              {pendingPkce && !tokens && (
                <div className="settings-field">
                  <label htmlFor="redirect-paste">Or paste the 127.0.0.1 redirect URL</label>
                  <input
                    id="redirect-paste"
                    className="settings-input"
                    value={redirectPaste}
                    onChange={(e) => setRedirectPaste(e.target.value)}
                    placeholder="http://127.0.0.1:42813/?code=..."
                    spellCheck={false}
                  />
                  <button
                    className="settings-secondary-btn"
                    onClick={() => void handlePasteRedirect()}
                    disabled={!redirectPaste.trim()}
                  >
                    Finish sign-in
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="settings-section">
            <h3>About</h3>
            <p className="settings-description">
              Jot is a lightweight Gmail client. Mail stays in your Google
              account; tokens are stored locally. Closing the window hides Jot in
              the system tray — use Quit from the tray menu to exit. Inbox checks
              every minute and notifies on new unread mail. Press ? for shortcuts.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
