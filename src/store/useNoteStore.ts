import { create } from "zustand";
import type { Note } from "../lib/types";
import * as db from "../lib/db";

/** Sort notes: pinned first, then by updated_at descending. */
function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return b.is_pinned - a.is_pinned;
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
  });
}

interface NoteStore {
  notes: Note[];
  activeNoteId: number | null;
  searchQuery: string;
  isLoading: boolean;

  // Derived
  activeNote: () => Note | undefined;
  filteredNotes: () => Note[];

  // Actions
  init: () => Promise<void>;
  createNote: () => Promise<void>;
  selectNote: (id: number) => void;
  updateNote: (id: number, title: string, content: string, preview: string) => Promise<void>;
  updateNoteAudio: (id: number, audioPath: string | null) => Promise<void>;
  deleteNote: (id: number) => Promise<void>;
  togglePin: (id: number) => Promise<void>;
  duplicateNote: (id: number) => Promise<void>;
  setSearchQuery: (query: string) => void;
}

export const useNoteStore = create<NoteStore>((set, get) => ({
  notes: [],
  activeNoteId: null,
  searchQuery: "",
  isLoading: true,

  activeNote: () => {
    const { notes, activeNoteId } = get();
    return notes.find((n) => n.id === activeNoteId);
  },

  filteredNotes: () => {
    const { notes, searchQuery } = get();
    if (!searchQuery.trim()) return notes;
    const q = searchQuery.toLowerCase();
    return notes.filter(
      (n) =>
        (n.title || "").toLowerCase().includes(q) ||
        (n.preview || "").toLowerCase().includes(q)
    );
  },

  init: async () => {
    await db.initSchema();
    const notes = await db.getAllNotes();
    set({
      notes,
      activeNoteId: notes.length > 0 ? notes[0].id : null,
      isLoading: false,
    });
  },

  createNote: async () => {
    const note = await db.createNote();
    set((state) => ({
      notes: [note, ...state.notes],
      activeNoteId: note.id,
    }));
  },

  selectNote: (id) => {
    set({ activeNoteId: id });
  },

  updateNote: async (id, title, content, preview) => {
    await db.updateNote(id, title, content, preview);
    set((state) => ({
      notes: sortNotes(
        state.notes.map((n) =>
          n.id === id
            ? { ...n, title, content, preview, updated_at: new Date().toISOString() }
            : n
        )
      ),
    }));
  },

  updateNoteAudio: async (id, audioPath) => {
    await db.updateNoteAudio(id, audioPath);
    set((state) => ({
      notes: state.notes.map((n) =>
        n.id === id ? { ...n, audio_path: audioPath } : n
      ),
    }));
  },

  deleteNote: async (id) => {
    await db.deleteNote(id);
    set((state) => {
      const remaining = state.notes.filter((n) => n.id !== id);
      return {
        notes: remaining,
        activeNoteId:
          state.activeNoteId === id
            ? remaining.length > 0
              ? remaining[0].id
              : null
            : state.activeNoteId,
      };
    });
  },

  togglePin: async (id) => {
    const newPinned = await db.togglePin(id);
    set((state) => ({
      notes: sortNotes(
        state.notes.map((n) =>
          n.id === id ? { ...n, is_pinned: newPinned } : n
        )
      ),
    }));
  },

  duplicateNote: async (id) => {
    const note = await db.duplicateNote(id);
    set((state) => ({
      notes: sortNotes([note, ...state.notes]),
      activeNoteId: note.id,
    }));
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },
}));
