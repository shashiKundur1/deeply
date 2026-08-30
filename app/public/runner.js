/**
 * Elena's preparation, running with the app closed.
 *
 * This file is NOT part of the app bundle. It runs in its own JavaScript context
 * that Android starts on a WorkManager schedule, so it has no DOM, no
 * localStorage, no imports and none of the app's modules — only fetch, a small
 * key/value store, notifications, and whatever it was handed beforehand.
 *
 * That constraint shapes the design. The runner is deliberately stupid: it does no
 * reasoning about what to ask, it just posts a prompt the app prepared earlier and
 * files the answer. All the judgement stays in agent.ts, in one place, where it is
 * testable. The runner is a courier.
 *
 * It never rejects. A failed pass is not an error worth waking anyone for; the next
 * one is fifteen minutes away.
 */

const PACKET = 'deeply.packet';   // written by the app: what to ask, and with what key
const RESULT = 'deeply.brief';    // written here: what she decided
const STAMP = 'deeply.brief.at';  // when, so the app can tell fresh from stale

function readKV(key) {
  try {
    const v = CapacitorKV.get(key);
    return v && v.value ? v.value : '';
  } catch (_e) {
    return '';
  }
}

function writeKV(key, value) {
  try { CapacitorKV.set(key, value); } catch (_e) { /* nothing to do out here */ }
}

/** Ask Gemini the question the app already composed. */
async function prepare() {
  const raw = readKV(PACKET);
  if (!raw) return;

  let packet;
  try { packet = JSON.parse(raw); } catch (_e) { return; }
  if (!packet || !packet.key || !packet.system || !packet.prompt) return;

  // do not spend the user's battery or data re-deciding something still current
  const last = Number(readKV(STAMP) || 0);
  const minGap = Number(packet.minGapMs || 6 * 3600 * 1000);
  if (last && Date.now() - last < minGap) return;

  const model = packet.model || 'gemini-3.7-flash';
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/'
    + model + ':generateContent?key=' + packet.key;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: packet.prompt }] }],
      systemInstruction: { parts: [{ text: packet.system }] },
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
      },
    }),
  });
  if (!res.ok) return;

  const body = await res.json();
  const parts = body
    && body.candidates
    && body.candidates[0]
    && body.candidates[0].content
    && body.candidates[0].content.parts;
  if (!parts) return;

  let text = '';
  for (let i = 0; i < parts.length; i++) text += parts[i].text || '';
  if (!text) return;

  // store it as-is; the app validates and merges on its own terms
  writeKV(RESULT, text);
  writeKV(STAMP, String(Date.now()));
}

/** The scheduled pass. */
addEventListener('prepare', (resolve, _reject, _args) => {
  prepare()
    .then(function () { resolve(); })
    .catch(function () { resolve(); }); // a bad pass is silent, never a crash
});

/** The app handing over a fresh packet while it is open. */
addEventListener('saveContext', (resolve, _reject, args) => {
  try {
    if (args && args.packet) writeKV(PACKET, JSON.stringify(args.packet));
    if (args && args.reset) { writeKV(RESULT, ''); writeKV(STAMP, '0'); }
  } catch (_e) { /* ignore */ }
  resolve();
});

/** The app collecting whatever was decided while it was closed. */
addEventListener('readBrief', (resolve, _reject, _args) => {
  resolve({ brief: readKV(RESULT), at: readKV(STAMP) });
});
