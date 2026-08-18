# Deeply — Master Checklist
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
- [x] Rename app (Solace → Haven → Deeply, appId com.shashidev.deeply — no turnix branding anywhere), storage key, appId com.shashidev.deeply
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
- [x] Android icon set regenerated from new logo (38 assets) + com.shashidev.deeply APK builds clean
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

## Round 4-5 (asked)
- [x] Names: Deeply (final), domain-branded appId com.shashidev.deeply
- [x] Award-winner design pivot: warm-paper theme researched from 2025/26 ADA winners, 4 themes + Settings picker
- [x] Typography: Chillax + Hanken Grotesk (4th pairing — spec-backed)
- [x] Layout containerization (480px container, contained nav/chat), hero-vs-content card hierarchy
- [x] Custom calendar: circular days, month slide + pop animations, done-day tinting
- [x] Spring motion system app-wide
- [x] Session topics ("Today's focus: …") announced naturally — verified live
- [x] Weekly letter from Dr. Elena (real-data-grounded) — verified live
- [x] Modern Progress: hero stats, tappable mood curve, 12-week heatmap, topic bars, segmented control
- [x] System screens: No Internet / Something Broke / Something's Up — wired globally, captured to Figma
- [x] Emotion balance (mirror-then-lead) — 5/5 live battery
- [x] Knowledge base: 92 open-licensed clinical docs (517k words — SAMHSA TIP 34+35 full, PMC sex-therapy papers, MI/OARS material), 2,966 chunks embedded (gemini-embedding-001, 768d), on-device cosine retrieval, woven into the prompt as CLINICAL REFERENCE — retrieval 8/8, grounded-chat judge PASS
- [x] Figma: 9 screens + labeled flow arrows + 22 interactive prototype connections, Home flow start
- [x] Error-state coverage, resume, back-nav, notifications — all program-tested
- [x] 52-agent team fleet completed; Opus chief synthesis verified and ALL 5 blockers fixed + regression-locked:
      - [x] CRITICAL rolling-notes gate unreachable in production sessions → high-water counter + start()-inclusive test
      - [x] HIGH crisis-speech path had no turn guard (user reply to a suicide-risk prompt could be dropped) → turn token + state-before-await + regression test
      - [x] HIGH helpline digits spoken as one number by TTS → digit spacing in the speak path
      - [x] HIGH Android soft-keyboard would pan the composer off-screen → windowSoftInputMode=adjustResize + safe-area CTAs
      - [x] MEDIUM store type-coercion crashes on valid-JSON/wrong-type → array/object sanitation
- [x] Knowledge base gap-closure: 10 in-house clinical bridge docs written (OARS applied to sexual concerns, dual control practical guide, reflective listening for disclosures, mood-desire link, full sensate-focus protocol with timelines, shame work, responsive desire, communication scripts, relapse reframing, cognitive distortions) → semantic retrieval probes 24/24 sufficient (was 15/24)
- [x] Corpus + probes vendored into repo (kb-pipeline/corpus, app/tests/probes.json) — pipeline reproducible from a clean checkout
- [x] README written (architecture, ports diagram, testing philosophy, build commands, design system)
- [x] Deepgram key rotated to the new one; ElevenLabs dropped entirely (payment issue) — sounds are code-synthesized
- [x] Live suites wired: ./tests/run.sh live → kb, kb-probes, kbchat, emotion

## Round 6: the voice (asked)
- [x] Rime replaces Cartesia as the default engine (Cartesia kept as a fallback, switchable in Settings)
- [x] Your own API keys enterable in Settings for every service, stored on device, overriding the built-ins
- [x] `emotion-engine-rime`: a standalone, dependency-free module you can drop into any future app
- [x] Emotion map: 6 counseling registers with acoustic values derived from the speech literature, each with its rationale
- [x] Full ElevenLabs-style tag vocabulary mapped: 209 tags, 121 honestly supported, 88 approximated with what is lost documented
- [x] Word-level precision: emphasis by syllable lengthening (the linguistically correct method), pauses only where English licenses a phrase boundary
- [x] Inline tags parsed into spans, combining, case-insensitive, malformed input safe
- [x] Elena uses a curated 10-tag subset, at most one per reply
- [x] Tags stripped from the transcript you read; only the voice hears them
- [x] Custom pronunciations for clinical terms and Indian names
- [x] Helpline numbers grouped for dictation and tappable to dial

## Testing this round (all programmatic)
- [x] prosody 46, prosody-scale 14 (3000 generated scripts), emotion-tags 53 (every emotion, several ways)
- [x] voice-path 21 (engine to register to shaped audio), tag-regression 8 (live model output end to end)
- [x] comms 29 (every service: shape, latency budget, failure degradation)
- [x] Real audio verification throughout: sad 2.57s vs happy 2.11s vs deeply sorrowful 3.09s on the same sentence

## Later / gated
- [ ] Figma workflow (screens + connections via Figma MCP)
- [ ] Competitive-app feature pass (research running)
- [ ] Install on phone — ONLY when user says the app is completely done
