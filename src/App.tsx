import { useEffect } from "react";
import Sidebar from "./components/Sidebar";
import MessageView from "./components/MessageView";
import { useMailStore } from "./store/useMailStore";
import { useSettingsStore } from "./store/useSettingsStore";
import { maybeHandleWebOAuthRedirect } from "./lib/gmail/connect";

export default function App() {
  const init = useMailStore((s) => s.init);
  const isLoading = useMailStore((s) => s.isLoading);
  const openCompose = useMailStore((s) => s.openCompose);
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  useEffect(() => {
    const boot = async () => {
      await loadSettings();
      await maybeHandleWebOAuthRedirect();
      await init();
    };
    void boot();
  }, [init, loadSettings]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key === "n") {
        e.preventDefault();
        if (useSettingsStore.getState().tokens) openCompose();
      }
      if (meta && e.key === "r") {
        const target = e.target as HTMLElement;
        const isInput =
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable;
        if (!isInput) {
          e.preventDefault();
          void useMailStore.getState().refreshInbox();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openCompose]);

  if (isLoading) {
    return (
      <div className="app-container">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            height: "100%",
            color: "var(--editor-text-secondary)",
          }}
        >
          Loading…
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <div className="app-body">
        <Sidebar />
        <MessageView />
      </div>
    </div>
  );
}
