# Deeply — architecture decisions, 30 Aug 2026

Everything below is grounded in a measurement taken today against the real API, or in
current vendor documentation. Where there is no evidence, it says so.

---

## 0. What is actually wrong (measured, not guessed)

### F1 — CRITICAL: she goes permanently silent after the first barge-in
`live-voice.ts` `stopAudio()` sets `accepting = false`. The only code that sets it
back to `true` is `ask()` (the typed path) and the `interrupted` handler *guarded by*
`awaitingInterrupt`, which is only ever set inside `ask()`. So on the microphone path:

    user talks over Elena -> server sends `interrupted` -> stopAudio() -> accepting=false
    -> awaitingInterrupt is false -> accepting stays false forever
    -> every later audio chunk is dropped in `schedule()`

She keeps generating, the transcript keeps updating, and no sound ever comes out again.
This is the "sometimes it confirms immediately, sometimes it does not". It is not
Deepgram and it is not the network. Locked with a regression test.

### F2 — HIGH: the VAD setting cuts sentences in half
`silenceDurationMs: 320`. Google's Live API guide: "Recommended (500ms-800ms)... The
server's internal default is approximately 800ms" and "Too low (e.g. 100ms-200ms): The
system ends speech turns during natural pauses, splitting a single utterance into
multiple small audio fragments."

Measured today, one spoken sentence with a natural 700 ms mid-thought pause
("I have been feeling ... really disconnected from my partner lately ... and I don't
know how to bring it up"), streamed in real time at 16 kHz:

| silenceDurationMs | server turns for ONE sentence | first audio after end of speech |
|---|---|---|
| **320 (shipped)** | **3** | 1272 ms |
| 600 | 1 | 1160 ms |
| 800 | 1 | 1436 ms |

At 320 she answers half a sentence, then the other half arrives and interrupts her.
That is the cause of BOTH complaints at once: she cuts in, and her replies are shallow
and repetitive because she is replying to fragments. **Decision: 600 ms** — the only
value tested that keeps the utterance whole *and* is faster than the 800 ms default.

### F3 — MEDIUM: ongoing turns use the wrong wire method
The app sends every turn as `clientContent`. Google, for `gemini-3.1-flash-live-preview`:
"`send_client_content` is only supported for seeding initial context history... After
the first model turn, use `send_realtime_input` with the `text` field instead."
Measured on a warm socket, turn 2 first-audio: `clientContent` 1428 ms vs
`realtimeInput.text` 1026 ms. **Decision: `realtimeInput.text`.** (n=1 per arm — the
direction matches the documented guidance, the exact margin does not carry weight.)

### F4 — HIGH: in voice mode Elena has no memory and no clinical library at all
`Session.tsx` calls `live.setSystemPrompt(buildSystem(session, []))` — an empty memory
array — once, before the socket opens, and never again. `turnContext()` (memories + KB)
only rides along on `live.ask()`, which the microphone path never calls. So every voice
session runs on the persona alone. This is why "it is repeating the same shit".

### F5 — MEDIUM: retrieval is serial and one turn stale
`recallFor(said)` fires in `onExchange`, i.e. *after* the exchange is over.

---

## 1. Latency: what the user asked for vs what the evidence supports

The ask: stream Deepgram words into the model every 10-20 ms so context builds while
speaking and the reply is ready the instant they stop.

The intent is right and it is already how the model works — but routing it through
Deepgram would make it slower, not faster. Audio is already being sent to Gemini every
~43 ms (2048-sample ScriptProcessor at 16 kHz) and the model is consuming it as it
arrives; measured first-audio-after-end-of-speech is 1160 ms with the whole utterance
intact. A Deepgram path costs Deepgram endpointing + LLM TTFT + TTS TTFB in series, and
throws away prosody, which is what makes her sound human. No evidence found that any
text-relay pipeline beats native audio-to-audio on this metric.

**So: keep native audio, and fix the part that genuinely is serial — retrieval.**

- **Personal memory stops being retrieved per turn at all.** It is one user with about
  a month of history; the whole memory store fits in a 128k window. It goes into the
  system instruction when the socket opens. Retrieval latency for memory: zero.
- **The clinical KB stays retrieval-based** (2,966 chunks cannot fit) but moves to a
  *speculative* prefetch keyed on the incremental `inputTranscription` the socket is
  already sending while the user speaks. By the time they stop, the passages are in hand.
- **The socket is refreshed between turns**, not during them, so newly retrieved context
  is in place for the next turn without ever being paid for mid-conversation.

## 2. Memory: mem0 -> on device

mem0 is a network round trip on the hot path, a monthly cost, and the user's private
sexual-health history sitting on someone else's server. Replaced with `lib/memory.ts`:
facts extracted by Gemini after each exchange, merged/deduped locally, embedded with
`gemini-embedding-001` for search, persisted in localStorage alongside the sessions that
already live there. **No existing session is touched or dropped.** mem0 stays readable
for one migration pass, then is never called again.

## 3. Personality Matrix

A trait graph of the client, built from his own sessions: nodes (traits, values, fears,
patterns, relationships, history events) with confidence and evidence, edges between them.
Gemini writes it, the background agent keeps it current, Elena reads it every session, and
Settings renders it as an interactive brain the user can rotate and zoom.

## 4. The 24/7 agent

Between sessions, on app open and on a timer: fold new transcripts into facts, update the
graph, and write a **session brief** — what to target next and which gap to open with a
light conversational ask. Gemini only. Cheap model, bounded work, resumable.

## 5. Voice-first

Transcription off by default with a Settings toggle. Guided activities become tool calls
she makes mid-conversation: the app runs the real timer and the real breathing orb while
she narrates over it, so the counting is a clock, not a language model guessing at seconds.
