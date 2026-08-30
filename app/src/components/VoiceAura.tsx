import { useEffect, useRef } from 'react';

/**
 * The living surface of a conversation.
 *
 * A counselling call has almost nothing on screen, which is the point — but a
 * still portrait with a word under it gives you no sense that anyone is there.
 * This draws the room's air: rings that breathe while she listens, warm waves
 * that open outward on her actual voice, cool rings that draw inward on yours,
 * and a slow orbit while she is thinking.
 *
 * It is driven by real amplitude from the audio graph, not by a timer imitating
 * one, so when she pauses the light pauses with her. Everything is one canvas and
 * a handful of arcs: no library, no DOM churn, and it idles at a low frame cost
 * because nothing animates when nothing is happening.
 */
export type AuraState = 'idle' | 'listening' | 'thinking' | 'speaking';

export function VoiceAura({ state, levels, size = 300 }: {
  state: AuraState;
  /** Live loudness, 0-1 each. Read every frame; must be cheap. */
  levels: () => { mic: number; out: number };
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const levelsRef = useRef(levels);
  levelsRef.current = levels;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    let w = 0; let h = 0;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--accent').trim() || '#d2603c';
    const calm = css.getPropertyValue('--accent-2').trim() || '#4e7a66';

    /** Waves released on her voice; each one expands and fades on its own. */
    const waves: { r: number; a: number; warm: boolean }[] = [];
    let smooth = 0;      // the level, eased, so a hard consonant is not a jolt
    let breath = 0;      // the idle rise and fall
    let spin = 0;        // the thinking orbit
    let lastEmit = 0;
    let raf = 0;

    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const st = stateRef.current;
      const { mic, out } = levelsRef.current();
      const speaking = st === 'speaking';
      const target = speaking ? out : st === 'listening' ? mic : 0;
      smooth += (target - smooth) * 0.16;
      breath += 0.011;
      spin += st === 'thinking' ? 0.028 : 0.006;

      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const base = Math.min(w, h) * 0.29;

      // release a wave when the voice actually pushes, not on a metronome
      if ((speaking || st === 'listening') && smooth > 0.1 && t - lastEmit > 190) {
        lastEmit = t;
        waves.push({ r: speaking ? base * 1.02 : base * 1.75, a: Math.min(0.42, 0.16 + smooth * 0.5), warm: speaking });
      }

      for (let i = waves.length - 1; i >= 0; i--) {
        const wv = waves[i];
        // hers open outward; his draw inward, toward her
        wv.r += wv.warm ? 1.5 : -1.25;
        wv.a *= 0.976;
        if (wv.a < 0.012 || wv.r < base * 0.98 || wv.r > Math.min(w, h) * 0.62) {
          waves.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, wv.r, 0, Math.PI * 2);
        ctx.strokeStyle = wv.warm ? accent : calm;
        ctx.globalAlpha = wv.a;
        ctx.lineWidth = wv.warm ? 2.1 : 1.5;
        ctx.stroke();
      }

      // the steady halo: always there, breathing, swelling with the voice
      const swell = base * (1.045 + Math.sin(breath) * 0.02 + smooth * 0.13);
      const glow = ctx.createRadialGradient(cx, cy, base * 0.92, cx, cy, swell * 1.5);
      glow.addColorStop(0, speaking ? accent : calm);
      glow.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.1 + smooth * 0.3;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, swell * 1.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.3 + smooth * 0.4;
      ctx.strokeStyle = speaking ? accent : calm;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, swell, 0, Math.PI * 2);
      ctx.stroke();

      // thinking: three points going round, so a pause reads as work not a stall
      if (st === 'thinking') {
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * Math.PI * 2) / 3;
          const r = base * 1.16;
          ctx.globalAlpha = 0.5 - i * 0.11;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return <canvas ref={ref} className="voice-aura" style={{ width: size, height: size }} aria-hidden="true" />;
}
