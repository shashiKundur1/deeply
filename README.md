# Deeply

A private AI counseling companion for Android. Voice or text sessions with **Dr. Elena** — a
clinically-grounded counselor persona specializing in intimacy, confidence, and desire — plus a
daily practice library, scheduling, and progress tracking. Single-user, device-local, no backend.

App id `com.shashidev.deeply` · target device: Samsung S23 FE.

## What it does

- **Sessions** — talk (Deepgram STT → Gemini → Cartesia TTS, with barge-in) or type. Same engine, same
  conversation; switch freely mid-session.
- **Session topics** — every regular session opens with a proposed focus, drawn from last session's
  next-focus, open homework, or your goals.
- **Long-life memory** — mem0 for durable facts, rolling in-session notes for hour-plus sessions,
  full transcripts on device.
- **Clinical knowledge base** — 96 open-licensed documents (SAMHSA TIP 34 + 35 in full, PMC
  sex-therapy papers, MI/OARS material) chunked to ~2,970 passages and embedded; retrieved per turn
  and woven into the prompt silently.
- **Daily practice** — 14 guided exercises (breathing orb, 5-4-3-2-1, body scan, thought record,
  sensate-focus-informed touch windows, urge surfing, self-compassion break…). Three chosen per day,
  biased toward what your recent sessions were about.
- **Calendar & scheduling** — recurring session rules with local notifications; day detail shows what
  happened and what's planned.
- **Progress** — mood curve, 12-week practice heatmap, topic bars, streaks, wins, and a weekly
  letter from Dr. Elena grounded in your real week.
- **Safety** — crisis phrasing is intercepted before the model is ever called and answered with a
  fixed script plus real helplines.

## Architecture

The conversation loop lives in a framework-free state machine. All IO is injected, so the entire
loop is testable in node with fakes — no browser, no device.

```
  React screens (Home · Session · Practice · Calendar · Progress · Settings · Details · System)
                                  │
                          SessionEngine  (lib/engine.ts)
             idle → listening → thinking → speaking → listening …
                                  │
   ┌────────────┬─────────────────┼──────────────────┬──────────────┐
   │            │                 │                  │              │
 llmStream   recall/memorize   SpeakPort       sentenceChunks     emit
   │            │                 │                  │              │
counselor.ts  mem0.ts + kb.ts  cartesia.ts      cartesia.ts    store + UI
(prompt build) (facts + corpus) (TTS WS)                       (persist/render)
                                  ▲
                            deepgram.ts (STT WS) feeds sttInterim / sttFinal / sttUtteranceEnd
```

`engine.ts` never imports React, Capacitor, or fetch. `counselor.ts` builds the system prompt from
the knowledge pack (`knowledge.ts`), long-term memories, retrieved clinical passages, prior session
records, open homework, and today's topic.

## Stack

React 19 · TypeScript · Vite · Capacitor 8 (Android, minSdk 24 / target 36).
Gemini `gemini-3.7-flash` (chat, JSON extraction) and `gemini-embedding-001` (768-d retrieval) ·
Deepgram `nova-3` live STT · Cartesia `sonic-3.5` TTS · mem0 v3 for long-term memory.
All calls are client-side; keys ship in the APK (accepted tradeoff for a single-user private app).

## Develop

```bash
cd app
npm install
npx vite --port 5199        # dev server
```

Keys live in `solace/.env` (gitignored). `app/.env.local` mirrors them with `VITE_` prefixes:
`VITE_GEMINI_API_KEY`, `VITE_DEEPGRAM_API_KEY`, `VITE_CARTESIA_API_KEY`, `VITE_MEM0_API_KEY`.

Dev-only screen shortcut for captures: `?screen=practice|calendar|progress|settings|homework|wins|activity:<id>|crash`.

## Test — program level, always

Functionality is verified in the terminal, not through the UI. The UI phase is for layout and
refinement only.

```bash
./tests/run.sh          # offline suites (no API calls)
./tests/run.sh live     # + live-API suites (KB retrieval, KB-grounded chat, emotion balance)
```

| Suite | What it locks down |
|---|---|
| `engine.test.mjs` | turn linearity, busy gating, barge-in, crisis path, STT commit, marathon + notes cadence, start()-entered sessions, failure recovery, TTS ordering, teardown |
| `activities.test.mjs` | activity schema, daily plan determinism + topic bias, streaks, heatmap grid |
| `notifyplan.test.mjs` | notification expansion, id uniqueness/range, gating flags |
| `core.test.mjs` | sentence chunker, crisis regex, store corruption/type sanitation, resume selection |
| `kb.test.mjs`, `kb-probes.test.mjs` | retrieval quality against the real embedded corpus |
| `kbchat.test.mjs` | KB-grounded reply judged for accuracy, plain language, no source-citing |
| `emotion.test.mjs` | emotional register matching across five client states, LLM-judged |

`tests/build.sh` bundles the app's modules for node with esbuild, stubbing `@capacitor/core` and
`react`. Tests import those bundles — the real shipped code, not a copy.

## Build the APK

```bash
cd app
npx vite build
npx cap sync android
cd android
JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home ./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

`android/local.properties` needs `sdk.dir=/opt/homebrew/share/android-commandlinetools`
(platform `android-36` installed). Gradle's toolchain requires JDK 21; JDK 17 alone fails.

## Knowledge base pipeline

```bash
node kb-pipeline/build-kb.mjs     # chunk corpus → embed → app/src/assets/kb/
```

Writes `chunks.json` (~4 MB), `vectors.bin` (~9 MB, L2-normalized Float32), and `meta.json`.
Retrieval at runtime: embed the user's turn, cosine top-k with a 0.55 floor, one passage per
document, ≤1,600 characters of context. Failures are swallowed — the KB can never break a session.

## Design system

Four themes, switchable in Settings, defined as tokens in `theme.css`:
**dawn** (warm paper, default) · **sage** (green calm) · **dusk** (warm espresso) · **midnight**
(neutral dark). Light themes use borderless cards with a warm ambient shadow; dark themes use
hairline borders and surface steps instead.

Type: **Chillax** display + **Hanken Grotesk** body, both bundled offline.
Radii 10 / 16 / 22 / 28 / full · 480 px content container · spring motion (`--spring`) on every
interactive surface · safe-area insets via `--sat` / `--sab`.

## Layout

```
solace/
├── app/                  # the application
│   ├── src/lib/          # engine, counselor, knowledge, kb, cartesia, deepgram, mem0, store,
│   │                     # activities, notifyplan, backnav, sound, engine ports
│   ├── src/screens/      # Home, Session, Practice, Player, Calendar, Progress, Details,
│   │                     # Settings, Onboarding, System
│   ├── src/assets/kb/    # embedded corpus (generated)
│   ├── tests/            # program-level suites + esbuild harness
│   └── android/          # Capacitor Android project
├── brand/                # generation scripts + source art, icons, sounds
├── kb-pipeline/          # corpus chunking + embedding
└── docs/CHECKLIST.md     # what's built, what's blocked
```
