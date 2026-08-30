import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { getMatrix, rebuildMatrix, matrixStats, TRAIT_LABELS, type PNode, type NodeKind, type Matrix } from '../lib/personality';
import { factCount } from '../lib/memory';
import { pushBack } from '../lib/backnav';
import { Icon } from '../components/ui';

/**
 * The Personality Matrix.
 *
 * A rotatable, zoomable map of him: every node something he said, every edge a way
 * one thing feeds another. Drag to turn it, pinch or scroll to come closer, tap a
 * node to read what it is built on.
 *
 * Drawn with a hand-rolled projection onto a 2D canvas rather than a 3D library.
 * Forty glowing points and sixty lines do not need a scene graph, a material system
 * or a renderer; they need a rotation matrix and a painter's-algorithm sort. The
 * whole thing is about two hundred lines against roughly 600 KB of three.js, it
 * starts instantly in the Android WebView, and it is one less thing to keep current.
 *
 * The form is a brain: two lobes with a fissure between them, nodes suspended inside
 * the volume rather than scattered in a ball, so turning it reads as turning
 * something rather than stirring it.
 */

const KIND_COLOR: Record<NodeKind, string> = {
  trait: '#8b9dc3',
  value: '#c9a227',
  fear: '#c2603f',
  strength: '#5d9b76',
  pattern: '#9b7bb8',
  relationship: '#4f92c4',
  wound: '#b0526b',
  desire: '#d98c4a',
  body: '#6fa8a0',
};
const KIND_LABEL: Record<NodeKind, string> = {
  trait: 'How he tends to be', value: 'What he holds to', fear: 'What he moves away from',
  strength: 'What he can build on', pattern: 'A loop he repeats', relationship: 'Someone in his life',
  wound: 'Something that still costs him', desire: 'What he is moving toward', body: 'Body and physical',
};

interface P3 { x: number; y: number; z: number }

/**
 * Where a node sits inside the brain.
 *
 * Deterministic from the node id, so a node keeps its place across rebuilds and the
 * map stays recognisable instead of rearranging itself every time she learns
 * something. Lobe side comes from the id too, and heavier nodes are pulled toward
 * the centre, so what matters most sits at the core rather than out on the surface.
 */
function place(id: string, weight: number): P3 {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  const r1 = ((h >>> 0) % 1000) / 1000;
  const r2 = ((Math.imul(h, 48271) >>> 0) % 1000) / 1000;
  const r3 = ((Math.imul(h, 69621) >>> 0) % 1000) / 1000;

  const side = r1 < 0.5 ? -1 : 1;
  // even spread through the volume, not clustered at the middle
  const radius = Math.cbrt(0.25 + 0.75 * r2) * (1.12 - weight * 0.35);
  const theta = r3 * Math.PI * 2;
  const phi = Math.acos(2 * ((h >>> 8) % 1000) / 1000 - 1);

  return {
    // lobes are pushed apart along x, leaving the fissure down the middle
    x: (Math.sin(phi) * Math.cos(theta) * 0.52 + side * 0.42) * radius,
    y: Math.sin(phi) * Math.sin(theta) * 0.74 * radius,
    z: Math.cos(phi) * 0.86 * radius,
  };
}

export default function MatrixScreen({ onClose }: { onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [matrix, setMatrix] = useState<Matrix>(() => getMatrix());
  const [selected, setSelected] = useState<PNode | null>(null);
  const [building, setBuilding] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => pushBack(onClose), [onClose]);

  const stats = useMemo(() => matrixStats(), [matrix]);
  const positions = useMemo(() => {
    const m = new Map<string, P3>();
    for (const n of matrix.nodes) m.set(n.id, place(n.id, n.weight));
    return m;
  }, [matrix]);

  /* ── camera, driven by touch ── */
  const cam = useRef({ yaw: 0.5, pitch: -0.18, zoom: 1, spin: 0.0016 });
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  const pinch = useRef<number | null>(null);
  /** Where each node landed last frame, so a tap can be matched to one. */
  const hits = useRef<{ id: string; x: number; y: number; r: number }[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let w = 0; let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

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
    const ink = css.getPropertyValue('--text').trim() || '#2b2521';
    const faint = css.getPropertyValue('--line-strong').trim() || 'rgba(0,0,0,.12)';

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = cam.current;
      if (!drag.current) c.yaw += c.spin; // a slow idle turn, so it reads as alive

      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const scale = Math.min(w, h) * 0.36 * c.zoom;

      const cosY = Math.cos(c.yaw); const sinY = Math.sin(c.yaw);
      const cosP = Math.cos(c.pitch); const sinP = Math.sin(c.pitch);

      const project = (p: P3) => {
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.x * sinY + p.z * cosY;
        const y1 = p.y * cosP - z1 * sinP;
        const z2 = p.y * sinP + z1 * cosP;
        // mild perspective: enough to read as depth, not enough to distort
        const persp = 2.6 / (2.6 + z2);
        return { x: cx + x1 * scale * persp, y: cy + y1 * scale * persp, z: z2, persp };
      };

      // the hull, so the form is legible even when nodes are sparse
      ctx.strokeStyle = faint;
      ctx.lineWidth = 1;
      for (let lobe = -1; lobe <= 1; lobe += 2) {
        for (let ring = 0; ring < 3; ring++) {
          ctx.beginPath();
          const tilt = (ring - 1) * 0.5;
          for (let a = 0; a <= 64; a++) {
            const t = (a / 64) * Math.PI * 2;
            const p = project({
              x: Math.cos(t) * 0.52 + lobe * 0.42,
              y: Math.sin(t) * 0.74 * Math.cos(tilt),
              z: Math.sin(t) * 0.86 * Math.sin(tilt),
            });
            a === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
        }
      }

      const drawn = matrix.nodes
        .map((n) => ({ n, p: project(positions.get(n.id) ?? { x: 0, y: 0, z: 0 }) }))
        .sort((a, b) => b.p.z - a.p.z); // painter's algorithm: far first
      const at = new Map(drawn.map((d) => [d.n.id, d.p]));

      // edges under the nodes, dimmed by depth
      for (const e of matrix.edges) {
        const a = at.get(e.from); const b = at.get(e.to);
        if (!a || !b) continue;
        const depth = (a.persp + b.persp) / 2;
        ctx.globalAlpha = Math.max(0.05, (depth - 0.55) * 0.7) * (0.35 + e.strength * 0.5);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 0.6 + e.strength * 1.1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        // bow the line away from the centre so parallel edges stay distinguishable
        ctx.quadraticCurveTo((a.x + b.x) / 2 + (a.y - b.y) * 0.12, (a.y + b.y) / 2 + (b.x - a.x) * 0.12, b.x, b.y);
        ctx.stroke();
      }

      hits.current = [];
      for (const { n, p } of drawn) {
        const near = Math.max(0, Math.min(1, (p.persp - 0.6) / 0.55));
        const r = (3.2 + n.weight * 8.5) * p.persp * c.zoom ** 0.35;
        const isSel = selected?.id === n.id;
        ctx.globalAlpha = (0.3 + near * 0.7) * (0.42 + n.confidence * 0.58);
        const col = KIND_COLOR[n.kind];

        // a soft halo, which is what makes a flat dot read as a light in a volume
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
        glow.addColorStop(0, col);
        glow.addColorStop(1, 'transparent');
        ctx.globalAlpha *= isSel ? 0.55 : 0.22;
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.4, 0, Math.PI * 2); ctx.fill();

        ctx.globalAlpha = (0.3 + near * 0.7) * (0.42 + n.confidence * 0.58);
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
        if (isSel) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = col; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2); ctx.stroke();
        }

        // only label what is near the front and matters, or the map turns to soup
        if ((n.weight > 0.55 && near > 0.55) || isSel) {
          ctx.globalAlpha = isSel ? 1 : 0.35 + near * 0.45;
          ctx.fillStyle = ink;
          ctx.font = `${isSel ? 600 : 500} ${Math.round(10.5 * Math.max(0.85, p.persp))}px var(--font-body), system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label, p.x, p.y - r - 7);
        }
        hits.current.push({ id: n.id, x: p.x, y: p.y, r: Math.max(r + 8, 16) });
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [matrix, positions, selected]);

  /* ── gestures ── */
  const dist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  const onDown = (x: number, y: number) => { drag.current = { x, y, moved: 0 }; };
  const onMove = (x: number, y: number) => {
    const d = drag.current;
    if (!d) return;
    const dx = x - d.x; const dy = y - d.y;
    d.moved += Math.abs(dx) + Math.abs(dy);
    cam.current.yaw += dx * 0.006;
    cam.current.pitch = Math.max(-1.2, Math.min(1.2, cam.current.pitch + dy * 0.006));
    d.x = x; d.y = y;
  };
  const onUp = (x: number, y: number) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved > 10) return; // a turn, not a tap
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = x - rect.left; const py = y - rect.top;
    // nearest node under the finger, front-most first
    let best: { id: string; d: number } | null = null;
    for (const h of hits.current) {
      const dd = Math.hypot(h.x - px, h.y - py);
      if (dd <= h.r && (!best || dd < best.d)) best = { id: h.id, d: dd };
    }
    setSelected(best ? matrix.nodes.find((n) => n.id === best!.id) ?? null : null);
  };

  const rebuild = async () => {
    if (building) return;
    setBuilding(true);
    setNote('');
    const before = matrixStats().nodes;
    const m = await rebuildMatrix();
    setMatrix({ ...m });
    setBuilding(false);
    setNote(
      m.nodes.length === 0
        ? `Not enough to go on yet — she has ${factCount()} notes about you. Have a session or two and come back.`
        : before === 0
          ? `Drawn from ${factCount()} notes across your sessions.`
          : `Redrawn. ${m.nodes.length} things she is holding about you.`,
    );
  };

  const empty = matrix.nodes.length === 0;

  return (
    <div className="matrix-screen fade-in">
      <div className="talk-head">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><Icon name="x" /></button>
        <div className="talk-head-name">
          <div className="t1">Personality Matrix</div>
          <div className="t2">{empty ? 'Not drawn yet' : `${stats.nodes} nodes · ${stats.edges} connections`}</div>
        </div>
        <button className="icon-btn" onClick={rebuild} aria-label="Rebuild" disabled={building}>
          <Icon name={building ? 'clock' : 'refresh'} />
        </button>
      </div>

      <div className="matrix-stage">
        <canvas
          ref={canvasRef}
          className="matrix-canvas"
          aria-label="A rotatable map of what Dr. Elena understands about you"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onDown(e.clientX, e.clientY); }}
          onPointerMove={(e) => onMove(e.clientX, e.clientY)}
          onPointerUp={(e) => onUp(e.clientX, e.clientY)}
          onPointerCancel={() => { drag.current = null; }}
          onWheel={(e) => {
            cam.current.zoom = Math.max(0.55, Math.min(3.2, cam.current.zoom * (e.deltaY > 0 ? 0.93 : 1.075)));
          }}
          onTouchStart={(e) => { if (e.touches.length === 2) { pinch.current = dist(e.touches); drag.current = null; } }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && pinch.current) {
              const d = dist(e.touches);
              cam.current.zoom = Math.max(0.55, Math.min(3.2, cam.current.zoom * (d / pinch.current)));
              pinch.current = d;
            }
          }}
          onTouchEnd={() => { pinch.current = null; }}
        />
        {empty && (
          <div className="matrix-empty">
            <p>She has not drawn this yet.</p>
            <p className="hint">
              It builds itself out of what you tell her across sessions — every point here is
              something you actually said. Have a session or two, then draw it.
            </p>
            <button className="btn" onClick={rebuild} disabled={building}>
              {building ? 'Drawing…' : 'Draw it now'}
            </button>
          </div>
        )}
      </div>

      {note && <p className="matrix-note">{note}</p>}

      {selected && (
        <div className="matrix-detail">
          <div className="matrix-detail-head">
            <span className="matrix-dot" style={{ background: KIND_COLOR[selected.kind] }} />
            <div>
              <div className="t1">{selected.label}</div>
              <div className="t2">{KIND_LABEL[selected.kind]}</div>
            </div>
            <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close"><Icon name="x" /></button>
          </div>
          <div className="matrix-meter" aria-label={`Confidence ${Math.round(selected.confidence * 100)} percent`}>
            <span style={{ width: `${Math.round(selected.confidence * 100)}%`, background: KIND_COLOR[selected.kind] }} />
          </div>
          <p className="hint">
            {selected.confidence > 0.8 ? 'She is confident about this.'
              : selected.confidence > 0.45 ? 'She thinks this is likely.'
                : 'She is not sure of this yet.'}
          </p>
          {selected.evidence.length > 0 && (
            <>
              <div className="matrix-sub">What it is built on</div>
              <ul className="matrix-evidence">
                {selected.evidence.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </>
          )}
        </div>
      )}

      {!empty && !selected && matrix.traits && (
        <div className="matrix-traits">
          <div className="matrix-sub">How you tend to be</div>
          {(Object.keys(TRAIT_LABELS) as (keyof typeof TRAIT_LABELS)[]).map((k) => (
            <div className="trait-row" key={k}>
              <span className="trait-name">{TRAIT_LABELS[k].name}</span>
              <div className="trait-track">
                <span className="trait-fill" style={{ left: `${Math.round(matrix.traits![k] * 100)}%` }} />
              </div>
              <span className="trait-end">
                {matrix.traits![k] > 0.62 ? TRAIT_LABELS[k].high
                  : matrix.traits![k] < 0.38 ? TRAIT_LABELS[k].low : 'Somewhere in the middle'}
              </span>
            </div>
          ))}
          <p className="hint">
            These five are a lens, not a measurement. Reading personality from conversation the way
            this does lands around r=0.29 against what people say about themselves, and it tends to
            flatter. The points above the dials are the solid part — each one is something you said.
          </p>
        </div>
      )}
    </div>
  );
}
