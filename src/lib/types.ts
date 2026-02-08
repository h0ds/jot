export interface Note {
  id: number;
  title: string;
  content: string; // Tiptap JSON stored as string
  preview: string; // plain-text preview for sidebar
  is_pinned: number; // 0 or 1
  audio_path: string | null; // Path to recording file (if kept)
  created_at: string;
  updated_at: string;
}
