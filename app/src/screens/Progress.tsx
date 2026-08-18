import { useMemo } from 'react';
import { useStore, completedSessions, streakDays } from '../lib/store';
import { Icon } from '../components/ui';
import { practiceStreak, byId } from '../lib/activities';

function MoodChart({ points }: { points: { pre?: number; post?: number }[] }) {
  const recent = points.slice(-14);
  if (recent.length < 2) return null;
  const W = 300, H = 110, P = 10;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, recent.length - 1);
  const y = (v: number) => H - P - ((v - 1) * (H - 2 * P)) / 9;
  const line = (key: 'pre' | 'post') =>
    recent
      .map((p, i) => ({ v: p[key], i }))
      .filter((p) => p.v != null)
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${x(p.i).toFixed(1)},${y(p.v!).toFixed(1)}`)
      .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {[1, 5, 10].map((v) => (
        <line key={v} x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="rgba(244,239,234,0.07)" strokeWidth="1" />
      ))}
      <path d={line('pre')} fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 5" />
      <path d={line('post')} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />
      {recent.map((p, i) =>
        p.post != null ? <circle key={i} cx={x(i)} cy={y(p.post)} r="3.2" fill="var(--accent)" /> : null,
      )}
    </svg>
  );
}

export default function Progress({ onSettings, onOpenWins }: { onSettings: () => void; onOpenWins: () => void }) {
  const state = useStore((s) => s);
  const done = completedSessions(state);
  const streak = streakDays(state);
  const hw = state.homework;
  const hwDone = hw.filter((h) => h.status === 'done').length;
  const hwRate = hw.length ? Math.round((100 * hwDone) / hw.filter((h) => h.status !== 'pending').length || 0) : 0;
  const minutes = Math.round(done.reduce((a, s) => a + ((s.endedAt ?? s.startedAt) - s.startedAt), 0) / 60000);

  const topics = useMemo(() => {
    const m = new Map<string, number>();
    done.forEach((s) => s.topics.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [done]);

  const journalWins = useMemo(
    () => state.activityLogs
      .filter((l) => l.activityId === 'win-log' && l.note)
      .slice(-4)
      .map((l) => (l.note ?? '').split('\n').slice(1).join(' ').trim())
      .filter(Boolean),
    [state.activityLogs],
  );
  const wins = useMemo(() => [...done.flatMap((s) => s.wins), ...journalWins].slice(-6).reverse(), [done, journalWins]);
  const pStreak = practiceStreak(state.activityLogs, Date.now());
  const activitiesDone = state.activityLogs.length;
  const favActivity = useMemo(() => {
    const m = new Map<string, number>();
    state.activityLogs.forEach((l) => m.set(l.activityId, (m.get(l.activityId) ?? 0) + 1));
    const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? byId(top[0])?.title : null;
  }, [state.activityLogs]);
  const moods = done.map((s) => ({ pre: s.moodPre, post: s.moodPost }));
  const lifted = done.filter((s) => s.moodPre != null && s.moodPost != null);
  const avgLift = lifted.length
    ? (lifted.reduce((a, s) => a + (s.moodPost! - s.moodPre!), 0) / lifted.length).toFixed(1)
    : null;

  return (
    <div className="screen fade-in stack" style={{ gap: 18 }}>
      <div className="spread">
        <h1 style={{ fontSize: 24 }}>Progress</h1>
        <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="gear" /></button>
      </div>

      <div className="stat-row">
        <div className="card stat">
          <div className="v">{done.length}</div>
          <div className="k">sessions</div>
        </div>
        <div className="card stat">
          <div className="v">{streak}</div>
          <div className="k">day streak</div>
        </div>
        <div className="card stat">
          <div className="v">{minutes < 60 ? `${minutes}m` : `${(minutes / 60).toFixed(1)}h`}</div>
          <div className="k">time in session</div>
        </div>
        <div className="card stat">
          <div className="v">{avgLift != null ? (Number(avgLift) >= 0 ? `+${avgLift}` : avgLift) : '—'}</div>
          <div className="k">avg mood lift</div>
        </div>
        <div className="card stat">
          <div className="v">{activitiesDone}</div>
          <div className="k">exercises done</div>
        </div>
        <div className="card stat">
          <div className="v">{pStreak}</div>
          <div className="k">practice streak</div>
        </div>
      </div>

      {favActivity && (
        <div className="card spread">
          <span style={{ color: 'var(--text-2)', fontSize: 14 }}>Most practiced</span>
          <span style={{ fontWeight: 600, fontSize: 14 }}>{favActivity}</span>
        </div>
      )}

      {moods.filter((m) => m.post != null).length >= 2 && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="label">Mood, session by session</div>
          <div className="card">
            <MoodChart points={moods} />
            <div className="row" style={{ justifyContent: 'center', gap: 18, marginTop: 8, fontSize: 11.5, color: 'var(--text-3)' }}>
              <span className="row" style={{ gap: 6 }}>
                <span style={{ width: 14, height: 0, borderTop: '2px dashed var(--text-3)' }} /> before
              </span>
              <span className="row" style={{ gap: 6 }}>
                <span style={{ width: 14, height: 2, background: 'var(--accent)', borderRadius: 1 }} /> after
              </span>
            </div>
          </div>
        </div>
      )}

      {hw.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="label">Practice between sessions</div>
          <div className="card stack" style={{ gap: 10 }}>
            <div className="spread">
              <span style={{ fontSize: 14, color: 'var(--text-2)' }}>{hwDone} of {hw.length} completed</span>
              <span style={{ fontWeight: 600, color: 'var(--good)' }}>{Number.isFinite(hwRate) ? `${hwRate}%` : '—'}</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-high)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${hw.length ? (100 * hwDone) / hw.length : 0}%`, background: 'var(--accent-grad)', borderRadius: 3, transition: 'width 0.4s ease' }} />
            </div>
          </div>
        </div>
      )}

      {topics.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="label">What you've worked on</div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {topics.map(([t, n]) => (
              <span key={t} className="chip">{t}{n > 1 ? ` · ${n}` : ''}</span>
            ))}
          </div>
        </div>
      )}

      {wins.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          <button className="spread" style={{ textAlign: 'left' }} onClick={onOpenWins}>
            <span className="label">Wins worth keeping</span>
            <span style={{ color: 'var(--text-3)', fontSize: 11.5 }}>See all ›</span>
          </button>
          <div className="card stack" style={{ gap: 10 }}>
            {wins.map((w, i) => (
              <div key={i} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--good)', marginTop: 1 }}>✦</span>
                <span style={{ fontSize: 14, color: 'var(--text-2)', lineHeight: 1.5 }}>{w}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {done.length === 0 && (
        <div className="card center" style={{ padding: 36, gap: 8 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>Nothing to show yet</div>
          <div style={{ color: 'var(--text-3)', fontSize: 13.5 }}>Your first session starts the story.</div>
        </div>
      )}
    </div>
  );
}
