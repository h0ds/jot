import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { X } from "lucide-react";
import { useNoteStore } from "../store/useNoteStore";

interface ImportModalProps {
  onClose: () => void;
}

export default function ImportModal({ onClose }: ImportModalProps) {
  const createNote = useNoteStore((s) => s.createNote);
  const [isImporting, setIsImporting] = useState(false);
  const [importStatus, setImportStatus] = useState("");
  const [importCount, setImportCount] = useState(0);

  const handleImport = async () => {
    try {
      setIsImporting(true);
      setImportStatus("Selecting files...");

      // Open file picker for text files
      const selected = await open({
        multiple: true,
        filters: [
          {
            name: "Text Files",
            extensions: ["txt", "md", "html", "rtf"],
          },
        ],
      });

      if (!selected) {
        setIsImporting(false);
        return;
      }

      const files = Array.isArray(selected) ? selected : [selected];
      setImportStatus(`Importing ${files.length} file(s)...`);

      let successCount = 0;

      for (let i = 0; i < files.length; i++) {
        const filePath = files[i];
        const fileName = filePath.split("/").pop() || "Untitled";
        setImportStatus(`Importing ${i + 1}/${files.length}: ${fileName}...`);

        try {
          // Read file content
          const content = await readTextFile(filePath);

          // Extract title from filename (remove extension)
          const title = fileName.replace(/\.(txt|md|html|rtf)$/i, "");

          // Create note with content
          // For now, insert as plain text - can add HTML parsing later
          await createNote();
          
          // Get the newly created note
          const notes = useNoteStore.getState().notes;
          const newNote = notes[0]; // Latest note

          if (newNote) {
            // Update with imported content
            const { updateNote } = useNoteStore.getState();
            
            // Create simple Tiptap JSON structure
            const tiptapContent = {
              type: "doc",
              content: [
                {
                  type: "heading",
                  attrs: { level: 1 },
                  content: [{ type: "text", text: title }],
                },
                {
                  type: "paragraph",
                  content: [{ type: "text", text: content }],
                },
              ],
            };

            await updateNote(
              newNote.id,
              title,
              JSON.stringify(tiptapContent),
              content.slice(0, 120)
            );
            successCount++;
          }
        } catch (err) {
          console.error(`Failed to import ${fileName}:`, err);
        }
      }

      setImportCount(successCount);
      setImportStatus(`Successfully imported ${successCount} note(s)!`);

      // Close modal after 2 seconds
      setTimeout(() => {
        onClose();
      }, 2000);
    } catch (error) {
      console.error("Import failed:", error);
      setImportStatus(`Import failed: ${error}`);
      setIsImporting(false);
    }
  };

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div
        className="settings-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: "500px" }}
      >
        <div className="settings-header">
          <h2>Import Notes</h2>
          <button className="settings-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="settings-content">
          <div className="settings-section">
            <h3>Import from Files</h3>
            <p className="settings-description">
              Import notes from text files exported from Apple Notes or other apps.
            </p>
            <p className="settings-description" style={{ marginTop: "8px" }}>
              <strong>Supported formats:</strong> .txt, .md, .html, .rtf
            </p>

            <div
              style={{
                marginTop: "16px",
                padding: "16px",
                background: "rgba(0, 122, 255, 0.05)",
                borderRadius: "8px",
                border: "1px dashed rgba(0, 122, 255, 0.2)",
              }}
            >
              <p style={{ fontSize: "13px", color: "#666", marginBottom: "12px" }}>
                <strong>How to export from Apple Notes:</strong>
              </p>
              <ol style={{ fontSize: "12px", color: "#666", paddingLeft: "20px" }}>
                <li style={{ marginBottom: "6px" }}>
                  Open Apple Notes and select the notes you want to export
                </li>
                <li style={{ marginBottom: "6px" }}>
                  Drag selected notes to a Finder folder (creates .txt files)
                </li>
                <li>Click "Import Files" below and select those .txt files</li>
              </ol>
            </div>
          </div>

          {importStatus && (
            <div
              style={{
                marginTop: "16px",
                padding: "12px",
                background: importCount > 0 ? "rgba(52, 199, 89, 0.1)" : "rgba(0, 122, 255, 0.1)",
                borderRadius: "6px",
                fontSize: "13px",
                color: importCount > 0 ? "#34C759" : "#007AFF",
              }}
            >
              {importStatus}
            </div>
          )}

          <button
            className="download-model-btn"
            onClick={handleImport}
            disabled={isImporting}
            style={{ marginTop: "24px" }}
          >
            {isImporting ? "Importing..." : "Import Files"}
          </button>
        </div>
      </div>
    </div>
  );
}
