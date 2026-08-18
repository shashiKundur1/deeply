/**
 * Dedicated detail screens: per-activity, per-session, homework, wins.
 */
import { useEffect, useMemo } from 'react';
import { useStore, setHomeworkStatus, completedSessions } from '../lib/store';
import { byId, doneToday } from '../lib/activities';
import type { ActivityDef } from '../lib/types-details';
import { pushBack } from '../lib/backnav';
import { syncNotifications } from '../lib/notify';
import { Icon } from '../components/ui';

const iconImages = import.meta.glob('../assets/icons/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const iconFor = (id: string): string | undefined => iconImages[`../assets/icons/${id}.jpg`];

function DetailShell({ title, sub, onBack, children }: {
  title: string; sub?: string; onBack: () => void; children: React.ReactNode;
}) {
  useEffect(() => pushBack(onBack), [onBack]);
  return (
    <div className="screen fade-in stack" style={{ gap: 16 }}>
      <div className="row" style={{ gap: 4, marginLeft: -12 }}>
        <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="chevL" /></button>
        <div>
          <h1 style={{ fontSize: 22, lineHeight: 1.2 }}>{title}</h1>
          {sub && <div style={{ color: 'var(--text-3)', fontSize: 12.5 }}>{sub}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}

/* ---------------- Activity detail ---------------- */

export function ActivityDetail({ id, onBack, onStart }: {
  id: string; onBack: () => void; onStart: (a: ActivityDef) => void;
}) {
  const logs = useStore((s) => s.activityLogs);
  const a = byId(id);
  if (!a) return null;
  const img = iconFor(a.id);
  const timesDone = logs.filter((l) => l.activityId === a.id).length;
  const today = doneToday(logs, a.id, Date.now());

  return (
    <DetailShell title={a.title} sub={`${a.minutes} min · ${a.kind === 'timed' ? 'guided timer' : a.kind === 'steps' ? 'step by step' : 'journal'}`} onBack={onBack}>
      <div className="center" style={{ padding: '8px 0' }}>
        {img && <img src={img} alt="" style={{ width: 132, height: 132, borderRadius: 32, objectFit: 'cover', boxShadow: 'var(--shadow-card)' }} />}
      </div>

      <div className="card stack" style={{ gap: 6 }}>
        <div className="label">What it is</div>
        <div style={{ fontSize: 14.5, lineHeight: 1.6, color: 'var(--text-2)' }}>{a.blurb}</div>
      </div>

      {a.whyItHelps && (
        <div className="card stack" style={{ gap: 6 }}>
          <div className="label">Why it helps</div>
          <div style={{ fontSize: 14.5, lineHeight: 1.6, color: 'var(--text-2)' }}>{a.whyItHelps}</div>
        </div>
      )}

      {a.kind === 'steps' && a.steps && (
        <div className="card stack" style={{ gap: 10 }}>
          <div className="label">The steps</div>
          {a.steps.map((st, i) => (
            <div key={i} className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
              <span style={{
                width: 22, height: 22, minWidth: 22, borderRadius: 11, background: 'var(--accent-soft)',
                color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 11.5, fontWeight: 600, marginTop: 1,
              }}>{i + 1}</span>
              <span style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-2)' }}>{st}</span>
            </div>
          ))}
        </div>
      )}

      {a.kind === 'journal' && a.prompts && (
        <div className="card stack" style={{ gap: 8 }}>
          <div className="label">You'll reflect on</div>
          {a.prompts.map((pr, i) => (
            <div key={i} style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-2)' }}>· {pr}</div>
          ))}
        </div>
      )}

      {a.kind === 'timed' && a.phases && a.phases.length > 1 && (
        <div className="card stack" style={{ gap: 8 }}>
          <div className="label">The rhythm</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {a.phases.map(([label, secs], i) => (
              <span key={i} className="chip">{label} · {secs}s</span>
            ))}
          </div>
        </div>
      )}

      <div className="spread" style={{ color: 'var(--text-3)', fontSize: 12.5, padding: '0 4px' }}>
        <span>Completed {timesDone} time{timesDone === 1 ? '' : 's'}</span>
        {today && <span style={{ color: 'var(--good)' }}>Done today ✓</span>}
      </div>

      <button className="btn btn-primary" onClick={() => onStart(a)}>
        {today ? 'Do it again' : 'Start'}
      </button>
    </DetailShell>
  );
}

/* ---------------- Session detail ---------------- */

export function SessionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const sessions = useStore((s) => s.sessions);
  const homework = useStore((s) => s.homework);
  const session = sessions.find((x) => x.id === id);
  if (!session) return null;
  const hw = homework.filter((h) => h.sessionId === id);
  const d = new Date(session.startedAt);
  const mins = session.endedAt ? Math.max(1, Math.round((session.endedAt - session.startedAt) / 60000)) : null;

  return (
    <DetailShell
      title={d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
      sub={`${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}${mins ? ` · ${mins} min` : ''}${session.kind === 'intake' ? ' · first session' : ''}`}
      onBack={onBack}
    >
      {(session.moodPre != null || session.moodPost != null) && (
        <div className="card spread">
          <span style={{ fontSize: 14, color: 'var(--text-2)' }}>Mood</span>
          <span style={{ fontWeight: 600 }}>
            {session.moodPre ?? ', '} → {session.moodPost ?? ', '}
            {session.moodPre != null && session.moodPost != null && session.moodPost > session.moodPre && (
              <span style={{ color: 'var(--good)' }}> ↑</span>
            )}
          </span>
        </div>
      )}

      {session.summary && (
        <div className="card stack" style={{ gap: 6 }}>
          <div className="label">Summary</div>
          <div style={{ fontSize: 14.5, lineHeight: 1.6, color: 'var(--text-2)' }}>{session.summary}</div>
          {session.topics.length > 0 && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {session.topics.map((t) => <span key={t} className="chip" style={{ fontSize: 11.5 }}>{t}</span>)}
            </div>
          )}
        </div>
      )}

      {session.wins.length > 0 && (
        <div className="card stack" style={{ gap: 8 }}>
          <div className="label">Wins</div>
          {session.wins.map((w, i) => (
            <div key={i} style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>✦ {w}</div>
          ))}
        </div>
      )}

      {hw.length > 0 && (
        <div className="card stack" style={{ gap: 8 }}>
          <div className="label">Homework from this session</div>
          {hw.map((h) => (
            <div key={h.id} className="spread">
              <span style={{ fontSize: 13.5, color: 'var(--text-2)' }}>{h.title}</span>
              <span className="chip" style={{ fontSize: 11 }}>{h.status}</span>
            </div>
          ))}
        </div>
      )}

      {session.nextFocus && (
        <div className="card stack" style={{ gap: 6 }}>
          <div className="label">Next focus</div>
          <div style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--text-2)' }}>{session.nextFocus}</div>
        </div>
      )}

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Transcript · {session.messages.length} messages</div>
        <div className="stack" style={{ gap: 8 }}>
          {session.messages.map((m, i) => (
            <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'elena'}`} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
              {m.text}
            </div>
          ))}
        </div>
      </div>
    </DetailShell>
  );
}

/* ---------------- Homework screen ---------------- */

export function HomeworkScreen({ onBack }: { onBack: () => void }) {
  const homework = useStore((s) => s.homework);
  const pending = homework.filter((h) => h.status === 'pending');
  const done = homework.filter((h) => h.status !== 'pending').sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));

  return (
    <DetailShell title="Between sessions" sub={`${pending.length} open · ${done.length} completed`} onBack={onBack}>
      {pending.length === 0 && done.length === 0 && (
        <div className="card center" style={{ padding: 32, color: 'var(--text-3)', fontSize: 13.5 }}>
          Homework you agree on with Dr. Elena will show up here.
        </div>
      )}
      {pending.map((h) => (
        <div key={h.id} className="card row" style={{ gap: 14, padding: 15 }}>
          <button className="task-check" aria-label="Mark done" onClick={() => { setHomeworkStatus(h.id, 'done'); void syncNotifications(); }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 14.5 }}>{h.title}</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13, marginTop: 3, lineHeight: 1.5 }}>{h.detail}</div>
            <div style={{ color: 'var(--text-3)', fontSize: 11.5, marginTop: 6 }}>
              given {new Date(h.assignedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </div>
          </div>
        </div>
      ))}
      {done.length > 0 && <div className="label" style={{ marginTop: 6 }}>Completed</div>}
      {done.map((h) => (
        <div key={h.id} className="card row" style={{ gap: 14, padding: 15, opacity: 0.7 }}>
          <div className={`task-check${h.status === 'done' ? ' done' : ''}`}>{h.status === 'done' && <Icon name="check" size={14} />}</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{h.title}</div>
            <div style={{ color: 'var(--text-3)', fontSize: 11.5, marginTop: 3 }}>
              {h.status} {h.resolvedAt ? new Date(h.resolvedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}
            </div>
          </div>
        </div>
      ))}
    </DetailShell>
  );
}

/* ---------------- Wins screen ---------------- */

export function WinsScreen({ onBack }: { onBack: () => void }) {
  const state = useStore((s) => s);
  const wins = useMemo(() => {
    const fromSessions = completedSessions(state).flatMap((s) =>
      s.wins.map((w) => ({ text: w, ts: s.startedAt, src: 'session' as const })),
    );
    const fromJournal = state.activityLogs
      .filter((l) => l.activityId === 'win-log' && l.note)
      .map((l) => ({ text: (l.note ?? '').split('\n').slice(1).join(' ').trim(), ts: l.ts, src: 'practice' as const }))
      .filter((w) => w.text);
    return [...fromSessions, ...fromJournal].sort((a, b) => b.ts - a.ts);
  }, [state]);

  return (
    <DetailShell title="Wins worth keeping" sub={`${wins.length} collected`} onBack={onBack}>
      {wins.length === 0 && (
        <div className="card center" style={{ padding: 32, color: 'var(--text-3)', fontSize: 13.5 }}>
          Small wins from sessions and daily practice collect here.
        </div>
      )}
      {wins.map((w, i) => (
        <div key={i} className="card row" style={{ gap: 12, alignItems: 'flex-start', padding: 15 }}>
          <span style={{ color: 'var(--good)', marginTop: 1 }}>✦</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--text-2)' }}>{w.text}</div>
            <div style={{ color: 'var(--text-3)', fontSize: 11.5, marginTop: 5 }}>
              {new Date(w.ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {w.src}
            </div>
          </div>
        </div>
      ))}
    </DetailShell>
  );
}
