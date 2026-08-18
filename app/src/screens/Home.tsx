import { useMemo } from 'react';
import { useStore, setHomeworkStatus, streakDays, completedSessions, unfinishedSession } from '../lib/store';
import { dailyPlan, dateKey, completedToday } from '../lib/activities';
import { syncNotifications } from '../lib/notify';
import { Icon } from '../components/ui';
import portrait from '../assets/elena.jpg';

function nextScheduled(schedule: { hour: number; minute: number; days: number[]; enabled: boolean }[]): Date | null {
  const now = new Date();
  let best: Date | null = null;
  for (const r of schedule.filter((x) => x.enabled)) {
    for (let add = 0; add < 8; add++) {
      const d = new Date(now);
      d.setDate(d.getDate() + add);
      d.setHours(r.hour, r.minute, 0, 0);
      if (d > now && r.days.includes(d.getDay())) {
        if (!best || d < best) best = d;
        break;
      }
    }
  }
  return best;
}

export default function Home({ onTalk, onNew, onPractice, onSettings, onOpenSession, onOpenHomework }: {
  onTalk: () => void;
  onNew: () => void;
  onPractice: () => void;
  onSettings: () => void;
  onOpenSession: (id: string) => void;
  onOpenHomework: () => void;
}) {
  const state = useStore((s) => s);
  const name = state.profile.name;
  const streak = streakDays(state);
  const done = completedSessions(state);
  const hwDue = state.homework.filter((h) => h.status === 'pending');
  const next = nextScheduled(state.schedule);
  const resume = unfinishedSession(state);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const last = done[done.length - 1];

  const now = Date.now();
  const recentTopics = useMemo(() => done.slice(-3).flatMap((s) => s.topics), [done]);
  const plan = useMemo(() => dailyPlan(dateKey(now), recentTopics), [recentTopics, now]);
  const practiceDone = completedToday(state.activityLogs, plan, now);

  return (
    <div className="screen fade-in stack" style={{ gap: 16 }}>
      <div className="spread" style={{ marginBottom: 4 }}>
        <h1 style={{ fontSize: 26, lineHeight: 1.2 }}>{greet},<br />{name}</h1>
        <div className="row" style={{ gap: 8 }}>
          {streak > 0 && (
            <div className="chip on" style={{ gap: 5 }}>
              <Icon name="flame" size={14} /> {streak}
            </div>
          )}
          <button className="icon-btn" onClick={onSettings} aria-label="Settings">
            <Icon name="gear" />
          </button>
        </div>
      </div>

      {resume && (
        <button className="card-hero spread" style={{ textAlign: 'left' }} onClick={onTalk}>
          <div className="row" style={{ gap: 14 }}>
            <img src={portrait} alt="" style={{ width: 56, height: 56, borderRadius: 999, objectFit: 'cover' }} />
            <div>
              <div className="t-title">Resume your session</div>
              <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>
                You left mid-conversation — Dr. Elena kept her notes.
              </div>
            </div>
          </div>
          <Icon name="chevR" size={18} />
        </button>
      )}

      <button className={resume ? 'card spread' : 'card-hero spread'} style={{ textAlign: 'left' }} onClick={resume ? onNew : onTalk}>
        <div className="row" style={{ gap: 14 }}>
          <img src={portrait} alt="" style={{ width: 56, height: 56, borderRadius: 999, objectFit: 'cover' }} />
          <div>
            <div className={resume ? undefined : 't-title'} style={resume ? { fontWeight: 600, fontSize: 15.5 } : undefined}>{resume ? 'Start fresh with Dr. Elena' : 'Talk to Dr. Elena'}</div>
            <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>
              {next
                ? `Next session ${next.toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}`
                : done.length ? 'She remembers where you left off' : 'Your first session awaits'}
            </div>
          </div>
        </div>
        <div className="tab-talk-btn" style={{ width: 40, height: 40, marginTop: 0, boxShadow: 'none' }}>
          <Icon name="mic" size={19} />
        </div>
      </button>

      <button className="card spread" style={{ textAlign: 'left', padding: 16 }} onClick={onPractice}>
        <div className="row" style={{ gap: 14 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: practiceDone === plan.length ? 'var(--good-soft)' : 'var(--accent-soft)',
            color: practiceDone === plan.length ? 'var(--good)' : 'var(--accent)',
            fontWeight: 600, fontSize: 13.5,
          }}>
            {practiceDone}/{plan.length}
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              {practiceDone === plan.length ? 'Practice complete' : "Today's practice"}
            </div>
            <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>
              {practiceDone === plan.length ? 'All three done today.' : 'Three small exercises, a few minutes each.'}
            </div>
          </div>
        </div>
        <Icon name="chevR" size={18} />
      </button>

      {hwDue.length > 0 && (
        <div className="stack" style={{ gap: 10 }}>
          <button className="spread" style={{ textAlign: 'left' }} onClick={onOpenHomework}>
            <span className="label">Between sessions</span>
            <span style={{ color: 'var(--text-3)', fontSize: 11.5 }}>See all ›</span>
          </button>
          {hwDue.map((h) => (
            <div key={h.id} className="card row" style={{ gap: 14, padding: 15 }}>
              <button
                className="task-check"
                aria-label="Mark done"
                onClick={() => { setHomeworkStatus(h.id, 'done'); void syncNotifications(); }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>{h.title}</div>
                <div style={{ color: 'var(--text-2)', fontSize: 13, marginTop: 3, lineHeight: 1.5 }}>{h.detail}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {last?.nextFocus && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="label">Next time, we pick up</div>
          <div className="card" style={{ color: 'var(--text-2)', fontSize: 14, lineHeight: 1.55 }}>{last.nextFocus}</div>
        </div>
      )}

      {last && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="label">Last session</div>
          <button className="card stack" style={{ gap: 8, textAlign: 'left' }} onClick={() => onOpenSession(last.id)}>
            <div style={{ color: 'var(--text-3)', fontSize: 12 }}>
              {new Date(last.startedAt).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
            </div>
            <div style={{ color: 'var(--text-2)', fontSize: 14, lineHeight: 1.55 }}>{last.summary}</div>
            {last.topics.length > 0 && (
              <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                {last.topics.map((t) => <span key={t} className="chip" style={{ fontSize: 11.5 }}>{t}</span>)}
              </div>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
