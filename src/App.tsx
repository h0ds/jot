import { useEffect } from "react";
import Sidebar from "./components/Sidebar";
import Editor from "./components/Editor";
import { useNoteStore } from "./store/useNoteStore";
import { useSettingsStore } from "./store/useSettingsStore";
import { useRecordingStore } from "./store/useRecordingStore";

export default function App() {
  const init = useNoteStore((s) => s.init);
  const isLoading = useNoteStore((s) => s.isLoading);
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  useEffect(() => {
    init();
    loadSettings();
  }, [init, loadSettings]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;

      // Cmd+N — new note
      if (meta && e.key === "n") {
        e.preventDefault();
        useNoteStore.getState().createNote();
      }

      // Cmd+Backspace — delete active note
      if (meta && e.key === "Backspace") {
        e.preventDefault();
        const { activeNoteId, deleteNote } = useNoteStore.getState();
        if (activeNoteId != null) deleteNote(activeNoteId);
      }

      // Cmd+R — toggle recording (only if not already in an input/textarea)
      if (meta && e.key === "r") {
        const target = e.target as HTMLElement;
        const isInputField = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
        
        if (!isInputField) {
          e.preventDefault();
          const recordingStore = useRecordingStore.getState();
          
          // Trigger the recording toggle event
          window.dispatchEvent(new CustomEvent("toggle-recording"));
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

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
          Loading...
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <div className="app-body">
        <Sidebar />
        <Editor />
      </div>
    </div>
  );
}
