// SessionEngine headless tests: linearity, barge-in, crisis, marathon, stability.
import assert from 'node:assert';
import { SessionEngine } from './dist/engine.mjs';

let clock = 1_000_000;
const now = () => (clock += 1000);

function makeIO(overrides = {}) {
  const events = [];
  const io = {
    llmStream: async (session, memories, onDelta, signal) => {
      const reply = overrides.reply ?? 'That sounds hard. What was that like for you?';
      for (const word of reply.split(' ')) {
        if (signal.aborted) throw new Error('aborted');
        onDelta(word + ' ');
        await new Promise((r) => setTimeout(r, overrides.deltaDelay ?? 1));
      }
      return reply;
    },
    recall: async () => overrides.memories ?? ['fact one'],
    memorize: (...a) => io.memorized.push(a),
    refreshNotes: async () => { io.notesRefreshed++; return 'notes v' + io.notesRefreshed; },
    crisisCheck: (t) => /\bkill myself\b/i.test(t),
    crisisResponse: 'CRISIS_SCRIPT',
    sentenceChunks: function* (buffer, flush = false) {
      for (;;) {
        const m = buffer.text.match(/^[\s\S]*?[.!?…]+(?=\s|$)/);
        if (!m) break;
        if (/[\p{L}\p{N}]/u.test(m[0])) yield m[0].trim();
        buffer.text = buffer.text.slice(m[0].length);
      }
      if (flush) {
        const rest = buffer.text.trim();
        if (/[\p{L}\p{N}]/u.test(rest)) yield rest;
        buffer.text = '';
      }
    },
    emit: (ev) => events.push(ev),
    now,
    memorized: [],
    notesRefreshed: 0,
    events,
  };
  return Object.assign(io, overrides.io ?? {});
}

const session = () => ({ id: 's1', startedAt: now(), topics: [], wins: [], messages: [], kind: 'regular' });
const texts = (s) => s.messages.map((m) => `${m.role[0]}:${m.text.split(' ').slice(0, 3).join(' ')}`);
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { failed++; console.log('  ✗', name, '—', e.message); }
}

// 1. Linear text conversation: 3 turns, strict alternation, states restore
await test('linear 3-turn conversation', async () => {
  const io = makeIO();
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  await eng.start(); // opening turn
  assert.equal(s.messages.filter((m) => m.role === 'assistant').length, 1);
  eng.userText('turn one');
  await new Promise((r) => setTimeout(r, 80));
  eng.userText('turn two');
  await new Promise((r) => setTimeout(r, 80));
  eng.userText('turn three');
  await new Promise((r) => setTimeout(r, 80));
  const roles = s.messages.map((m) => m.role);
  assert.deepEqual(roles, ['assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant'], texts(s).join('|'));
  assert.equal(eng.getState(), 'idle');
  assert.equal(io.memorized.length, 3); // opening turn has no preceding user msg? -> it finds latest user... first turn: no user msg -> skip
});

// 2. Busy gating: second userText while busy is dropped (no interleaved turns)
await test('busy gating drops overlapping text commit', async () => {
  const io = makeIO({ deltaDelay: 10 });
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  eng.userText('first');
  await new Promise((r) => setTimeout(r, 5));
  // engine is thinking; typing again = barge-in then commit (by design userText barges)
  eng.userText('second');
  await new Promise((r) => setTimeout(r, 200));
  // must end with a clean alternation, no double-assistant
  const roles = s.messages.map((m) => m.role).join(',');
  assert.ok(!roles.includes('assistant,assistant'), roles);
  assert.equal(eng.getState(), 'idle');
});

// 3. Crisis: no LLM call, scripted reply, riskFlag
await test('crisis path is scripted and skips LLM', async () => {
  const io = makeIO();
  let llmCalls = 0;
  io.llmStream = async () => { llmCalls++; return 'x'; };
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  eng.userText('I want to kill myself');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(llmCalls, 0);
  assert.equal(s.riskFlag, true);
  assert.equal(s.messages[1].text, 'CRISIS_SCRIPT');
  assert.equal(eng.getState(), 'idle');
});

// 4. STT path: interims don't commit; utteranceEnd commits accumulated finals
await test('stt final + utteranceEnd commits once', async () => {
  const io = makeIO();
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  eng.setListening(true);
  eng.sttInterim('hel');
  eng.sttFinal('hello there');
  eng.sttFinal('how are you');
  assert.equal(s.messages.length, 0);
  eng.sttUtteranceEnd();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(s.messages[0].text, 'hello there how are you');
  assert.equal(s.messages.length, 2);
  assert.equal(eng.getState(), 'listening');
});

// 5. Barge-in mid-stream: partial kept, turn aborted, next turn works
await test('barge-in keeps partial and recovers', async () => {
  const io = makeIO({ deltaDelay: 15, reply: 'one two three four five six seven eight nine ten.' });
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  eng.userText('go');
  await new Promise((r) => setTimeout(r, 50)); // mid-stream
  eng.setListening(true);
  eng.sttInterim('wait stop');           // 2+ words while thinking -> barge
  eng.sttFinal('wait actually');
  eng.sttUtteranceEnd();
  await new Promise((r) => setTimeout(r, 300));
  const roles = s.messages.map((m) => m.role).join(',');
  assert.ok(s.messages.some((m) => m.role === 'assistant' && m.text.startsWith('one')), 'partial kept: ' + roles);
  assert.equal(s.messages.at(-1).role, 'assistant'); // reply to the barge text
  assert.ok(!roles.includes('assistant,assistant'), roles);
});

// 6. LLM failure: toast emitted, engine recovers for next turn
await test('llm failure -> toast, engine recovers', async () => {
  const io = makeIO();
  let call = 0;
  const good = io.llmStream;
  io.llmStream = async (...a) => { if (++call === 1) throw new Error('boom'); return good(...a); };
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  eng.userText('first');
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(io.events.some((e) => e.type === 'toast'), 'toast emitted');
  assert.equal(eng.getState(), 'idle'); // not stuck
  eng.userText('second');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(s.messages.at(-1).role, 'assistant');
});

// 7. Marathon: 60 turns, notes refresh cadence, no leak of state
await test('marathon 60 turns with notes cadence', async () => {
  const io = makeIO();
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  for (let i = 0; i < 60; i++) {
    eng.userText('message number ' + i);
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.equal(s.messages.length, 120);
  assert.ok(io.notesRefreshed >= 4, 'notes refreshed ' + io.notesRefreshed + 'x');
  assert.ok(s.notes && s.notes.startsWith('notes v'), 'notes stored');
  assert.equal(eng.getState(), 'idle');
});

// 7b. REGRESSION (chief finding): notes refresh must fire in sessions entered via start()
await test('notes refresh fires with start() opening turn (odd message count)', async () => {
  const io = makeIO();
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  await eng.start(); // opening assistant message -> odd counts forever
  for (let i = 0; i < 30; i++) {
    eng.userText('m' + i);
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(io.notesRefreshed >= 2, 'notes refreshed ' + io.notesRefreshed + 'x with start()');
});

// 7c. REGRESSION: crisis speech guarded — user reply during crisis playback is not eaten
await test('crisis speech: barge-in works and reply is processed', async () => {
  const io = makeIO();
  io.crisisCheck = (t) => /danger/.test(t);
  let done;
  let firstWait = true;
  const speaker = {
    warmup: () => {},
    beginUtterance: async () => {},
    say: async () => {},
    waitUntilDone: () => {
      if (firstWait) { firstWait = false; return new Promise((r) => { done = r; }); } // crisis playback hangs
      return Promise.resolve(); // later turns play instantly
    },
    stop: () => { if (done) done(); },
  };
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker, speakEnabled: () => true });
  eng.setListening(true);
  eng.userText('danger phrase');
  await new Promise((r) => setTimeout(r, 30)); // crisis speaking now
  eng.userText('yes I will call them'); // reply during playback -> must barge + commit
  await new Promise((r) => setTimeout(r, 150));
  const texts = s.messages.map((m) => m.text);
  assert.ok(texts.includes('yes I will call them'), 'reply committed: ' + texts.join('|'));
  assert.equal(s.messages.at(-1).role, 'assistant'); // got a normal counselor reply
});

// 8. Speaker path: sentences flow to speaker in order; end closes context
await test('speaker receives ordered sentences and final close', async () => {
  const io = makeIO({ reply: 'First sentence. Second sentence. Third one here.' });
  const said = [];
  const speaker = {
    warmup: () => {},
    beginUtterance: async () => { said.push('BEGIN'); },
    say: async (t, last) => { said.push(last ? 'END' : t); },
    waitUntilDone: async () => {},
    stop: () => { said.push('STOP'); },
  };
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker, speakEnabled: () => true });
  eng.userText('speak to me');
  await new Promise((r) => setTimeout(r, 150));
  const sentences = said.filter((x) => !['BEGIN', 'END', 'STOP'].includes(x));
  assert.deepEqual(sentences, ['First sentence.', 'Second sentence.', 'Third one here.'], said.join('|'));
  assert.equal(said[0], 'BEGIN');
  assert.equal(said.at(-1), 'END');
});

// 9. end() mid-turn: flushes pending speech, goes idle, ignores late events
await test('end() flushes pending and hard-stops', async () => {
  const io = makeIO({ deltaDelay: 20 });
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  eng.setListening(true);
  eng.sttFinal('unfinished thought');
  eng.end();
  assert.equal(s.messages.at(-1).text, 'unfinished thought');
  eng.sttFinal('late event');
  eng.sttUtteranceEnd();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.messages.at(-1).text, 'unfinished thought'); // nothing after end
  assert.equal(eng.getState(), 'idle');
});

// Elena's own closing marker: never spoken, never stored, ends the call
await test('closing marker ends the session and is never spoken', async () => {
  const spoken = [];
  const io = makeIO({ reply: 'That is real progress. Take care of yourself this week. <<END_SESSION>>' });
  const speaker = {
    say: async (t) => { spoken.push(t); },
    beginUtterance: async () => {}, waitUntilDone: async () => {}, stop: () => {}, destroy: () => {},
    warmup: async () => {}, setVoice: () => {},
  };
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker, speakEnabled: () => true });
  await eng.start();
  const said = spoken.join(' ');
  assert.ok(!/END_SESSION|<<|>>/.test(said), `marker leaked into speech: ${said}`);
  const stored = s.messages.map((m) => m.text).join(' ');
  assert.ok(!/END_SESSION|<<|>>/.test(stored), `marker leaked into transcript: ${stored}`);
  assert.ok(io.events.some((e) => e.type === 'endSession'), 'no endSession event emitted');
  assert.ok(/take care of yourself/i.test(said), 'the goodbye itself was lost');
});

await test('an ordinary reply does not end the session', async () => {
  const io = makeIO({ reply: 'That sounds heavy. What was that like?' });
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  await eng.start();
  assert.ok(!io.events.some((e) => e.type === 'endSession'), 'ended the session unprompted');
});

await test('the live transcript never shows the marker mid-stream', async () => {
  const io = makeIO({ reply: 'Goodbye for now. <<END_SESSION>>' });
  const s = session();
  const eng = new SessionEngine({ session: s, io, speaker: null });
  await eng.start();
  const live = io.events.filter((e) => e.type === 'liveReply').map((e) => e.text);
  assert.ok(!live.some((t) => /<|>|END_SESSION/.test(t)), `marker appeared live: ${live.filter((t)=>/</.test(t))}`);
});

console.log(`engine: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
