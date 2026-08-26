# Jot

A hyper-lightweight Gmail client in a Notes-style desktop shell (Tauri + React).

## Features

- Connect one Gmail account via Google OAuth (PKCE)
- Inbox list with unread emphasis, date groups, and system-tray unread count
- Sandboxed HTML reader, attachments, compose / reply / reply-all / forward
- Background fetch every minute with desktop notifications for new unread mail
- Local SQLite cache for snappy list loads
- Tokens stored locally with `tauri-plugin-store`

## Stack

- React 19 + TypeScript + Vite 7 + Tailwind v4
- Tauri 2 (Rust)
- SQLite via `tauri-plugin-sql`
- Zustand
- Gmail API

## Setup

### Requirements

- Node.js 22.x
- pnpm
- Rust (for Tauri)
- A Google Cloud project with **Gmail API** enabled and an OAuth **Desktop** client

### OAuth redirect URI

Add this to your Google Cloud OAuth client:

```
http://127.0.0.1:42813/
```

For Vite-only web testing (`pnpm dev`), also add:

```
http://localhost:5173/
```

Add your Google account as a test user while the consent screen is in Testing.

### Develop

```bash
pnpm install
pnpm tauri dev
```

Web UI only (OAuth uses the page origin redirect):

```bash
pnpm install
pnpm dev
```

In Settings, paste your Client ID (and Client Secret if your client has one), then **Connect Gmail**.

## Shortcuts

Press `?` in the app for the full list. Common ones:

- `Ctrl+N` — compose
- `Ctrl+R` — refresh inbox
- `/` — search (Enter searches Gmail)
- `R` / `A` / `F` — reply / reply all / forward
- `E` — archive
- `J` / `K` — next / previous

## License

MIT
