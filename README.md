<div align="center">

<img src="app/src/assets/logo-mark.png" alt="Deeply" width="132" height="132">

# Deeply

**A private AI counselling companion that runs on your phone and remembers you.**

Voice-first sessions with a clinically-grounded counsellor who keeps her own notes,
builds a picture of who you are, and prepares for your next session while you are away.

<sub>Android · React 19 · Capacitor 8 · Gemini Live · everything on-device</sub>

</div>

---

## What it is

Deeply is a single-user counselling app. You talk, she answers — out loud, in about a
second, over one live audio socket, with no transcription hop in the middle. She
remembers what you told her three weeks ago, notices when you have stopped doing the
thing you agreed to, and comes to each session with something specific she wants to get to.

It is built for one person on one phone. There is no server, no account, and no
dashboard. Your sessions, your notes and the map she builds of you live in your
device's storage and nowhere else.

> **This is not a medical device and it is not a therapist.** It is a self-reflection
> tool. Crisis phrasing is intercepted before any model is called and answered with a
> fixed script and real helpline numbers, but it is not a substitute for a clinician or
> emergency services.

## What it does

| | |
|---|---|
| **Live voice** | Microphone straight into Gemini's Live API. She hears you as you speak and starts answering the moment you stop — measured at 0.6–1.0 s to the first word. Talk over her and she stops. |
| **On-device memory** | Facts are extracted from what you say — while you are still saying it — deduplicated, and kept on the phone. Nothing personal is stored on anyone's server. |
| **Personality Matrix** | A rotatable, zoomable map of what she understands about you. Every point is backed by something you actually said; tap one to read what it is built on. |
| **Between-sessions agent** | With the app closed, she tidies her notes, redraws the map, and decides what the next session is for. |
| **Guided practice** | Fourteen exercises with real timers and a synthesised ambient bed. She can start one mid-call and talk you through it while the app keeps the clock. |
| **Clinical knowledge base** | 92 open-licensed documents (SAMHSA TIP 34 & 35, PMC sex-therapy papers, MI/OARS material) chunked to ~2,970 passages, embedded, and retrieved on device. |
| **The rest** | Session scheduling with local notifications, a mood curve, a 12-week practice heatmap, streaks, homework, and a weekly letter grounded in your real week. |

## How it fits together

The conversation loop is a framework-free state machine with every piece of IO
injected, so the whole thing runs headlessly in Node against fakes — no browser, no
device, no API keys.

```
  React screens (Home · Session · Practice · Calendar · Progress · Matrix · Settings)
                                  │
                          SessionEngine  (lib/engine.ts)
             idle → listening → thinking → speaking → listening …
                                  │
   ┌───────────────┬──────────────┴───────┬─────────────────┬──────────────┐
   │               │                      │                 │              │
 LiveVoice     memory.ts            personality.ts       agent.ts        kb.ts
 one socket:   facts, on device,    the trait graph,     prepares the    2,970
 mic in,       learned while        evidence-linked      next session    embedded
 voice out     you are talking                          while closed    passages
   │                                                          │
   └── Gemini Live API                          background runner (WorkManager)
```

`engine.ts` never imports React, Capacitor or `fetch`. `counselor.ts` assembles the
system prompt from the persona, her notes, the trait graph, her session brief, prior
session summaries, open homework and retrieved clinical passages.

## Running it locally

### You will need

- **Node 20+** (developed on 22.20)
- A **Gemini API key** — free at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). This is the only key you actually need.
- For an Android build only: **JDK 21** and the **Android SDK** (platform 36)

### 1. Clone and install

```bash
git clone https://github.com/shashiKundur1/deeply.git
cd deeply/app
npm install
```

### 2. Add your key

Two files, because Vite only exposes variables prefixed with `VITE_` to the app, while
the build scripts and test harness read the unprefixed ones.

```bash
cd ..                       # repo root
cp .env.example .env        # then paste your key into GEMINI_API_KEY

# mirror it for the app, with the VITE_ prefix
printf 'VITE_GEMINI_API_KEY=%s\n' "$(grep '^GEMINI_API_KEY=' .env | cut -d= -f2-)" > app/.env.local
```

Both files are gitignored. Only `GEMINI_API_KEY` is required — the live voice, the
replies, memory, the personality graph and the background agent all run on it. The
other keys in `.env.example` are alternative voice engines you can switch to in
Settings, and Deeply runs fine without any of them.

### 3. Run it in a browser

```bash
cd app
npx vite --port 5199
```

Voice needs microphone permission and a secure context; `localhost` counts, so it works
straight away. Everything except the Android background runner works in the browser.

### 4. Run the tests

Functionality is verified in the terminal, not through the UI.

```bash
cd app/tests
./run.sh          # offline suites — no API calls, no keys needed
./run.sh live     # adds live-API suites, which do cost calls
```

| Suite | What it locks down |
|---|---|
| `engine` | turn linearity, busy gating, barge-in, crisis path, marathon sessions, failure recovery |
| `memory` | deduplication, the size cap, corrupt and full storage, migration |
| `matrix` | the trait graph's sanitation, staleness, and the agent's bounded passes |
| `core` | sentence chunking, crisis regex, store corruption, resume selection |
| `activities` · `notifyplan` | activity schema, daily plan determinism, notification expansion |
| `live-voice` *(live)* | the barge-in gate, VAD window, wire format, latency |
| `deeply` *(live)* | end to end: does she learn, build a picture, prepare, and sound like she knows you |

### 5. Build the Android app

```bash
cd app
npx vite build
npx cap sync android

cd android
# android/local.properties needs: sdk.dir=/path/to/your/android-sdk
JAVA_HOME=/path/to/jdk-21 ./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

Install it on a device with USB debugging on:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Gradle's toolchain requires JDK 21 — JDK 17 alone fails.

### 6. Rebuild the knowledge base (optional)

The embedded corpus is committed, so this is only needed if you change the source
documents.

```bash
node kb-pipeline/build-kb.mjs
```

Writes `chunks.json` (~4 MB), `vectors.bin` (~9 MB of L2-normalised Float32) and
`meta.json` into `app/src/assets/kb/`.

## Layout

```
deeply/
├── app/
│   ├── src/lib/        engine · counselor · memory · personality · agent ·
│   │                   live-voice · background · kb · knowledge · activities · store
│   ├── src/screens/    Home · Session · Practice · Player · Calendar · Progress ·
│   │                   Matrix · Details · Settings · Onboarding · System
│   ├── src/assets/kb/  the embedded corpus (generated)
│   ├── public/         runner.js — the background task, outside the bundle
│   ├── tests/          program-level suites + the esbuild harness
│   └── android/        the Capacitor Android project
├── brand/              generation scripts, source art, icons, sounds
├── kb-pipeline/        corpus chunking and embedding
└── docs/               architecture decisions and the build checklist
```

## Design

Four themes as CSS tokens in `theme.css`: **dawn** (warm paper, default), **sage**,
**dusk** and **midnight**. Light themes use borderless cards with a warm ambient
shadow; dark themes use hairline borders and surface steps. Type is **Chillax** for
display and **Hanken Grotesk** for body, both bundled offline. 480 px content
container, spring motion on every interactive surface, safe-area insets throughout.

## Honest limitations

- **The background agent is best effort.** Android's floor for periodic work is 15
  minutes, and manufacturers — Samsung especially — throttle it further. If it never
  runs, the in-app pass does identical work the moment you open the app. Nothing
  depends on it firing.
- **The trait dials are a lens, not a measurement.** Inferring personality from
  conversation lands around *r* = 0.29 against self-report, and models skew toward
  flattering the person they are describing. The evidence-linked points in the graph
  are the solid part; the five dials are held loosely and labelled as such.
- **Keys ship inside the APK.** An accepted trade-off for a single-user private app
  with no backend. Do not publish a build with your keys in it.
- **One user, one device.** There is no sync, no multi-profile support, and no export
  beyond what is in local storage.

## Credits

Clinical grounding from open-licensed public-health material — SAMHSA TIP 34 and TIP 35,
PMC sex-therapy literature, and motivational-interviewing texts. Voice and reasoning by
Google Gemini. Fonts by [Fontshare](https://www.fontshare.com).

<div align="center">
<sub>Built for one person, on one phone, to actually be used.</sub>
</div>
