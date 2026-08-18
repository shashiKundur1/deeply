# Haven — Master Checklist
Everything asked + should-haves. Checked = built AND program-level tested.

## Core product (asked)
- [x] Full end-to-end counseling companion app for Samsung S23 FE (Android, Capacitor)
- [x] Single fixed counselor persona (Dr. Elena, foreign, English) with one portrait
- [x] Maximum-humanness voice (Cartesia sonic-3.5, warm empathetic voice; curated alternates in Settings)
- [x] Voice pipeline: Deepgram nova-3 live STT → Gemini 3.7-flash → Cartesia TTS, barge-in, echo-safe
- [x] Text-first sessions (same module switches between text and voice)
- [x] Long-life memory: mem0 v3 (facts) + rolling session notes + full local transcripts
- [x] Marathon sessions (1h+; notes refresh every 24 messages — engine-tested at 60 turns)
- [x] Session scheduling (daily/weekly rules, e.g. 9pm) with calendar view
- [x] Calendar shows completed + planned sessions per day
- [x] Progress view: mood chart (before/after), streaks, homework %, topics, wins, time-in-session
- [x] Homework: assigned in session, shown on Home, check-off, reviewed next session
- [x] Crisis safety: instant scripted response + helplines (regex engine-tested, incl. gerund forms)
- [x] Clinically-grounded persona: Rogers/OARS/Egan/PLISSIT/sensate-focus/dual-control (curriculum research)
- [x] Session wrap-up: summary, topics, wins, next focus (JSON-mode, tested live)
- [x] Mood check-in before/after every session

## Rework round (asked)
- [x] Rename app (Solace → Haven), storage key, appId com.turnix.haven
- [x] Logo re-done: clean embrace mark, full-bleed, adaptive-icon safe (Photoshop recomposition)
- [x] Resume unfinished sessions
- [x] Interactive daily activities (8 guided exercises: breathing orb, 5-4-3-2-1, body scan, thought record, desire map, win log, I-statement, affection window)
- [x] Daily plan: 3/day, deterministic, topic-biased by recent sessions (tested)
- [x] Practice streak + today ring (gamification, tasteful)
- [x] Notification ecosystem: session reminders, daily practice, homework nudge, streak keeper (pure planner, tested)
- [x] Character presentation upgrade (glowing portrait intro + how-it-works cards)
- [x] Practice tab wired into shell + Home resume/practice cards + Settings (reminder time, sounds)
- [x] Progress: practice stats (streak, exercises, most practiced) + journal wins

## Assets (asked)
- [x] Logo + favicon via Gemini + Photoshop
- [x] Portrait via Gemini + Photoshop (foreign counselor)
- [x] Splash (Photoshop-composed, light/dark)
- [x] Sound assets: code-synthesized chimes (session start/end, activity done, breath cue) — ElevenLabs blocked by failed payment on the account (fix invoice to regenerate)
- [x] Custom activity icon set via Gemini (8 icons, consistent warm style)
- [x] Android icon set regenerated from new logo (38 assets) + com.turnix.haven APK builds clean
- [ ] After Effects logo-breathe — BLOCKED: AE "MCP Bridge Auto" panel not running (open it in AE to unblock)
- [ ] Illustrator wordmark — BLOCKED: Illustrator went unresponsive mid-script (check for a modal dialog); Sentient type is the in-app wordmark

## Program-level testing (asked: all testing at code level)
- [x] Terminal test harness (esbuild bundles + node) — tests/run.sh
- [x] SessionEngine: 9 tests (linearity, barge-in, crisis, marathon, failure recovery, TTS ordering)
- [x] Activities: 8 tests · Notify planner: 8 tests · Core regressions: 8 tests
- [x] Voice loop proven headless: text→TTS→STT round trip, 100% word match, real APIs
- [x] Persona battery: 9 adversarial scenarios vs live Gemini (7 pass, 2 minor fixed in knowledge pack)
- [x] Unit sweep by test agent: 44 checks (crisis regex defect found + fixed)
- [x] Multi-agent code review: 23 confirmed findings, all fixed, re-verified by tsc/build
- [x] Final full-suite re-run (33 green) + web build + APK build

## Round 3 (asked)
- [x] Premium typography: Sentient (display) + General Sans (body), bundled offline
- [x] Navigation rework: every feature ≤2 taps, settings gear on all tabs, active-pill nav holder
- [x] Android hardware-back: overlay-aware stack → Home → minimize (never accidental exit)
- [x] Interactive activity players: animated breathing orb, stepper, journal flows — verified live
- [x] Checklist file (this) + competitive app research (agent running)

## Later / gated
- [ ] Figma workflow (screens + connections via Figma MCP)
- [ ] Competitive-app feature pass (research running)
- [ ] Install on phone — ONLY when user says the app is completely done
