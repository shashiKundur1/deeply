import { useMemo, useState } from 'react';
import { useStore, completedSessions, streakDays, addLetter, sessionDuration } from '../lib/store';
import { practiceStreak, heatGrid } from '../lib/activities';
import { allDomains, coverage, missingDomains } from '../lib/intake';
import { weeklyLetter } from '../lib/counselor';
import { Icon, Sheet } from '../components/ui';
import { matrixStats } from '../lib/personality';

const weekKey = (d = new Date()) => {
  const t = new Date(d);
  t.setHours(0, 0, 0, 0);
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7));
  const w1 = new Date(t.getFullYear(), 0, 4);
  return `${t.getFullYear()}-W${1 + Math.round(((t.getTime() - w1.getTime()) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7)}`;
};

/* ---------- interactive mood chart ---------- */
function MoodChart({ sessions }: { sessions: { pre?: number; post?: number; startedAt: number }[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const recent = sessions.filter((s) => s.post != null).slice(-14);
  if (recent.length < 2) return <div style={{ color: 'var(--text-3)', fontSize: 13, textAlign: 'center', padding: 20 }}>Two finished sessions unlock your mood curve.</div>;
  const W = 340, H = 150, P = 16;
  const x = (i: number) => P + (i * (W - 2 * P)) / (recent.length - 1);
  const y = (v: number) => H - P - ((v - 1) * (H - 2 * P)) / 9;
  const pts = recent.map((p, i) => [x(i), y(p.post!)] as const);
  const path = pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const area = `${path} L${pts.at(-1)![0].toFixed(1)},${H - P} L${pts[0][0].toFixed(1)},${H - P} Z`;
  const s = sel != null ? recent[sel] : null;

  return (
    <div style={{ position: 'relative' }}>
      {s && (
        <div className="viz-tip" style={{ left: x(sel!), top: y(s.post!) }}>
          {new Date(s.startedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {s.pre ?? ', '} → {s.post}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}
        onClick={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0, bd = 1e9;
          pts.forEach(([xx], i) => { const d = Math.abs(xx - px); if (d < bd) { bd = d; best = i; } });
          setSel(sel === best ? null : best);
        }}
      >
        {[1, 5, 10].map((v) => (
          <g key={v}>
            <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
            <text x={W - P + 2} y={y(v) + 4} fontSize="9" fill="var(--text-3)">{v}</text>
          </g>
        ))}
        <path d={area} fill="var(--accent)" opacity="0.10" />
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {pts.map(([px, py], i) => (
          <circle key={i} cx={px} cy={py} r={sel === i ? 6 : 4}
            fill={sel === i ? 'var(--accent)' : 'var(--bg-raised)'}
            stroke="var(--accent)" strokeWidth="2" style={{ transition: 'r 0.15s ease' }} />
        ))}
      </svg>
      <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-3)', marginTop: 2 }}>mood after each session, tap a point</div>
    </div>
  );
}

/* ---------- practice heatmap ---------- */
function Heatmap({ grid }: { grid: { key: string; count: number; inFuture: boolean }[][] }) {
  const [sel, setSel] = useState<{ key: string; count: number } | null>(null);
  const CELL = 22, GAP = 5;
  const W = grid.length * (CELL + GAP);
  const H = 7 * (CELL + GAP);
  const max = Math.max(1, ...grid.flat().map((c) => c.count));
  return (
    <div style={{ position: 'relative' }}>
      {sel && (
        <div className="viz-tip" style={{ left: '50%', top: -6 }}>
          {new Date(sel.key).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {sel.count} exercise{sel.count === 1 ? '' : 's'}
        </div>
      )}
      <div style={{ overflowX: 'auto' }}>
        <svg width={W} height={H} style={{ display: 'block', margin: '0 auto' }}>
          {grid.map((col, ci) => col.map((c, ri) => (
            <rect
              key={c.key}
              className="heat-cell"
              x={ci * (CELL + GAP)} y={ri * (CELL + GAP)} width={CELL} height={CELL} rx={6}
              fill={c.count === 0 ? 'var(--bg-high)' : 'var(--accent)'}
              opacity={c.inFuture ? 0.15 : c.count === 0 ? 1 : 0.35 + 0.65 * (c.count / max)}
              onClick={() => !c.inFuture && setSel(sel?.key === c.key ? null : { key: c.key, count: c.count })}
            />
          )))}
        </svg>
      </div>
      <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-3)', marginTop: 6 }}>last 12 weeks of practice, tap a day</div>
    </div>
  );
}

/* ---------- topic bars ---------- */
function TopicBars({ topics }: { topics: [string, number][] }) {
  if (!topics.length) return <div style={{ color: 'var(--text-3)', fontSize: 13, textAlign: 'center', padding: 20 }}>Topics you work on will appear here.</div>;
  const max = topics[0][1];
  return (
    <div className="stack" style={{ gap: 10 }}>
      {topics.slice(0, 6).map(([t, n]) => (
        <div key={t} className="row" style={{ gap: 10 }}>
          <span style={{ width: 120, minWidth: 120, fontSize: 13, color: 'var(--text-2)', textAlign: 'right' }}>{t}</span>
          <div style={{ flex: 1, height: 20, borderRadius: 10, background: 'var(--bg-high)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(100 * n) / max}%`, background: 'var(--accent)', opacity: 0.8, borderRadius: 10, transition: 'width 0.5s var(--spring)' }} />
          </div>
          <span style={{ width: 20, fontSize: 12.5, fontWeight: 600, color: 'var(--text-2)' }}>{n}</span>
        </div>
      ))}
    </div>
  );
}

export default function Progress({ onSettings, onOpenWins, onOpenMatrix }: { onSettings: () => void; onOpenWins: () => void; onOpenMatrix: () => void }) {
  const state = useStore((s) => s);
  const [view, setView] = useState<'mood' | 'practice' | 'topics'>('mood');
  const [letter, setLetter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const done = completedSessions(state);
  const sStreak = streakDays(state);
  const pStreak = practiceStreak(state.activityLogs, Date.now());
  const minutes = Math.round(done.reduce((a, s) => a + sessionDuration(s), 0) / 60000);
  const grid = useMemo(() => heatGrid(state.activityLogs, Date.now()), [state.activityLogs]);
  const topics = useMemo(() => {
    const m = new Map<string, number>();
    done.forEach((s) => s.topics.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [done]);
  const wins = useMemo(() => [
    ...done.flatMap((s) => s.wins), ...state.activityLogs.filter((l) => l.activityId === 'win-log' && l.note).map((l) => (l.note ?? '').split('\n').slice(1).join(' ').trim()),
  ].filter(Boolean), [done, state.activityLogs]);

  const wk = weekKey();
  const cached = state.letters.find((l) => l.weekKey === wk);

  const openLetter = async () => {
    if (cached) { setLetter(cached.text); return; }
    setBusy(true);
    try {
      const text = await weeklyLetter();
      addLetter({ weekKey: wk, text, createdAt: Date.now() });
      setLetter(text);
    } catch {
      setLetter("I couldn't finish this week's letter just now, try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const facts = state.intakeFacts ?? {};
  const custom = state.customDomains ?? [];
  const domains = allDomains(custom);
  const pct = coverage(facts, custom);
  const knownCount = domains.filter((d) => (facts[d.id] ?? '').trim()).length;
  const nextUp = missingDomains(facts, custom)[0];
  const ownExercises = (state.customActivities ?? []).length;
  // recomputed whenever a session lands, which is when the picture can have changed
  const mx = useMemo(() => matrixStats(), [state.sessions.length, state.activityLogs.length]);

  return (
    <div className="screen fade-in stack" style={{ gap: 20 }}>
      <div className="spread">
        <h1 style={{ fontSize: 24 }}>Progress</h1>
        <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="gear" /></button>
      </div>

      <div className="row stagger" style={{ justifyContent: 'space-between', padding: '0 4px' }}>
        <div className="hero-stat center"><div className="v">{done.length}</div><div className="k">sessions</div></div>
        <div className="hero-stat center"><div className="v">{sStreak}</div><div className="k">day streak</div></div>
        <div className="hero-stat center"><div className="v">{state.activityLogs.length}</div><div className="k">exercises</div></div>
        <div className="hero-stat center"><div className="v">{minutes < 60 ? `${minutes}m` : `${(minutes / 60).toFixed(1)}h`}</div><div className="k">together</div></div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">How well Elena knows you</div>
        <div className="card stack" style={{ gap: 10 }}>
          <div className="spread">
            <div style={{ fontSize: 14.5, fontWeight: 600 }}>{pct}% of your history</div>
            <div style={{ color: 'var(--text-3)', fontSize: 12.5 }}>{knownCount} of {domains.length} areas</div>
          </div>
          <div style={{ height: 7, borderRadius: 4, background: 'var(--bg-high)', overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', borderRadius: 4, background: 'var(--accent)', transition: 'width .6s var(--spring)' }} />
          </div>
          <div style={{ color: 'var(--text-2)', fontSize: 12.5, lineHeight: 1.5 }}>
            {nextUp
              ? `She still wants to understand your ${nextUp.label.toLowerCase()}. It will come up when it fits.`
              : 'She has the full picture. Everything from here builds on it.'}
          </div>
          {ownExercises > 0 && (
            <div style={{ color: 'var(--text-3)', fontSize: 12 }}>
              {ownExercises} {ownExercises === 1 ? 'exercise' : 'exercises'} she wrote for you, in Practice.
            </div>
          )}
        </div>
      </div>

      <button className="card matrix-entry" onClick={onOpenMatrix}>
        <span className="matrix-entry-orb" aria-hidden="true" />
        <span className="row-btn-text">
          <span className="t1">Personality Matrix</span>
          <span className="t2">
            {mx.nodes > 0
              ? `${mx.nodes} things she holds about you, and what each is built on`
              : 'The map she builds of you. Have a session or two, then open it.'}
          </span>
        </span>
        <Icon name="chevron" />
      </button>

      {(done.length > 0 || state.activityLogs.length > 0) && (
        <button className="card-hero spread" style={{ textAlign: 'left' }} onClick={openLetter} disabled={busy}>
          <div>
            <div className="t-title" style={{ fontSize: 16.5 }}>{busy ? 'Elena is writing…' : 'This week, from Dr. Elena'}</div>
            <div style={{ color: 'var(--text-2)', fontSize: 12.5, marginTop: 2 }}>A short letter about your week</div>
          </div>
          <Icon name="chevR" size={18} />
        </button>
      )}

      <div className="seg" role="tablist">
        {(['mood', 'practice', 'topics'] as const).map((v) => (
          <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)} role="tab" aria-selected={view === v}>
            {v === 'mood' ? 'Mood' : v === 'practice' ? 'Practice' : 'Topics'}
          </button>
        ))}
      </div>

      <div className="card" key={view}>
        {view === 'mood' && <MoodChart sessions={done.map((s) => ({ pre: s.moodPre, post: s.moodPost, startedAt: s.startedAt }))} />}
        {view === 'practice' && <Heatmap grid={grid} />}
        {view === 'topics' && <TopicBars topics={topics} />}
      </div>

      {pStreak > 0 && (
        <div className="card spread">
          <span style={{ fontSize: 14, color: 'var(--text-2)' }}>Practice streak</span>
          <span className="chip on" style={{ gap: 5 }}><Icon name="flame" size={14} /> {pStreak} day{pStreak > 1 ? 's' : ''}</span>
        </div>
      )}

      {wins.length > 0 && (
        <button className="card spread" style={{ textAlign: 'left' }} onClick={onOpenWins}>
          <div className="row" style={{ gap: 10 }}>
            <span style={{ color: 'var(--good)' }}>✦</span>
            <span style={{ fontSize: 14.5, fontWeight: 600 }}>{wins.length} win{wins.length > 1 ? 's' : ''} worth keeping</span>
          </div>
          <span style={{ color: 'var(--text-3)', fontSize: 11.5 }}>See all ›</span>
        </button>
      )}

      {done.length === 0 && state.activityLogs.length === 0 && (
        <div className="card center" style={{ padding: 36, gap: 8 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>Nothing to show yet</div>
          <div style={{ color: 'var(--text-3)', fontSize: 13.5 }}>Your first session starts the story.</div>
        </div>
      )}

      {letter && (
        <Sheet onClose={() => setLetter(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <h2 style={{ fontSize: 20, textAlign: 'center' }}>This week</h2>
            <div style={{ fontSize: 15, lineHeight: 1.7, color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>{letter}</div>
            <div style={{ textAlign: 'right', fontFamily: 'var(--font-display)', fontSize: 15 }}>, Dr. Elena</div>
            <button className="btn btn-primary" onClick={() => setLetter(null)}>Close</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
