# Story Library on GitHub Pages: rebuild plan

Goal: the same Story Library app, running as a static website on GitHub Pages that you add to your iPhone Home Screen. Gemini writes the narration, called straight from the phone with your own Google AI Studio key. Everything you make or play is saved on the phone. Nothing about how the app looks or plays should be lost.

## 1. Approach: keep the app, swap the platform underneath

The current app talks to Claude's platform in exactly one place: `caps()` in `js/store.js`, which asks `window.claude.use()` for five services. Everything else is ordinary JavaScript.

| Service | Used for | Replacement in the new app |
|---|---|---|
| `db` | Every saved story, playthrough, memory bank, queue (`doc(path).get/set/delete`) | IndexedDB on the phone, same paths and the same chunked, crash-safe save format (`Store` keeps working unchanged) |
| `sample` | Narrator turns (streaming), OOC questions, memory and wiki jobs (`sample.json`) | Gemini API, streaming (`streamGenerateContent?alt=sse`), with the same call shape: messages in, `{text, truncated}` out, `onText` while streaming, `signal` to stop, JSON mode for background jobs |
| `assets` | Portraits, place pictures, covers (`upload(blob)`, served at `/_blob/<id>`) | Image blobs kept in IndexedDB; `imgUrl()` hands out on-device picture links |
| `downloads` | Saving a story file | The phone's Share / Save to Files sheet |
| `user` | Picks the storage folder | A fixed local id |

A new file, `js/platform.js`, provides `window.claude.use()` with these five. Because the rest of the code only ever sees the same interface, every feature keeps working without being rewritten, which is the main protection against losing anything.

## 2. What changes on purpose

- **Models:** the model list becomes Gemini models, read live from your key so new ones show up by themselves. Background jobs (summaries, wiki, keywords, titles, recall) default to a cheaper Flash model; the narrator defaults to the strongest model your key offers. Old saved model choices map over automatically.
- **Settings → Gemini:** API key (stored only on the phone, hidden after saving), "Test key" button, default narrator model, background-job model, safety filter level, and an estimate of the cost of the last reply.
- **Messages that mention claude.ai** ("open the app from your claude.ai account…") are rewritten for Gemini (no key, bad key, quota reached, blocked by Gemini's safety filter, network down).
- **Change cards from Claude:** I can no longer write to your phone's storage. Instead I put change files in the website's `changes/` folder; the app checks it when it opens and shows the same cards with Apply / Dismiss. Because the repository is public, change files are encrypted with a passphrase you set in the app (I need the same passphrase to make them). Applied cards are remembered on the phone.
- **Backup and restore:** one button in Settings saves everything (stories, playthroughs, memory, wiki, pictures) to a single file you can keep in iCloud Drive, and one button restores it. This is the safety net for a phone-only app; it lives in Settings, not on stories.
- **Works offline:** after the first visit the app opens from the Home Screen with no connection; only the narrator needs internet.

## 3. Moving your current stories over

1. Add an **Export everything** button to the current Claude app. It packs all four stories, every playthrough (messages, memory, wiki, memory banks, canon, settings) and every picture they use into one backup file, using the same format as the new app's backup.
2. Save that file to Files / iCloud Drive.
3. Open the new app → Settings → Restore → pick the file.
4. The new app checks counts (stories, playthroughs, messages, pictures) against what the export reported and shows any mismatch.

The current app is left untouched otherwise and keeps working until you're happy with the new one.

## 4. Feature checklist (everything the current app does)

Each item is checked by test before a phase is called done.

**Library and stories**
- [x] Library grid with covers, tags, tagline; Continue row of recent playthroughs
- [x] Story page: blurb, expandable opening blurbs (Read more), Tips, playthroughs listed at the top, cast
- [x] New story, duplicate, delete; legacy save import
- [x] Self-test and storage banner

**Story editor (all tabs)**
- [x] Profile: title, tagline, tags, cover upload / remove
- [x] Story: guideline, plot, direction (hidden plan), reminder, style samples (up to 3)
- [x] Cast: full name, short name, role, appearance, personality, speech, background, secret, blurb, portraits per mood, add / remove
- [x] World: keywords with "also matches" and "always on"
- [x] Places: id, name, also-matches, description, picture
- [x] Stats: name, icon, unit, min, max (empty = no cap), start, biggest change per scene, current-value pools, top-bar toggle, levels (at, name, prompt), INFO box template, currency (name, symbol, start, prices note, gold/silver/copper denominations), relationship scale (min, max, start, levels)
- [x] Openings: title, first scene, note, suggested first moves, date, time, weekday, location
- [x] Personas (player characters)

**Play screen**
- [x] OOC-style top stats bar with tap-to-open Stats panel (levels open only when tapped)
- [x] Status line (date | time | weekday | location) and Scene panel
- [x] Reader: 「」 narration, `Name | "…"` dialogue with 💬, sounds in single quotes, phone texts, growth notices in a quote box, portraits by mood (1–3 per scene), place pictures, place backdrop
- [x] INFO box under the latest reply (template placeholders, separators)
- [x] Change pills (relationship, stat, item, money) that wrap
- [x] Choice chips with edit (pencil) and send (↑)
- [x] Thinking timer with seconds; live streaming without image flicker; no automatic scrolling except after sending
- [x] Message tools: Edit, Regenerate, Lock as canon, Delete (Copy and Branch here stay removed)
- [x] Undo bar, Retry / Keep for failed replies, Continue, Look, OOC questions, slash commands and custom commands, goals
- [x] Context viewer (what the narrator was sent)

**Character sheet and progress**
- [x] Stats with current/max pools, uncapped stats, per-scene caps, levels
- [x] Skills, items, custom sections (Rank, Affiliation, Title, Quests, Condition)
- [x] Money in decimal gold with denominations
- [x] Relationships: -50 to 100 scale, blurbs, history log, relationship panel

**Memory and wiki**
- [x] Chapters (20 messages), arcs, saga; detail levels; "context is full / Summarize now"
- [x] Archivist (wiki updates every N replies), continuity checks and ideas, keywords, titles, recall
- [x] Wiki screens: characters (known / hidden), side characters, places, log, menu; memory banks
- [x] Pause background jobs; per-job model choice

**Settings (per playthrough)**
- [x] Narrator model, reply length, standing rule, guidance for next reply, Continue-may-act, pause jobs, archivist every N, checks every N

**Narrator prompt (unchanged wording)**
- [x] Shared rules: basic rules, output format, house style (endings, voice, soul, payoffs, aha moments, pet phrases), safety rule
- [x] Each story's guideline, cast, keywords, places, stats and levels, INFO template, style samples, memory sections

**Change cards**
- [x] All card types: story edits, transcript import, stat, rel, canon, edit, delete-one, delete-from, replace-lines, review-lines, settings, threads

## Status (Dec 20)

All checklist items carried over unchanged and pass the automated checks with a stand-in Gemini. Done beyond the original plan:
- Settings → Gemini: key test, model lists from your key, narrator and background models, safety level, thinking level (light / deep), last-reply tokens and cost estimate, monthly estimate.
- Settings → From Claude: encrypted deliveries (stories, change cards) from `changes/`, loaded automatically on open.
- Settings → Backup: whole-app backup and restore; restore also accepts the old app's per-story move files.
- Old app: Settings → Move to the new app (one file per story, or Send everything to Claude).
- Update bar when a new version of the app has downloaded.
Still only testable by you: real Gemini replies.

## 5. Phases

**Phase 1 (this session, Opus):** repository and GitHub Pages; `platform.js` (IndexedDB storage, Gemini streaming and JSON, pictures, file save); Gemini settings with key test; offline Home Screen app; backup and restore; full automated test pass of the checklist with a pretend Gemini.

**Phase 2:** Export everything in the current app; restore into the new app with count checks; encrypted change cards from the repository; wording that still mentions claude.ai.

**Phase 3 (Sonnet is fine):** tuning the narrator for Gemini (safety level, thinking budget, reply length), iPhone layout pass, cost estimate display, any gaps you find while playing.

## 6. What I can't test from here

My sandbox can't reach Google, so real Gemini replies are tested by you. Everything else is tested here with a stand-in that streams fake replies in the same format.
