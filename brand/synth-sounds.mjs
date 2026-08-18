// Deterministic chime synthesis: inharmonic bell partials, exponential decay.
import fs from 'fs';
const SR = 44100;

function synth(durS, partials, { attack = 0.012, gain = 0.9 } = {}) {
  const n = Math.floor(SR * durS);
  const out = new Float64Array(n);
  for (const [freq, amp, decay, delay = 0] of partials) {
    const d0 = Math.floor(delay * SR);
    for (let i = d0; i < n; i++) {
      const t = (i - d0) / SR;
      const env = Math.min(1, t / attack) * Math.exp(-t / decay);
      out[i] += amp * env * Math.sin(2 * Math.PI * freq * t + 0.15 * Math.sin(2 * Math.PI * freq * 2.756 * t) * Math.exp(-t / (decay * 0.4)));
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const scale = (gain / (peak || 1));
  // gentle fade-out over the last 150ms to guarantee silence at end
  const fadeN = Math.floor(0.15 * SR);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const fade = i > n - fadeN ? (n - i) / fadeN : 1;
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(out[i] * scale * fade * 32767)));
  }
  return pcm;
}

function wav(pcm) {
  const data = Buffer.from(pcm.buffer);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, E6 = 1318.5, G6 = 1568;

const sounds = {
  // warm single bell: hum + prime + tierce, long decay
  'session-start': synth(3.0, [
    [C5, 0.8, 1.4], [C5 * 2.0, 0.45, 0.9], [C5 * 2.4, 0.28, 0.6], [C5 * 3.0, 0.12, 0.35], [C5 * 0.5, 0.35, 1.8],
  ], { gain: 0.55 }),
  // two-note warm resolve G5 -> E5
  'session-end': synth(2.6, [
    [G5, 0.7, 0.7], [G5 * 2, 0.2, 0.4],
    [E5, 0.8, 1.2, 0.45], [E5 * 2, 0.25, 0.6, 0.45], [E5 * 0.5, 0.3, 1.5, 0.45],
  ], { gain: 0.5 }),
  // tiny sparkle E6 + G6
  'activity-done': synth(1.2, [
    [E6, 0.7, 0.35], [G6, 0.5, 0.45, 0.07], [E6 * 2, 0.15, 0.2],
  ], { gain: 0.42 }),
  // low soft bowl, slightly inharmonic
  'breath-cue': synth(2.0, [
    [220, 0.8, 1.2], [331, 0.3, 0.8], [442, 0.15, 0.5],
  ], { attack: 0.05, gain: 0.35 }),
};

for (const [name, pcm] of Object.entries(sounds)) {
  fs.writeFileSync(`brand/sounds/${name}.wav`, wav(pcm));
  console.log(name, fs.statSync(`brand/sounds/${name}.wav`).size, 'bytes');
}
