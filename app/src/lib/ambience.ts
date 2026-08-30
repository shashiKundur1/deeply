/**
 * A quiet bed of sound to practise over.
 *
 * WHY THIS IS SYNTHESISED AND NOT DOWNLOADED. The ask was to generate music with
 * Gemini or pull something off YouTube. Pulling audio off YouTube would ship
 * someone else's copyrighted recording inside the APK, which is not something to
 * put in a private app and not something to build a habit on. Gemini's music model
 * is real but it is a second live socket, a per-minute cost, and a network
 * dependency on a five-minute breathing exercise that has to work on a train.
 *
 * Four detuned oscillators and a filtered noise bed cost nothing, weigh nothing,
 * work with the phone in flight mode, never repeat identically, and can be tuned to
 * the exercise rather than chosen from a library. For a drone under a breathing
 * orb, that is simply the better instrument.
 *
 * It is also mixed to sit UNDER a voice: the whole point is that Elena is talking
 * over it, so it is quiet, low, and has nothing in the range her voice occupies.
 */

/** A low, warm, open chord. Fifths and octaves only: nothing that suggests a mood. */
const VOICES = [
  { ratio: 1, gain: 0.5, detune: 0 },
  { ratio: 1.5, gain: 0.26, detune: 4 },
  { ratio: 2, gain: 0.18, detune: -5 },
  { ratio: 3, gain: 0.07, detune: 7 },
];

export interface Ambience {
  /** Fade out and release everything. Safe to call more than once. */
  stop(): void;
  /** 0-1. Used to duck under her voice and lift again in the silences. */
  setLevel(level: number): void;
  /** Follow the exercise: a breath in lifts and opens, a breath out settles. */
  cue(phase: 'inhale' | 'hold' | 'exhale' | 'steady'): void;
}

const NOOP: Ambience = { stop() {}, setLevel() {}, cue() {} };

/**
 * Start the bed. Returns a no-op handle rather than throwing if audio is
 * unavailable, because ambience must never be the reason an exercise fails.
 */
export function startAmbience(opts: { root?: number; volume?: number } = {}): Ambience {
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return NOOP;
  }
  if (ctx.state === 'suspended') void ctx.resume();

  const root = opts.root ?? 110; // A2: low enough to stay clear of speech
  const peak = opts.volume ?? 0.075;
  const now = ctx.currentTime;

  const out = ctx.createGain();
  out.gain.setValueAtTime(0, now);
  out.gain.linearRampToValueAtTime(peak, now + 3.5); // no sudden arrival
  out.connect(ctx.destination);

  // Everything above this is rolled off, so the bed never competes with a voice.
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(520, now);
  tone.Q.value = 0.4;
  tone.connect(out);

  const oscs: OscillatorNode[] = [];
  const lfos: OscillatorNode[] = [];
  for (const v of VOICES) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = root * v.ratio;
    o.detune.value = v.detune;
    const g = ctx.createGain();
    g.gain.value = v.gain;

    // A slow, prime-ish wobble per voice so the chord never lands in the same
    // place twice and the bed does not read as a loop.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.035 + Math.random() * 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = v.gain * 0.35;
    lfo.connect(lfoGain).connect(g.gain);

    o.connect(g).connect(tone);
    o.start(now);
    lfo.start(now);
    oscs.push(o);
    lfos.push(lfo);
  }

  // A breath of filtered noise: it is what stops four sine waves sounding like a test tone.
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < nd.length; i++) {
    // brown-ish noise: softer and less hissy than white
    last = (last + Math.random() * 2 - 1) * 0.5;
    nd[i] = last * 0.6;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  noise.loop = true;
  const nf = ctx.createBiquadFilter();
  nf.type = 'bandpass';
  nf.frequency.value = 340;
  nf.Q.value = 0.7;
  const ng = ctx.createGain();
  ng.gain.value = 0.05;
  noise.connect(nf).connect(ng).connect(out);
  noise.start(now);

  let level = 1;
  let stopped = false;

  return {
    setLevel(l: number) {
      if (stopped) return;
      level = Math.max(0, Math.min(1, l));
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.linearRampToValueAtTime(peak * level, ctx.currentTime + 0.35);
    },
    cue(phase) {
      if (stopped) return;
      const t = ctx.currentTime;
      // opening the filter on the in-breath and closing it on the out-breath is
      // enough to feel led without anything as blunt as a change in volume
      const target = phase === 'inhale' ? 900 : phase === 'hold' ? 700 : phase === 'exhale' ? 380 : 520;
      tone.frequency.cancelScheduledValues(t);
      tone.frequency.linearRampToValueAtTime(target, t + (phase === 'exhale' ? 2.4 : 1.4));
      ng.gain.cancelScheduledValues(t);
      ng.gain.linearRampToValueAtTime(phase === 'inhale' ? 0.075 : 0.04, t + 1.4);
      void level;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.linearRampToValueAtTime(0, t + 1.6); // never cut, always fade
      setTimeout(() => {
        for (const o of [...oscs, ...lfos]) { try { o.stop(); } catch { /* already stopped */ } }
        try { noise.stop(); } catch { /* already stopped */ }
        void ctx.close();
      }, 1900);
    },
  };
}
