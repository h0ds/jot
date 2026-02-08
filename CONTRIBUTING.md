# Contributing to Jot

Thanks for your interest in contributing! This guide will help you get started.

## Development Setup

1. **Prerequisites**
   - macOS 10.15+ (ScreenCaptureKit is macOS-only)
   - Node.js 22.x (use nvm: `nvm use 22`)
   - Rust 1.93+
   - CMake (`brew install cmake`)
   - pnpm (`npm install -g pnpm`)

2. **Clone and Install**
   ```bash
   git clone https://github.com/yourusername/jot.git
   cd jot
   nvm use 22
   pnpm install
   ```

3. **Start Dev Server**
   ```bash
   ./dev.sh
   # Or manually:
   export MACOSX_DEPLOYMENT_TARGET=10.15
   pnpm tauri dev
   ```

## Project Structure

```
jot/
├── src/                        # React frontend
│   ├── components/             # UI components
│   │   ├── Sidebar.tsx         # Note list, search, groups
│   │   ├── Editor.tsx          # Tiptap rich text editor
│   │   ├── Toolbar.tsx         # Formatting buttons
│   │   ├── Settings.tsx        # API key, model download
│   │   └── RecordingOptions.tsx # Audio source picker
│   ├── store/                  # Zustand state management
│   │   ├── useNoteStore.ts     # Notes CRUD, SQLite
│   │   ├── useRecordingStore.ts # Recording state, transcription
│   │   └── useSettingsStore.ts  # Settings persistence
│   ├── lib/
│   │   └── openai.ts           # AI summarization (8 prompts)
│   └── index.css               # Design system (CSS vars)
├── src-tauri/                  # Rust backend
│   ├── src/
│   │   ├── audio.rs            # ScreenCaptureKit audio recording
│   │   ├── transcribe.rs       # Whisper model download/init
│   │   ├── live_transcribe.rs  # Live chunked transcription
│   │   └── lib.rs              # Tauri commands
│   └── tauri.conf.json         # App configuration
└── package.json                # Frontend dependencies
```

## Code Style

### TypeScript/React
- **Strict mode**: All TypeScript errors must be fixed
- **Functional components**: Use hooks, not class components
- **Memoization**: Use `useMemo`/`memo` for expensive computations
- **Imports**: Relative paths, group by type (React, libraries, local)
- **Comments**: Explain WHY, not WHAT (code should be self-explanatory)

**Example:**
```tsx
// ❌ Avoid
const MyComponent = (props: any) => {
  const data = props.data.map(x => x.value) // Process data
  return <div>{data}</div>
}

// ✅ Prefer
interface MyComponentProps {
  data: Array<{ value: string }>
}

const MyComponent = memo(({ data }: MyComponentProps) => {
  // Memoize expensive computation to prevent re-renders
  const processedData = useMemo(
    () => data.map(item => item.value),
    [data]
  )
  return <div>{processedData}</div>
})
```

### Rust
- **Error handling**: Use `Result<T, String>` for Tauri commands
- **Logging**: Use `println!` for debug, keep production clean
- **Safety**: Prefer safe Rust, document any `unsafe` blocks
- **Async**: Use Tauri's async runtime, not blocking calls

**Example:**
```rust
// ❌ Avoid
#[tauri::command]
fn get_data() -> String {
  let data = std::fs::read_to_string("file.txt").unwrap();
  data
}

// ✅ Prefer
#[tauri::command]
async fn get_data() -> Result<String, String> {
  std::fs::read_to_string("file.txt")
    .map_err(|e| format!("Failed to read file: {}", e))
}
```

## Design System

### Colors
- **Primary**: Orange (#FD3200)
  - Backgrounds: 4-12% opacity
  - CTAs: Solid color
- **Secondary**: Gray (#6B7280, #9CA3AF, #D1D5DB)
- **Highlights**: Yellow, Orange, Pink, Purple, Green, Blue

### Typography
- **Fonts**: Native macOS fonts (`-apple-system`, SF Pro Text)
- **Sizes**: 12px (small), 13px (body), 14px (headings)
- **Weight**: 400 (normal), 500 (medium), 600 (semibold)

### Spacing
- **Base unit**: 8px
- **Gaps**: 8px, 12px, 16px, 24px
- **Border radius**: 6px (small), 8px (medium), 10px (large)

### Layout
- **Sidebar**: 240px wide, 32px titlebar
- **Editor**: Generous padding (24px), max-width for readability
- **Aesthetic**: Apple Notes-inspired (clean, minimal, professional)

## Adding a New Feature

1. **Check existing patterns** - Read similar components first
2. **Update stores if needed** - Add state to appropriate Zustand store
3. **Create UI components** - Follow design system
4. **Add Tauri commands** (if backend needed)
5. **Test thoroughly** - TypeScript check, lint, manual testing
6. **Update documentation** - README, inline comments

**Example: Adding a new sidebar button**

```tsx
// 1. Check existing patterns in Sidebar.tsx
// 2. Add state to useNoteStore.ts if needed
// 3. Create button following existing style:

<button
  onClick={handleAction}
  className="flex items-center gap-2 px-3 py-1.5 rounded-md 
             text-sm text-gray-700 hover:bg-gray-100 
             transition-colors"
>
  <Icon size={16} />
  Button Text
</button>
```

## Testing

### Before Committing
```bash
# TypeScript check (must pass)
pnpm tsc --noEmit

# Lint (must pass)
pnpm lint

# Build (must succeed)
pnpm build

# Rust check (must pass)
cd src-tauri && cargo check
```

### Manual Testing Checklist
- [ ] Create/edit/delete notes
- [ ] Record audio (system + mic)
- [ ] Live transcription works
- [ ] AI summarization works
- [ ] Import files (.txt, .md)
- [ ] Keyboard shortcuts (Cmd+N, Cmd+R, Cmd+Backspace)
- [ ] Settings persist after restart
- [ ] Error handling (missing API key, permission denied, etc.)

## Commit Messages

Use descriptive, human-readable messages that explain WHY, not WHAT.

**Format:**
```
<type>: <description>

[optional body explaining reasoning]
```

**Types:**
- `feat:` - New feature
- `fix:` - Bug fix
- `refactor:` - Code refactoring (no behavior change)
- `perf:` - Performance improvement
- `docs:` - Documentation only
- `chore:` - Build process, dependencies

**Examples:**

❌ **Avoid generic AI-style:**
```
feat: Add feature for handling updates
fix: Resolve compilation errors in multiple files
refactor: Improve code organization
```

✅ **Prefer specific human-style:**
```
feat: add Cmd+R keyboard shortcut for recording toggle
fix: model detection now checks user's selected model (not hardcoded to Tiny)
refactor: extract audio source picker into RecordingOptions component
```

## Pull Request Process

1. **Fork the repository** and create a feature branch
   ```bash
   git checkout -b feat/my-feature
   ```

2. **Make your changes** following code style guidelines

3. **Test thoroughly** (see Testing section above)

4. **Commit with descriptive messages**
   ```bash
   git add .
   git commit -m "feat: add drag-and-drop file import"
   ```

5. **Push to your fork**
   ```bash
   git push origin feat/my-feature
   ```

6. **Create Pull Request** on GitHub
   - Describe what the PR does
   - Explain WHY (motivation, use case)
   - List any breaking changes
   - Add screenshots for UI changes

7. **Wait for review** - Maintainers will review and provide feedback

## Common Issues

### "Model not downloaded" error persists
- Check `~/Library/Application Support/com.jot.app/models/` for .bin files
- Model names: `ggml-tiny.bin` (74 MB), `ggml-base.bin` (142 MB), `ggml-small.bin` (466 MB)
- Re-download in Settings if corrupted

### CMake build errors
```bash
# Ensure CMake is installed
brew install cmake

# Set deployment target
export MACOSX_DEPLOYMENT_TARGET=10.15

# Clean and rebuild
cd src-tauri
cargo clean
cd ..
pnpm tauri dev
```

### Permission errors
- Grant Screen Recording permission: System Settings > Privacy & Security > Screen Recording
- Restart Jot after granting permission
- macOS doesn't allow apps to re-prompt (OS limitation)

### Port 5173 already in use
```bash
# Kill existing dev server
lsof -ti:5173 | xargs kill -9

# Or use dev.sh (does this automatically)
./dev.sh
```

## Questions?

- **Issues**: https://github.com/yourusername/jot/issues
- **Discussions**: https://github.com/yourusername/jot/discussions

Thanks for contributing! 🎉
