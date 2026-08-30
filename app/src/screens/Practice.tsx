import { useMemo } from 'react';
import { useStore, completedSessions } from '../lib/store';
import {
  allActivities, byId, dailyPlan, dateKey, doneToday, completedToday, practiceStreak,
} from '../lib/activities';
import { Icon } from '../components/ui';

const iconImages = import.meta.glob('../assets/icons/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const iconFor = (id: string): string | undefined => iconImages[`../assets/icons/${id}.jpg`];

function Ring({ done, total, size = 52 }: { done: number; total: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const frac = total === 0 ? 0 : done / total;
  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-high)" strokeWidth="5" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none"
        stroke="url(#ringGrad)" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${c * frac} ${c}`}
        style={{ transition: 'stroke-dasharray 0.5s ease' }}
      />
      <defs>
        <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent)" />
          <stop offset="100%" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function Practice({ onSettings, onOpen }: { onSettings: () => void; onOpen: (id: string) => void }) {
  const logs = useStore((s) => s.activityLogs);
  const state = useStore((s) => s);

  const now = Date.now();
  const recentTopics = useMemo(
    () => completedSessions(state).slice(-3).flatMap((s) => s.topics),
    [state],
  );
  const plan = useMemo(() => dailyPlan(dateKey(now), recentTopics), [recentTopics, now]);
  const doneCount = completedToday(logs, plan, now);
  const streak = practiceStreak(logs, now);

  const Tile = ({ id }: { id: string }) => {
    const a = byId(id);
    if (!a) return null;
    const done = doneToday(logs, id, now);
    const img = iconFor(id);
    return (
      <button
        className="card row"
        style={{ gap: 14, padding: 16, textAlign: 'left', opacity: done ? 0.72 : 1, width: '100%', alignItems: 'flex-start' }}
        onClick={() => onOpen(a.id)}
      >
        {img ? (
          <img src={img} alt="" style={{ width: 54, height: 54, minWidth: 54, borderRadius: 15, objectFit: 'cover', marginTop: 1 }} />
        ) : (
          <div style={{ width: 54, height: 54, minWidth: 54, borderRadius: 15, background: 'var(--accent-soft)' }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 7 }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>{a.title}</span>
            {done && (
              <span style={{ color: 'var(--good)', fontSize: 13, lineHeight: 1 }} aria-label="done today">✓</span>
            )}
          </div>
          <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 3 }}>
            {a.minutes} min · {a.kind === 'timed' ? 'guided timer' : a.kind === 'steps' ? 'step by step' : 'journal'}
          </div>
          <div style={{ color: 'var(--text-2)', fontSize: 13, marginTop: 5, lineHeight: 1.45 }}>{a.blurb}</div>
        </div>
        <Icon name="chevR" size={17} />
      </button>
    );
  };

  return (
    <div className="screen fade-in stack" style={{ gap: 18 }}>
      <div className="spread">
        <h1 style={{ fontSize: 24 }}>Practice</h1>
        <div className="row" style={{ gap: 8 }}>
          {streak > 0 && (
            <div className="chip on" style={{ gap: 5 }}>
              <Icon name="flame" size={14} /> {streak} day{streak > 1 ? 's' : ''}
            </div>
          )}
          <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="gear" /></button>
        </div>
      </div>

      <div className="card row" style={{ gap: 16 }}>
        <div style={{ position: 'relative', width: 52, height: 52 }}>
          <Ring done={doneCount} total={plan.length} />
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12.5, fontWeight: 600 }}>
            {doneCount}/{plan.length}
          </div>
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 15 }}>
            {doneCount === plan.length ? 'Today is complete' : "Today's practice"}
          </div>
          <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>
            {doneCount === plan.length
              ? 'All three done. That genuinely counts.'
              : 'Three small exercises, chosen for you.'}
          </div>
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        {plan.map((id) => <Tile key={id} id={id} />)}
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Full library</div>
        {allActivities().filter((a) => !plan.includes(a.id)).map((a) => <Tile key={a.id} id={a.id} />)}
      </div>

    </div>
  );
}

