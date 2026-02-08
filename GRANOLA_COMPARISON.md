# Jot vs Granola - Feature Comparison

This document compares **Jot** (our open-source AI meeting notepad) with **Granola** (granola.ai), a popular commercial meeting notes app.

## Feature Comparison Table

| Feature | Jot | Granola | Notes |
|---------|-----|---------|-------|
| **Core Features** |
| Live transcription | ✅ | ✅ | Both support real-time transcription |
| AI summaries | ✅ | ✅ | Jot: 8 contextual prompts, Granola: Custom templates |
| Rich text editing | ✅ | ✅ | Both support formatting, highlights, lists |
| No meeting bots | ✅ | ✅ | Both record audio directly (no bot joins) |
| Dual audio (system + mic) | ✅ | ✅ | Capture both speakers and your voice |
| **Platform Support** |
| macOS | ✅ | ✅ | Both native macOS apps |
| Windows | ❌ | ✅ | Granola supports Windows |
| iOS/Mobile | ❌ | ✅ | Granola has iPhone app |
| Web app | ❌ | ✅ | Granola has web version |
| **AI Capabilities** |
| Custom templates | ❌ | ✅ | Granola has meeting type templates (1-on-1s, user interviews, etc.) |
| Chat with transcript | ❌ | ✅ | Granola lets you ask questions about the meeting |
| Post-meeting AI actions | ❌ | ✅ | Granola can write follow-up emails, list objections, etc. |
| Contextual prompts | ✅ | ✅ | Jot: 8 prompts (action items, Q&A, etc.) |
| **Integrations** |
| Slack | ❌ | ✅ | Granola can share to Slack channels |
| Notion | ❌ | ✅ | Granola can export to Notion |
| Email | ❌ | ✅ | Granola can email participants directly |
| CRM (Affinity, etc.) | ❌ | ✅ | Granola has CRM integrations |
| ATS (candidate notes) | ❌ | ✅ | Granola supports recruiting workflows |
| Public link sharing | ❌ | ✅ | Granola can create shareable links |
| **Import/Export** |
| Apple Notes import | ✅ | ❌ | Jot can import .txt/.md/.html/.rtf |
| Export to Markdown | ❌ | ❌ | Neither supports this yet |
| Export to PDF | ❌ | ❌ | Neither supports this yet |
| **Transcription** |
| Local Whisper models | ✅ | ❌ | Jot runs Whisper locally (privacy-first) |
| Cloud transcription | ❌ | ✅ | Granola uses cloud services |
| Multiple model sizes | ✅ | ❌ | Jot: Tiny/Base/Small models |
| Offline capability | ✅ | ❌ | Jot works offline after model download |
| **Privacy & Data** |
| Open source | ✅ | ❌ | Jot is MIT licensed |
| Local-first | ✅ | ❌ | Jot: Everything stored locally |
| No account required | ✅ | ❌ | Jot works without signup |
| API key (self-managed) | ✅ | ❌ | Jot: Bring your own OpenAI key |
| **User Experience** |
| Keyboard shortcuts | ✅ | ❌ | Jot: Cmd+R (record), Cmd+N (new), Cmd+Backspace (delete) |
| Multi-color highlights | ✅ (6 colors) | ✅ | Both support highlighting |
| Audio playback | ✅ | ❌ | Jot has embedded audio player |
| Error boundary | ✅ | ✅ | Both have crash protection |
| Permission helpers | ✅ | ✅ | Both guide users through macOS permissions |
| **Pricing** |
| Free tier | ✅ (fully free) | ✅ (limited) | Jot is completely free, Granola has free tier |
| Paid plans | ❌ | ✅ (~$20-30/mo) | Granola charges for unlimited meetings |
| Self-hosted | ✅ | ❌ | Jot can be built from source |

---

## What Jot Does Better

### 1. **Privacy & Open Source**
- **Fully open source** (MIT license) - audit the code, contribute features
- **Local-first architecture** - no data leaves your machine (except optional OpenAI summaries)
- **No account required** - works immediately, no signup flow
- **Bring your own API key** - you control your OpenAI costs

### 2. **Offline Transcription**
- **Whisper runs locally** - transcription works without internet
- **Multiple model sizes** - choose speed vs accuracy (Tiny: 74 MB, Small: 466 MB)
- **No cloud dependency** - transcripts never sent to third-party servers

### 3. **Apple Notes Integration**
- **Import existing notes** - drag .txt/.md/.html/.rtf files from Apple Notes
- **Familiar UI** - Apple Notes-inspired design (feels native)

### 4. **Cost**
- **Completely free** - no subscription, no limits
- **Self-managed costs** - only pay for OpenAI API usage (optional)

---

## What Granola Does Better

### 1. **Advanced AI Features**
- **Chat with transcript** - ask questions like "What was their budget?" or "List objections"
- **Custom templates** - pre-built formats for customer discovery, 1-on-1s, user interviews
- **Post-meeting actions** - auto-generate follow-up emails, blog posts, summaries
- **Better AI quality** - uses latest models with fine-tuned prompts

### 2. **Integrations & Sharing**
- **One-click sharing** - Slack, Notion, email, CRM, ATS
- **Public links** - share notes with anyone (URL)
- **Team workflows** - built for collaborative teams

### 3. **Platform Support**
- **Cross-platform** - macOS, Windows, iOS, Web
- **Mobile app** - iPhone app for phone calls and on-the-go meetings
- **Cloud sync** - access notes across devices

### 4. **Polish & UX**
- **More mature product** - used by top product teams (PostHog, Intercom, Vercel)
- **Better onboarding** - guided setup, tutorials
- **Faster summarization** - cloud-based processing is quicker

---

## Feature Roadmap (What Jot Could Add)

Based on Granola's strengths, here are high-value features for Jot:

### High Priority (Next 3 Months)
1. **Chat with transcript** - RAG-based Q&A using transcript + notes
2. **Custom templates** - Pre-built formats for common meeting types
3. **Export to Markdown/PDF** - Share notes outside the app
4. **Public link sharing** - Generate shareable URLs (optional cloud service)

### Medium Priority (3-6 Months)
5. **Slack integration** - Post notes to channels
6. **Notion integration** - Export to Notion pages
7. **Email sharing** - Send notes to participants
8. **Post-meeting AI actions** - Generate follow-up emails, action items

### Low Priority (6+ Months)
9. **Windows support** - Port to Windows (requires alternative to ScreenCaptureKit)
10. **iOS app** - Mobile version for phone calls
11. **Cloud sync** - Optional cloud backup (privacy-preserving)
12. **Team features** - Shared workspaces, permissions

---

## Positioning

**Jot** = Privacy-first, open-source alternative to Granola
- Best for: Developers, privacy-conscious users, offline workers, DIY enthusiasts
- Differentiators: Open source, local transcription, no account, free forever

**Granola** = Polished, team-focused AI meeting assistant
- Best for: Product teams, VCs, sales, user researchers, recruiting
- Differentiators: Advanced AI, integrations, cross-platform, mobile

---

## Competitive Advantages

### Jot's Moat
1. **Open source community** - Contributors can add features Granola won't
2. **Privacy guarantee** - Code is auditable, data stays local
3. **No vendor lock-in** - SQLite database, plain text exports
4. **Customizability** - Fork it, modify it, self-host it

### Granola's Moat
1. **Network effects** - Team features, sharing, integrations
2. **AI quality** - Fine-tuned models, better prompts
3. **Platform breadth** - Works everywhere (desktop, mobile, web)
4. **Brand/trust** - Used by top companies (social proof)

---

## Conclusion

**Use Jot if you want:**
- Free, open-source software
- Local transcription (privacy, offline)
- No account/subscription
- Apple Notes-like simplicity

**Use Granola if you want:**
- Advanced AI features (chat, templates, actions)
- Team collaboration (sharing, integrations)
- Cross-platform support (Windows, iOS, Web)
- Polished, battle-tested product

Both are excellent tools - Jot prioritizes **privacy and simplicity**, while Granola prioritizes **power and collaboration**.
