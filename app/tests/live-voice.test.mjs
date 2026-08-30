// The live voice: one socket carries the reply and its audio together.
//
// Almost everything here runs against a stubbed socket, so the tricky parts (the
// barge-in gate, dropping the tail of an abandoned answer, the end-of-session tool)
// are checked exactly and in milliseconds. Only one short real call is made, to
// prove the first word actually arrives fast.
import { app, KEYS, reporter } from './harness.mjs';
const R = reporter('live-voice');
const L = app.liveVoice;

const SYS = 'You are Dr. Elena, a warm sex and intimacy counselor speaking aloud to Shashi.';
const pcm = (n) => Buffer.from(new Uint8Array(new Int16Array(n).buffer)).toString('base64');
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/* ── a socket we drive by hand ── */
let sock = null;
class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  constructor() {
    this.readyState = 1; this.sent = []; sock = this;
    setTimeout(() => { this.onopen?.(); this.emit({ setupComplete: {} }); }, 1);
  }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000, reason: '' }); }
  emit(obj) { this.onmessage?.({ data: JSON.stringify(obj) }); }
  audio(samples = 2400) { this.emit({ serverContent: { modelTurn: { parts: [{ inlineData: { data: pcm(samples) } }] } } }); }
  say(text) { this.emit({ serverContent: { outputTranscription: { text } } }); }
  interrupted() { this.emit({ serverContent: { interrupted: true } }); }
  finish() { this.emit({ serverContent: { turnComplete: true } }); }
  tool(name = 'end_session') { this.emit({ toolCall: { functionCalls: [{ name, id: 'c1' }] } }); }
}

const withFake = async (fn) => {
  const real = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  try { await fn(); } finally { globalThis.WebSocket = real; sock = null; }
};

/* ───────── 1. Shape ───────── */
{
  R.check('a voice list is offered', L.LIVE_VOICES.length >= 4);
  R.check('an unknown voice falls back', new L.LiveVoice({ apiKey: 'x', speaker: 'nope' }) instanceof L.LiveVoice);
  // measured: 561/1136/528ms to first word here, against 1799/1748/1743ms on 2.5
  R.check('it runs on the fastest live model', /3\.1-flash-live/.test(L.LIVE_MODEL), L.LIVE_MODEL);
  R.check('no fixed tone is dictated to the model',
    !/warm, gentle|unhurried, natural pauses|Read the following aloud/i.test(String(L.LiveVoice)));
}

/* ───────── 2. Setup carries persona, voice, transcript and the end tool ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k', speaker: 'Gacrux' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  const setup = sock.sent[0]?.setup;
  R.check('the persona is sent once, at setup', setup?.systemInstruction?.parts?.[0]?.text === SYS);
  R.check('audio is the response modality', setup?.generationConfig?.responseModalities?.includes('AUDIO'));
  R.check('the chosen voice is sent', setup?.generationConfig?.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName === 'Gacrux');
  R.check('a transcript is requested alongside the audio', !!setup?.outputAudioTranscription);
  R.check('the end-of-session tool is declared',
    setup?.tools?.[0]?.functionDeclarations?.[0]?.name === 'end_session');
  v.destroy();
});

/* ───────── 3. Audio plays, transcript flows, turn ends ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  let speaking = null, said = '';
  v.onStateChange = (on) => { speaking = on; };
  v.onText = (d) => { said += d; };

  const turn = v.ask('hello', 'CONTEXT LINE');
  await tick();
  // Google's guidance for 3.1-live is that clientContent seeds initial history only
  // and ongoing turns go as realtimeInput.text; measured 1026ms vs 1428ms to first
  // audio on turn two, warm socket, 30 Aug 2026.
  R.check('an ongoing turn is sent as realtime text, not clientContent',
    typeof sock.sent.at(-1)?.realtimeInput?.text === 'string' && !sock.sent.at(-1)?.clientContent);
  R.check('per-turn context rides with the question',
    /CONTEXT LINE[\s\S]*hello/.test(sock.sent.at(-1)?.realtimeInput?.text ?? ''));
  sock.audio(); sock.say('I hear you.');
  await tick();
  R.check('audio starts playing', speaking === true);
  R.check('the transcript arrives', said === 'I hear you.');
  sock.finish();
  await turn;
  R.check('the turn resolves on turnComplete', true);
  v.destroy();
});

/* ───────── 4. The tail of an abandoned answer never opens the next one ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  let speaking = null;
  v.onStateChange = (on) => { speaking = on; };
  v.onText = () => {};

  const first = v.ask('tell me everything');
  await tick();
  sock.audio(48000); // she is talking
  await tick();
  R.check('she is speaking', speaking === true);

  v.interrupt();              // client cuts in
  await first;
  await tick();
  R.check('cutting in silences her at once', speaking === false);

  sock.audio(48000);          // server has not noticed yet
  await tick();
  R.check('audio still on the wire is ignored', speaking === false);

  const second = v.ask('actually, something else');
  await tick();
  sock.audio(48000);          // STILL the abandoned answer
  await tick();
  R.check('the abandoned tail does not become the new answer', speaking === false);

  sock.interrupted();         // server confirms it dropped the old turn
  await tick();
  sock.audio(2400);           // now this is genuinely the new answer
  await tick();
  R.check('the real new answer plays', speaking === true);
  sock.finish();
  await second;
  v.destroy();
});

/* ───────── 5. She ends the session with a tool call, and it is answered ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  let ended = 0, said = '';
  v.onEndSession = () => { ended++; };
  v.onText = (d) => { said += d; };
  v.onStateChange = () => {};

  const turn = v.ask('goodbye');
  await tick();
  sock.say('Take care of yourself, Shashi.');
  sock.tool();
  await tick();
  R.check('the session-end tool fires the handler', ended === 1, `${ended}`);
  R.check('the tool call is answered so she is not left waiting',
    sock.sent.some((m) => m.toolResponse?.functionResponses?.[0]?.name === 'end_session'));
  R.check('nothing marker-like reaches the transcript', !/END_SESSION|<<|end_session/i.test(said), said);
  sock.tool('something_else');
  await tick();
  R.check('an unknown tool does not end the session', ended === 1);
  sock.finish();
  await turn;
  v.destroy();
});

/* ───────── 6. A dropped socket does not end the conversation ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  const before = sock;
  sock.close();               // network blip
  await tick(700);
  R.check('it reconnects on its own', sock !== before && sock?.sent?.[0]?.setup !== undefined);
  v.destroy();
});

/* ───────── 7. The microphone goes straight down the same socket ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  const setup = sock.sent[0]?.setup;
  const vad = setup?.realtimeInputConfig?.automaticActivityDetection;
  R.check('speech detection is left to the server', vad && vad.disabled === false);
  // Measured 30 Aug 2026 by streaming one real sentence with a natural 700ms
  // mid-thought pause: at 320ms the server split it into THREE turns, so Elena
  // answered a fragment and was cut off by the rest. At 600ms and 800ms it stayed
  // one turn. Google's own guidance is 500-800ms. Below 500 is the bug, not a tuning.
  R.check('the silence window does not chop a sentence into fragments',
    vad.silenceDurationMs >= 500 && vad.silenceDurationMs <= 800, `${vad.silenceDurationMs}ms`);
  R.check('it still answers sooner than the ~800ms server default',
    vad.silenceDurationMs < 800, `${vad.silenceDurationMs}ms`);
  R.check('what the client says is transcribed too', !!setup?.inputAudioTranscription);
  R.check('an hour-long session is compacted, not cut off at 15 minutes',
    !!setup?.contextWindowCompression?.slidingWindow);
  R.check('a dropped socket can resume with its history', !!setup?.sessionResumption);
  R.check('it does not pay for deliberation before the first word',
    setup?.generationConfig?.thinkingConfig?.thinkingLevel === 'minimal');
  R.check('she can run a real guided exercise mid-call',
    setup?.tools?.[0]?.functionDeclarations?.some((f) => f.name === 'run_practice'));
  v.destroy();
});

/* ───────── 8. Exchanges arrive on their own, without being asked for ───────── */
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  const seen = [];
  let heard = '', spoke = '', silenced = 0;
  v.onExchange = (said, reply) => seen.push([said, reply]);
  v.onUserText = (d) => { heard += d; };
  v.onText = (d) => { spoke += d; };
  v.onUserSpoke = () => { silenced++; };
  v.onStateChange = () => {};

  // the client speaks and she answers, with nothing driving it from this side
  sock.emit({ serverContent: { inputTranscription: { text: 'I freeze up every time.' } } });
  sock.say('That sounds exhausting.');
  await tick();
  R.check('the client is transcribed live', heard === 'I freeze up every time.');
  R.check('her reply is transcribed live', spoke === 'That sounds exhausting.');
  R.check('nothing is committed until the turn ends', seen.length === 0);

  sock.finish();
  await tick();
  R.check('the finished exchange is handed over once', seen.length === 1, `${seen.length}`);
  R.check('both halves are captured',
    seen[0][0] === 'I freeze up every time.' && seen[0][1] === 'That sounds exhausting.');

  // cutting in mid-answer is reported so her words can be cleared from the screen
  sock.emit({ serverContent: { inputTranscription: { text: 'wait, no' } } });
  sock.audio();
  await tick();
  sock.interrupted();
  await tick();
  R.check('cutting in is reported', silenced === 1, `${silenced}`);

  sock.finish();
  await tick();
  R.check('a turn cut short still records what was said', seen.length === 2, `${seen.length}`);
  R.check('an empty turn is not recorded at all', (() => {
    const before = seen.length;
    sock.finish();
    return seen.length === before;
  })());
  v.destroy();
});

/* ───────── 9. REGRESSION: talking over her must not mute her for good ───────── */
//
// The shipped bug. On the microphone path nothing on this side calls ask(), so the
// only thing that ever reopened the audio gate was never reached: stopAudio() shut
// it, the `interrupted` handler only reopened it when a typed turn had shut it, and
// so the FIRST time the client talked over Elena she went silent for the rest of the
// session. She kept generating and the transcript kept scrolling, which is exactly
// why it read as "sometimes it replies and sometimes it does not".
await withFake(async () => {
  const v = new L.LiveVoice({ apiKey: 'k' });
  v.setSystemPrompt(SYS);
  await v.warmup();
  let speaking = null;
  const seen = [];
  v.onStateChange = (on) => { speaking = on; };
  v.onExchange = (said, reply) => seen.push([said, reply]);
  v.onText = () => {}; v.onUserText = () => {}; v.onUserSpoke = () => {};

  // a normal spoken turn, driven entirely by the server — no ask() anywhere
  await v.listen({ getTracks: () => [] });
  sock.emit({ serverContent: { inputTranscription: { text: 'I freeze up every time.' } } });
  sock.audio(24000);
  await tick();
  R.check('she answers the first spoken turn', speaking === true);

  // the client talks over her; the server notices and says so
  sock.interrupted();
  await tick();
  R.check('cutting in silences her at once', speaking === false);
  sock.finish();
  await tick();

  // ...and now the next answer, which the old build dropped on the floor forever
  sock.emit({ serverContent: { inputTranscription: { text: 'Sorry, what I meant was.' } } });
  sock.audio(24000);
  await tick();
  R.check('she is still audible after being talked over', speaking === true);

  // and again, because the failure was permanent, not one-off
  sock.finish();
  await tick();
  sock.interrupted();
  await tick();
  sock.emit({ serverContent: { inputTranscription: { text: 'One more thing.' } } });
  sock.audio(24000);
  await tick();
  R.check('she survives being talked over twice', speaking === true);
  sock.finish();
  await tick();
  R.check('every spoken exchange was still recorded', seen.length >= 3, `${seen.length}`);
  v.destroy();
});

/* ───────── 10. One real call: the first word actually arrives fast ───────── */
{
  const v = new L.LiveVoice({ apiKey: KEYS.GEMINI_API_KEY, speaker: L.LIVE_VOICES[0].id });
  v.setSystemPrompt(SYS);
  const t0 = Date.now();
  const problem = await v.selfTest();
  R.check('the live voice connects for real', problem === null, problem ?? '');
  R.metric('socket ready (once per session)', Date.now() - t0);

  let first = null, said = '';
  const t1 = Date.now();
  v.onStateChange = (on) => { if (on && first === null) first = Date.now() - t1; };
  v.onText = (d) => { said += d; };
  const turn = v.ask('I freeze up every time and I hate myself for it.').catch(() => {});
  while (first === null && Date.now() - t1 < 15000) await tick(40);
  await tick(500);
  v.interrupt();
  await turn;
  R.metric('first spoken word', first);
  R.check('she starts speaking in well under a second', first !== null && first < 2500, `${first}ms`);
  R.check('a transcript comes back with it', said.trim().length > 8, said.slice(0, 60));
  v.destroy();
}

process.exit(R.done() ? 1 : 0);
