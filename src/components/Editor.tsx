import { useCallback, useEffect, useRef, useState, lazy, Suspense, memo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Play, Pause, X, SkipBack, SkipForward } from "lucide-react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Typography from "@tiptap/extension-typography";
import Underline from "@tiptap/extension-underline";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { format } from "date-fns";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  List,
  ListOrdered,
  ListChecks,
  Heading1,
  Heading2,
  Quote,
  Code,
  Highlighter,
  Undo,
  Redo,
  Trash2,
  Circle,
  Loader2,
  Download,
  Copy,
  MessageSquare,
  Sparkles,
  FileText,
} from "lucide-react";
import { useNoteStore } from "../store/useNoteStore";
import { useRecordingStore } from "../store/useRecordingStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { summarizeTranscript, summarizeTranscriptTwoPass } from "../lib/ai/summarize";

const RecordingOptions = lazy(() => import("./RecordingOptions"));
const ChatPanel = lazy(() => import("./ChatPanel"));

/** Parse a timestamp string */
function parseTimestamp(ts: string): Date {
  return new Date(ts.endsWith("Z") ? ts : ts + "Z");
}

/** Format a note date for the editor header */
function formatEditorDate(ts: string): string {
  const date = parseTimestamp(ts);
  return format(date, "MMMM d, yyyy") + " at " + format(date, "h:mm a");
}

/** Debounce helper */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function useDebouncedCallback<T extends (...args: any[]) => void>(
  fn: T,
  delay: number
): T {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  return useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((...args: any[]) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => fnRef.current(...args), delay);
    }) as unknown as T,
    [delay]
  );
}

/** Extract a plain-text preview from Tiptap JSON */
function extractPreview(json: Record<string, unknown>): string {
  let text = "";
  function walk(node: Record<string, unknown>) {
    if (node.text && typeof node.text === "string") {
      text += node.text + " ";
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child as Record<string, unknown>);
    }
  }
  walk(json);
  return text.trim().slice(0, 120);
}

/** Extract a title from Tiptap JSON */
function extractTitle(json: Record<string, unknown>): string {
  if (!Array.isArray(json.content) || json.content.length === 0) return "";
  const first = json.content[0] as Record<string, unknown>;
  let title = "";
  function walk(node: Record<string, unknown>) {
    if (node.text && typeof node.text === "string") {
      title += node.text;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child as Record<string, unknown>);
    }
  }
  walk(first);
  return title.trim().slice(0, 200);
}

/** Format elapsed time as M:SS */
function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/** Detect if content contains markdown syntax */
function hasMarkdownSyntax(json: Record<string, unknown>): boolean {
  let foundMarkdown = false;
  
  function walk(node: Record<string, unknown>) {
    if (node.text && typeof node.text === "string") {
      const text = node.text;
      // Check for common markdown patterns
      if (
        /^\#{1,6}\s/.test(text) ||           // Headers: # ## ###
        /\*\*[^*]+\*\*/.test(text) ||        // Bold: **text**
        /\*[^*]+\*/.test(text) ||            // Italic: *text*
        /\[.+\]\(.+\)/.test(text) ||         // Links: [text](url)
        /^[-*+]\s/.test(text) ||             // Lists: - * +
        /^\d+\.\s/.test(text) ||             // Ordered lists: 1.
        /^>\s/.test(text) ||                 // Blockquotes: >
        /`[^`]+`/.test(text) ||              // Inline code: `code`
        /~~[^~]+~~/.test(text)               // Strikethrough: ~~text~~
      ) {
        foundMarkdown = true;
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child as Record<string, unknown>);
        if (foundMarkdown) break;
      }
    }
  }
  
  walk(json);
  return foundMarkdown;
}

/** Convert markdown syntax to HTML for Tiptap */
function convertMarkdownToHtml(text: string): string {
  let html = text;
  
  // Headers (must be at start of line)
  html = html.replace(/^######\s(.+)$/gm, '<h6>$1</h6>');
  html = html.replace(/^#####\s(.+)$/gm, '<h5>$1</h5>');
  html = html.replace(/^####\s(.+)$/gm, '<h4>$1</h4>');
  html = html.replace(/^###\s(.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^##\s(.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^#\s(.+)$/gm, '<h1>$1</h1>');
  
  // Bold: **text** or __text__
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  
  // Italic: *text* or _text_ (but not part of **)
  html = html.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  html = html.replace(/(?<!_)_([^_]+)_(?!_)/g, '<em>$1</em>');
  
  // Strikethrough: ~~text~~
  html = html.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  
  // Inline code: `code`
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  
  // Links: [text](url)
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  
  // Blockquotes: > text
  html = html.replace(/^>\s(.+)$/gm, '<blockquote><p>$1</p></blockquote>');
  
  // Unordered lists: - * +
  html = html.replace(/^[-*+]\s(.+)$/gm, '<li>$1</li>');
  
  // Ordered lists: 1. 2. etc
  html = html.replace(/^\d+\.\s(.+)$/gm, '<li>$1</li>');
  
  // Wrap consecutive <li> in <ul> or <ol>
  html = html.replace(/(<li>.*<\/li>\n?)+/g, (match) => {
    return `<ul>${match}</ul>`;
  });
  
  // Paragraphs (lines that aren't already wrapped)
  const lines = html.split('\n');
  const wrappedLines = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('<h') || 
        trimmed.startsWith('<ul') || 
        trimmed.startsWith('<ol') || 
        trimmed.startsWith('<blockquote') ||
        trimmed.startsWith('<li')) {
      return trimmed;
    }
    return `<p>${trimmed}</p>`;
  });
  
  return wrappedLines.join('\n');
}

export default function Editor() {
  const activeNoteId = useNoteStore((s) => s.activeNoteId);
  const notes = useNoteStore((s) => s.notes);
  const updateNote = useNoteStore((s) => s.updateNote);
  const deleteNote = useNoteStore((s) => s.deleteNote);
  const updateNoteAudio = useNoteStore((s) => s.updateNoteAudio);

  const {
    setupState,
    setupError,
    downloadProgress,
    isRecording,
    isTranscribing,
    elapsed,
    liveSegments,
    lastRecordingPaths,
    recordingError,
    keepAudio,
    isCleaningLive,
    initialize,
    startRecording,
    stopRecording,
    clearRecordingError,
    cleanupLiveSegments,
  } = useRecordingStore();

  const aiProvider = useSettingsStore((s) => s.aiProvider);
  const getCurrentApiKey = useSettingsStore((s) => s.getCurrentApiKey);
  const hasApiKey = !!getCurrentApiKey();

  const [showRecordingOptions, setShowRecordingOptions] = useState(false);
  const [showColorPalette, setShowColorPalette] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summarizeError, setSummarizeError] = useState<string | null>(null);
  const [showChatPanel, setShowChatPanel] = useState(false);
  const [hasMarkdown, setHasMarkdown] = useState(false);
  const [showSummarizePrompt, setShowSummarizePrompt] = useState(false);
  
  // Audio player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  const highlightButtonRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedColorRef = useRef("#fdba74"); // Orange default - persists across notes

  const highlightColors = [
    { color: "#fdba74", label: "Orange" },
    { color: "#fef08a", label: "Yellow" },
    { color: "#f9a8d4", label: "Pink" },
    { color: "#c4b5fd", label: "Purple" },
    { color: "#a7f3d0", label: "Green" },
    { color: "#7dd3fc", label: "Blue" },
  ];

  // Ref for auto-scrolling live transcript
  const liveTranscriptRef = useRef<HTMLDivElement>(null);

  // Initialize recording system on mount
  useEffect(() => {
    initialize();
  }, [initialize]);

  // Listen for keyboard shortcut to toggle recording
  useEffect(() => {
    const handleToggleRecording = () => {
      handleRecordToggle();
    };

    window.addEventListener("toggle-recording", handleToggleRecording);
    return () => window.removeEventListener("toggle-recording", handleToggleRecording);
  }, [isRecording, setupState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-scroll live transcript when new segments arrive
  useEffect(() => {
    if (liveTranscriptRef.current && liveSegments.length > 0) {
      liveTranscriptRef.current.scrollTop = liveTranscriptRef.current.scrollHeight;
    }
  }, [liveSegments]);

  // Auto-cleanup live segments during recording
  useEffect(() => {
    if (!isRecording) return;

    const apiKey = getCurrentApiKey();
    if (!apiKey) {
      console.log("⚠️  Live cleanup disabled - no API key configured");
      return;
    }

    // Run cleanup every 5 seconds during recording
    const cleanupInterval = setInterval(() => {
      cleanupLiveSegments(apiKey, aiProvider);
    }, 5000);

    return () => clearInterval(cleanupInterval);
  }, [isRecording, aiProvider, getCurrentApiKey, cleanupLiveSegments]);

  const save = useDebouncedCallback(
    (id: number, json: Record<string, unknown>) => {
      const title = extractTitle(json);
      const preview = extractPreview(json);
      const content = JSON.stringify(json);
      updateNote(id, title, content, preview);
    },
    400
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Highlight.configure({
        multicolor: true,
      }),
      Image.configure({
        inline: true,
        allowBase64: true,
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          target: "_blank",
          rel: "noopener noreferrer",
        },
      }),
      Placeholder.configure({ placeholder: "Start writing..." }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Typography,
      Underline,
      Table.configure({ resizable: true }),
      TableRow,
      TableCell,
      TableHeader,
    ],
    onUpdate: ({ editor }) => {
      if (activeNoteId == null) return;
      const json = editor.getJSON() as Record<string, unknown>;
      save(activeNoteId, json);
    },
  });

  const activeNote = notes.find((n) => n.id === activeNoteId);

  // Load content when note changes
  useEffect(() => {
    if (!editor || !activeNote) return;
    let content: Record<string, unknown> | null = null;
    if (activeNote.content) {
      try {
        content = JSON.parse(activeNote.content);
      } catch {
        content = null;
      }
    }
    editor.commands.setContent(content ?? "", { emitUpdate: false });
    editor.commands.focus("end");
    
    // Check for markdown syntax
    if (content) {
      setHasMarkdown(hasMarkdownSyntax(content));
    } else {
      setHasMarkdown(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNoteId, editor]);

  // Debug and reset audio player when note changes
  useEffect(() => {
    if (activeNote?.audio_path) {
      console.log("🔊 Note has audio path:", {
        noteId: activeNote.id,
        path: activeNote.audio_path,
        pathLength: activeNote.audio_path.length,
      });
      setIsLoadingAudio(true);
    }
    // Reset player state when switching notes
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [activeNote?.id, activeNote?.audio_path]);

  // Keyboard shortcuts for audio player
  useEffect(() => {
    if (!activeNote?.audio_path) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle if not typing in editor
      if (e.target instanceof HTMLElement && 
          (e.target.isContentEditable || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        return;
      }

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          togglePlayPause();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          skipBackward();
          break;
        case 'ArrowRight':
          e.preventDefault();
          skipForward();
          break;
        case 'KeyS':
          if (e.shiftKey) {
            e.preventDefault();
            cyclePlaybackSpeed();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeNote?.audio_path, isPlaying, currentTime, duration, playbackRate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Detect markdown on content changes
  useEffect(() => {
    if (!editor) return;
    
    const checkMarkdown = () => {
      const json = editor.getJSON();
      setHasMarkdown(hasMarkdownSyntax(json));
    };
    
    editor.on('update', checkMarkdown);
    return () => {
      editor.off('update', checkMarkdown);
    };
  }, [editor]);

  // Handle recording toggle
  const handleRecordToggle = async () => {
    if (isRecording) {
      const transcript = await stopRecording();
      
      // Save audio path if keepAudio was enabled
      console.log("Audio save check:", { keepAudio, activeNoteId, lastRecordingPaths });
      if (keepAudio && activeNoteId && lastRecordingPaths) {
        // Store system audio path (primary meeting audio)
        const audioPath = lastRecordingPaths.system || lastRecordingPaths.mic;
        console.log("💾 Saving audio path:", audioPath);
        if (audioPath) {
          await updateNoteAudio(activeNoteId, audioPath);
          console.log("✅ Audio path saved to note", activeNoteId);
          
          // Verify the file exists
          try {
            const exists = await invoke<boolean>("file_exists", { path: audioPath });
            console.log(`📁 Audio file exists: ${exists}`);
          } catch (e) {
            console.error("Failed to verify audio file:", e);
          }
        }
      } else if (!keepAudio && lastRecordingPaths) {
        // Delete audio files if keepAudio is false
        try {
          if (lastRecordingPaths.system) {
            await invoke("delete_audio_file", { path: lastRecordingPaths.system });
          }
          if (lastRecordingPaths.mic) {
            await invoke("delete_audio_file", { path: lastRecordingPaths.mic });
          }
        } catch (e) {
          console.error("Failed to delete audio files:", e);
        }
      }
      
      // Insert transcript into editor (already cleaned during live recording)
      if (editor && transcript && transcript.segments.length > 0) {
        const html = formatTranscriptAsHtml(transcript);
        editor.chain().focus("end").insertContent(html).run();
        
        // Show summarize prompt after transcript is inserted
        if (getCurrentApiKey()) {
          setShowSummarizePrompt(true);
          // Auto-hide after 10 seconds
          setTimeout(() => setShowSummarizePrompt(false), 10000);
        }
      }
    } else {
      // Show recording options modal before starting
      setShowRecordingOptions(true);
    }
  };

  // Actually start recording (called from modal)
  const handleStartRecording = async () => {
    await startRecording();
  };

  /** Format transcript as HTML */
  const formatTranscriptAsHtml = (transcript: {
    segments: { start_ms: number; speaker: string; text: string }[];
  }): string => {
    if (transcript.segments.length === 0) return "";

    let html = "";
    
    // Sort segments by timestamp
    const sorted = [...transcript.segments].sort((a, b) => a.start_ms - b.start_ms);
    
    // Track unique system speakers for numbering (if we add diarization later)
    const systemSpeakerCount = new Map<string, number>();
    let nextSpeakerId = 1;
    
    for (const segment of sorted) {
      const timestamp = formatTimestamp(segment.start_ms);
      const isYou = segment.speaker === "mic";
      
      // Get speaker label
      let speakerLabel = isYou ? "You" : "Speaker";
      
      // If system audio and has speaker info (for future diarization)
      if (!isYou && segment.speaker !== "system") {
        if (!systemSpeakerCount.has(segment.speaker)) {
          systemSpeakerCount.set(segment.speaker, nextSpeakerId++);
        }
        speakerLabel = `Speaker ${systemSpeakerCount.get(segment.speaker)}`;
      }
      
      // Highlight your voice with yellow background
      if (isYou) {
        html += `<p><mark data-color="#fddd5c" style="background-color: #fddd5c; color: inherit;"><strong>[${timestamp}] ${speakerLabel}:</strong> ${segment.text.trim()}</mark></p>`;
      } else {
        html += `<p><strong>[${timestamp}] ${speakerLabel}:</strong> ${segment.text.trim()}</p>`;
      }
    }

    return html;
  };

  /** Format milliseconds as MM:SS */
  const formatTimestamp = (ms: number): string => {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  };

  /** Copy live transcript to clipboard */
  const copyLiveTranscript = async () => {
    if (liveSegments.length === 0) return;
    
    const sorted = [...liveSegments].sort((a, b) => a.start_ms - b.start_ms);
    const text = sorted
      .map((seg) => {
        const timestamp = formatTimestamp(seg.start_ms);
        const label = seg.speaker === "mic" ? "You" : "Participants";
        return `[${timestamp}] ${label}: ${seg.text.trim()}`;
      })
      .join("\n");

    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      console.error("Failed to copy transcript:", e);
    }
  };

  /** Extract plain text transcript from current note */
  const extractTranscriptFromNote = (): string | null => {
    if (!editor) return null;
    
    const json = editor.getJSON();
    let transcript = "";
    
    // Look for transcript sections (paragraphs with [MM:SS] timestamps)
    function walk(node: any) {
      if (node.type === "paragraph" && node.content) {
        const text = node.content
          .filter((n: any) => n.type === "text")
          .map((n: any) => n.text)
          .join("");
        
        // Check if this looks like a transcript line (has timestamp pattern)
        if (/\[\d+:\d{2}\]/.test(text)) {
          transcript += text + "\n";
        }
      }
      
      if (node.content) {
        for (const child of node.content) {
          walk(child);
        }
      }
    }
    
    walk(json);
    return transcript.trim() || null;
  };

  /** Audio player handlers */
  const togglePlayPause = () => {
    if (!audioRef.current) return;
    
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      const dur = audioRef.current.duration;
      console.log("✅ Audio loaded successfully. Duration:", dur);
      setDuration(dur);
      audioRef.current.playbackRate = playbackRate;
      setIsLoadingAudio(false);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setCurrentTime(0);
  };
  
  const handleAudioError = (e: React.SyntheticEvent<HTMLAudioElement, Event>) => {
    const error = e.currentTarget.error;
    console.error("❌ Audio loading error:", {
      code: error?.code,
      message: error?.message,
      path: activeNote?.audio_path,
      convertedSrc: activeNote?.audio_path ? convertFileSrc(activeNote.audio_path) : null,
    });
  };

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!audioRef.current) return;
    
    const rect = e.currentTarget.getBoundingClientRect();
    const percent = (e.clientX - rect.left) / rect.width;
    audioRef.current.currentTime = percent * duration;
  };

  const cyclePlaybackSpeed = () => {
    const speeds = [1.0, 1.25, 1.5, 1.75, 2.0];
    const currentIndex = speeds.indexOf(playbackRate);
    const nextSpeed = speeds[(currentIndex + 1) % speeds.length];
    setPlaybackRate(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  const skipBackward = () => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = Math.max(0, currentTime - 10);
  };

  const skipForward = () => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = Math.min(duration, currentTime + 10);
  };

  const downloadAudio = async () => {
    if (!activeNote?.audio_path) return;
    
    try {
      const fileName = `recording_${activeNote.id}_${Date.now()}.wav`;
      await invoke("save_audio_copy", {
        sourcePath: activeNote.audio_path,
        fileName
      });
    } catch (e) {
      console.error("Failed to download audio:", e);
    }
  };

  const removeAudio = async () => {
    if (!activeNoteId || !activeNote?.audio_path) return;
    
    try {
      // Delete the audio file
      await invoke("delete_audio_file", { path: activeNote.audio_path });
      // Update the note to remove audio reference
      await updateNoteAudio(activeNoteId, null);
      // Reset player state
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    } catch (e) {
      console.error("Failed to remove audio:", e);
    }
  };

  /** Handle summarize button click */
  const handleSummarize = async () => {
    const apiKey = getCurrentApiKey();
    if (!editor || !apiKey) return;
    
    setSummarizeError(null);
    
    const transcript = extractTranscriptFromNote();
    if (!transcript) {
      setSummarizeError("No transcript found in this note");
      return;
    }
    
    setIsSummarizing(true);
    
    try {
      // Use two-pass summarization for longer transcripts (>1000 words)
      const wordCount = transcript.split(/\s+/).length;
      const useTwoPass = wordCount > 1000;
      
      const result = useTwoPass
        ? await summarizeTranscriptTwoPass({
            provider: aiProvider,
            apiKey,
            transcript,
            meetingType: "auto",
          })
        : await summarizeTranscript({
            provider: aiProvider,
            apiKey,
            transcript,
            meetingType: "auto",
          });
      
      // Insert summary at end of note
      let html = "<h2>Meeting Summary</h2>";
      html += `<p>${result.summary}</p>`;
      
      if (result.keyPoints && result.keyPoints.length > 0) {
        html += "<h3>Key Points</h3><ul>";
        for (const point of result.keyPoints) {
          html += `<li>${point}</li>`;
        }
        html += "</ul>";
      }
      
      if (result.decisions && result.decisions.length > 0) {
        html += "<h3>Decisions</h3><ul>";
        for (const decision of result.decisions) {
          html += `<li>${decision}</li>`;
        }
        html += "</ul>";
      }
      
      if (result.actionItems && result.actionItems.length > 0) {
        html += "<h3>Action Items</h3><ul>";
        for (const item of result.actionItems) {
          html += `<li>${item}</li>`;
        }
        html += "</ul>";
      }
      
      if (result.nextSteps && result.nextSteps.length > 0) {
        html += "<h3>Next Steps</h3><ul>";
        for (const step of result.nextSteps) {
          html += `<li>${step}</li>`;
        }
        html += "</ul>";
      }
      
      editor.chain().focus("end").insertContent(html).run();
    } catch (error) {
      console.error("Summarization failed:", error);
      setSummarizeError(
        error instanceof Error ? error.message : "Failed to summarize transcript"
      );
    } finally {
      setIsSummarizing(false);
    }
  };

  /** Handle cleanup markdown button click */
  const handleCleanupMarkdown = () => {
    if (!editor) return;
    
    // Extract all text from the editor
    const json = editor.getJSON();
    let plainText = "";
    
    function extractText(node: any): void {
      if (node.type === "text" && node.text) {
        plainText += node.text;
      } else if (node.content) {
        for (const child of node.content) {
          extractText(child);
        }
        // Add newline after block elements
        if (node.type === "paragraph" || node.type === "heading") {
          plainText += "\n";
        }
      }
    }
    
    extractText(json);
    
    // Convert markdown to HTML
    const html = convertMarkdownToHtml(plainText.trim());
    
    // Replace editor content with converted HTML
    editor.chain().focus().clearContent().insertContent(html).run();
  };

  // Determine record button state
  const getRecordButtonState = () => {
    if (setupState === "downloading") {
      return { icon: <Download size={15} />, disabled: true, title: `Downloading model... ${Math.round(downloadProgress)}%` };
    }
    if (setupState === "error") {
      return { icon: <Circle size={15} />, disabled: true, title: setupError || "Setup failed" };
    }
    if (setupState !== "ready") {
      return { icon: <Circle size={15} />, disabled: true, title: "Initializing..." };
    }
    if (isRecording) {
      return { icon: <Circle size={15} className="recording-icon" />, disabled: false, title: "Stop recording" };
    }
    return { icon: <Circle size={15} />, disabled: false, title: "Start recording" };
  };

  const recordButton = getRecordButtonState();

  // Highlight button long-press handlers
  const handleHighlightMouseDown = () => {
    longPressTimerRef.current = setTimeout(() => {
      setShowColorPalette(true);
    }, 500); // 500ms long press
  };

  const handleHighlightMouseUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleHighlightClick = () => {
    // Only toggle if not showing palette (i.e., was a quick click)
    if (!showColorPalette) {
      editor?.chain().focus().toggleHighlight({ color: selectedColorRef.current }).run();
    }
  };

  const handleColorSelect = (color: string) => {
    selectedColorRef.current = color;
    editor?.chain().focus().toggleHighlight({ color }).run();
    setShowColorPalette(false);
  };

  // Close color palette when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        showColorPalette &&
        highlightButtonRef.current &&
        !highlightButtonRef.current.contains(e.target as Node)
      ) {
        setShowColorPalette(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showColorPalette]);

  // Handle chat panel note updates
  const handleChatNoteUpdate = useCallback((newContent: string) => {
    if (!activeNote || !editor) return;
    
    // Parse the new content and update the editor
    try {
      const contentJson = JSON.parse(newContent);
      editor.commands.setContent(contentJson);
    } catch (error) {
      console.error("Failed to update note from chat:", error);
    }
  }, [activeNote, editor]);

  if (activeNoteId == null) {
    return (
      <div className="editor-area">
        <div className="editor-titlebar" data-tauri-drag-region />
        <div className="empty-state">
          <span className="message">Select a note or create a new one</span>
        </div>
      </div>
    );
  }

  return (
    <div className="editor-area" style={{ display: "flex", flexDirection: "row", overflow: "hidden" }}>
      {/* Main editor section */}
      <div className="editor" style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Titlebar with integrated toolbar */}
        <div className="editor-titlebar" data-tauri-drag-region>
        <div className="editor-toolbar">
          <ToolbarButton
            icon={<Undo size={15} />}
            onClick={() => editor?.chain().focus().undo().run()}
            title="Undo"
          />
          <ToolbarButton
            icon={<Redo size={15} />}
            onClick={() => editor?.chain().focus().redo().run()}
            title="Redo"
          />
          <div className="toolbar-separator" />
          <ToolbarButton
            icon={<Heading1 size={15} />}
            active={editor?.isActive("heading", { level: 1 })}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
            title="Heading 1"
          />
          <ToolbarButton
            icon={<Heading2 size={15} />}
            active={editor?.isActive("heading", { level: 2 })}
            onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
            title="Heading 2"
          />
          <div className="toolbar-separator" />
          <ToolbarButton
            icon={<Bold size={15} />}
            active={editor?.isActive("bold")}
            onClick={() => editor?.chain().focus().toggleBold().run()}
            title="Bold"
          />
          <ToolbarButton
            icon={<Italic size={15} />}
            active={editor?.isActive("italic")}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            title="Italic"
          />
          <ToolbarButton
            icon={<UnderlineIcon size={15} />}
            active={editor?.isActive("underline")}
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
            title="Underline"
          />
          <ToolbarButton
            icon={<Strikethrough size={15} />}
            active={editor?.isActive("strike")}
            onClick={() => editor?.chain().focus().toggleStrike().run()}
            title="Strikethrough"
          />
          <div className="highlight-button-wrapper" ref={highlightButtonRef}>
            <ToolbarButton
              icon={<Highlighter size={15} />}
              active={editor?.isActive("highlight")}
              onClick={handleHighlightClick}
              onMouseDown={handleHighlightMouseDown}
              onMouseUp={handleHighlightMouseUp}
              onMouseLeave={handleHighlightMouseUp}
              title="Highlight"
            />
            {showColorPalette && (
              <div className="color-palette">
                {highlightColors.map(({ color, label }) => (
                  <button
                    key={color}
                    className="color-swatch"
                    style={{ backgroundColor: color }}
                    onClick={() => handleColorSelect(color)}
                    title={label}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="toolbar-separator" />
          <ToolbarButton
            icon={<List size={15} />}
            active={editor?.isActive("bulletList")}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            title="Bullets"
          />
          <ToolbarButton
            icon={<ListOrdered size={15} />}
            active={editor?.isActive("orderedList")}
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            title="Numbered"
          />
          <ToolbarButton
            icon={<ListChecks size={15} />}
            active={editor?.isActive("taskList")}
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
            title="Checklist"
          />
          <ToolbarButton
            icon={<Quote size={15} />}
            active={editor?.isActive("blockquote")}
            onClick={() => editor?.chain().focus().toggleBlockquote().run()}
            title="Quote"
          />
          <ToolbarButton
            icon={<Code size={15} />}
            active={editor?.isActive("codeBlock")}
            onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
            title="Code"
          />

          {/* Right side — record + summarize + chat + delete */}
          <div className="toolbar-right">
            {hasMarkdown && (
              <ToolbarButton
                icon={<FileText size={15} />}
                onClick={handleCleanupMarkdown}
                title="Clean up markdown"
              />
            )}
            <ToolbarButton
              icon={recordButton.icon}
              active={isRecording}
              onClick={handleRecordToggle}
              disabled={recordButton.disabled}
              title={recordButton.title}
              className={isRecording ? "recording" : ""}
            />
            {hasApiKey && (
              <>
                <ToolbarButton
                  icon={<Sparkles size={15} />}
                  onClick={handleSummarize}
                  disabled={isSummarizing || isRecording || isTranscribing}
                  title={isSummarizing ? "Summarizing..." : "Summarize"}
                />
                <ToolbarButton
                  icon={<MessageSquare size={15} />}
                  active={showChatPanel}
                  onClick={() => setShowChatPanel(!showChatPanel)}
                  title="Chat"
                />
              </>
            )}
            <ToolbarButton
              icon={<Trash2 size={15} />}
              onClick={() => {
                if (activeNoteId != null) deleteNote(activeNoteId);
              }}
              title="Delete"
            />
          </div>
        </div>
      </div>

      {/* Status banner — only shown when needed */}
      {setupState === "downloading" && (
        <div className="status-banner downloading">
          <Download size={14} />
          <span>Downloading transcription model...</span>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${downloadProgress}%` }} />
          </div>
          <span className="progress-text">{Math.round(downloadProgress)}%</span>
        </div>
      )}

      {isRecording && (
        <div className="status-banner recording">
          <div className="recording-dot" />
          <span>Recording</span>
          <span className="elapsed">{formatElapsed(elapsed)}</span>
          <button className="stop-btn" onClick={handleRecordToggle}>
            Stop
          </button>
        </div>
      )}

      {isTranscribing && (
        <div className="status-banner transcribing">
          <Loader2 size={14} className="spinner" />
          <span>Transcribing...</span>
        </div>
      )}

      {isCleaningLive && (
        <div className="status-banner transcribing">
          <Loader2 size={14} className="spinner" />
          <span>Cleaning up transcript...</span>
        </div>
      )}

      {isSummarizing && (
        <div className="status-banner transcribing">
          <Loader2 size={14} className="spinner" />
          <span>Summarizing with AI...</span>
        </div>
      )}

      {summarizeError && (
        <div className="status-banner error">
          <span>{summarizeError}</span>
          <button className="dismiss-btn" onClick={() => setSummarizeError(null)}>
            ✕
          </button>
        </div>
      )}

      {recordingError && (
        <div className="status-banner error">
          <span style={{ whiteSpace: "pre-line", lineHeight: "1.4", flex: 1 }}>
            {recordingError}
          </span>
          {(recordingError.toLowerCase().includes("permission") || 
            recordingError.toLowerCase().includes("screen recording")) && (
            <button
              className="settings-link-btn"
              onClick={async () => {
                await invoke("open_screen_recording_settings").catch(console.error);
              }}
              style={{
                padding: "4px 12px",
                borderRadius: "6px",
                border: "1px solid rgba(255, 59, 48, 0.3)",
                background: "white",
                color: "var(--danger)",
                fontSize: "12px",
                fontWeight: "500",
                cursor: "pointer",
                whiteSpace: "nowrap",
                marginRight: "8px",
              }}
            >
              Open Settings
            </button>
          )}
          <button className="dismiss-btn" onClick={clearRecordingError}>
            ✕
          </button>
        </div>
      )}

      {showSummarizePrompt && (
        <div className="summarize-prompt">
          <Sparkles size={18} />
          <span>Recording complete! Want to summarize this transcript?</span>
          <button 
            className="summarize-now-btn"
            onClick={() => {
              setShowSummarizePrompt(false);
              handleSummarize();
            }}
            disabled={isSummarizing}
          >
            {isSummarizing ? "Summarizing..." : "Summarize Now"}
          </button>
          <button 
            className="dismiss-btn" 
            onClick={() => setShowSummarizePrompt(false)}
          >
            ✕
          </button>
        </div>
      )}

      {/* Live transcript display during recording */}
      {isRecording && liveSegments.length > 0 && (
        <div className="live-transcript">
          <div className="live-transcript-header">
            <span>Live Transcript</span>
            <div className="live-transcript-actions">
              <span className="segment-count">{liveSegments.length} segments</span>
              <button
                className="copy-transcript-btn"
                onClick={copyLiveTranscript}
                title="Copy transcript"
              >
                <Copy size={12} />
              </button>
            </div>
          </div>
          <div className="live-transcript-content" ref={liveTranscriptRef}>
            {liveSegments.map((segment, index) => (
              <div 
                key={index} 
                className={`transcript-segment ${segment.speaker} ${segment.wasRecentlyUpdated ? 'updated' : ''}`}
              >
                <span className="speaker-label">
                  {segment.speaker === "mic" ? "You" : "Speaker"}:
                </span>
                <span className="segment-text">{segment.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Editor body */}
      <div className="editor-content">
        {activeNote && (
          <>
            <div className="editor-date-header">
              {formatEditorDate(activeNote.updated_at)}
            </div>
            {activeNote.audio_path && activeNote.audio_path.trim() && (
              <div className="custom-audio-player">
                <audio
                  ref={audioRef}
                  src={(() => {
                    // convertFileSrc expects the raw path (it handles encoding internally)
                    const converted = convertFileSrc(activeNote.audio_path);
                    console.log("🎵 Audio player rendering:", {
                      originalPath: activeNote.audio_path,
                      convertedSrc: converted,
                      noteId: activeNote.id
                    });
                    return converted;
                  })()}
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={handleLoadedMetadata}
                  onEnded={handleEnded}
                  onError={handleAudioError}
                  preload="metadata"
                  style={{ display: 'none' }}
                />
                
                {isLoadingAudio && duration === 0 ? (
                  <div className="audio-loading">
                    <Loader2 size={14} className="spinner" />
                    <span>Loading...</span>
                  </div>
                ) : (
                  <>
                    <button className="audio-skip-btn" onClick={skipBackward} title="Skip back 10s (←)">
                      <SkipBack size={14} />
                    </button>
                    
                    <button className="audio-play-btn" onClick={togglePlayPause} title={isPlaying ? "Pause (Space)" : "Play (Space)"}>
                      {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                    
                    <button className="audio-skip-btn" onClick={skipForward} title="Skip forward 10s (→)">
                      <SkipForward size={14} />
                    </button>
                    
                    <div className="audio-progress-container" onClick={handleSeek}>
                      <div className="audio-progress-bar">
                        <div 
                          className="audio-progress-fill" 
                          style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                    
                    <span className="audio-time">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                    
                    <button 
                      className="audio-speed-btn" 
                      onClick={cyclePlaybackSpeed}
                      title="Playback speed (Shift+S)"
                    >
                      {playbackRate}x
                    </button>
                    
                    <button className="audio-download-btn" onClick={downloadAudio} title="Download audio">
                      <Download size={14} />
                    </button>
                    
                    <button className="audio-remove-btn" onClick={removeAudio} title="Remove audio">
                      <X size={14} />
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
        <EditorContent editor={editor} />
      </div>

      {/* Recording Options Modal */}
      {showRecordingOptions && (
        <Suspense fallback={null}>
          <RecordingOptions
            onClose={() => setShowRecordingOptions(false)}
            onStartRecording={handleStartRecording}
          />
        </Suspense>
      )}
      </div>

      {/* Chat Panel (Floating) */}
      {showChatPanel && activeNote && (
        <Suspense fallback={null}>
          <ChatPanel
            noteId={activeNote.id}
            noteContent={activeNote.content}
            chatHistory={activeNote.chat_history}
            onClose={() => setShowChatPanel(false)}
            onUpdateNote={handleChatNoteUpdate}
          />
        </Suspense>
      )}
    </div>
  );
}

const ToolbarButton = memo(function ToolbarButton({
  icon,
  active,
  onClick,
  disabled,
  title,
  className,
  onMouseDown,
  onMouseUp,
  onMouseLeave,
}: {
  icon: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  className?: string;
  onMouseDown?: () => void;
  onMouseUp?: () => void;
  onMouseLeave?: () => void;
}) {
  const button = (
    <button
      className={`toolbar-btn ${active ? "active" : ""} ${className || ""}`}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseLeave}
      type="button"
      disabled={disabled}
      title={!disabled ? title : undefined}
    >
      {icon}
    </button>
  );

  // Wrap disabled buttons in a tooltip container
  if (disabled && title) {
    return (
      <div className="toolbar-btn-wrapper" data-tooltip={title}>
        {button}
      </div>
    );
  }

  return button;
});
