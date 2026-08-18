import { useMemo, useState } from 'react';
import { useStore, saveScheduleRule, deleteScheduleRule, uid } from '../lib/store';
import { syncNotifications } from '../lib/notify';
import { Icon, Sheet } from '../components/ui';
import type { ScheduleRule, Session } from '../lib/types';

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DOW_FULL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function fmtTime(h: number, m: number): string {
  const d = new Date();
  d.setHours(h, m);
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
}

export default function Calendar({ onSettings, onOpenSession }: { onSettings: () => void; onOpenSession: (id: string) => void }) {
  const schedule = useStore((s) => s.schedule);
  const sessions = useStore((s) => s.sessions);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [selected, setSelected] = useState<Date>(new Date());
  const [editing, setEditing] = useState<ScheduleRule | null>(null);

  const doneByDay = useMemo(() => {
    const m = new Map<string, Session[]>();
    for (const s of sessions.filter((x) => x.endedAt)) {
      const k = new Date(s.startedAt).toDateString();
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [sessions]);

  const cells = useMemo(() => {
    const first = new Date(month);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [month]);

  const planned = (d: Date) => schedule.some((r) => r.enabled && r.days.includes(d.getDay()));
  const selDone = doneByDay.get(selected.toDateString()) ?? [];
  const selRules = schedule.filter((r) => r.enabled && r.days.includes(selected.getDay()));
  const today = new Date().toDateString();

  const persist = (rule: ScheduleRule) => {
    saveScheduleRule(rule);
    setEditing(null);
    void syncNotifications();
  };
  const remove = (id: string) => {
    deleteScheduleRule(id);
    setEditing(null);
    void syncNotifications();
  };

  return (
    <div className="screen fade-in stack" style={{ gap: 18 }}>
      <div className="spread">
        <h1 style={{ fontSize: 24 }}>Sessions</h1>
        <div className="row" style={{ gap: 8 }}>
        <button
          className="chip on"
          style={{ minHeight: 44 }}
          onClick={() => setEditing({ id: uid(), hour: 21, minute: 0, days: [0, 1, 2, 3, 4, 5, 6], label: '', enabled: true })}
        >
          <Icon name="plus" size={14} /> Schedule
        </button>
        <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="gear" /></button>
        </div>
      </div>

      <div className="stack" style={{ gap: 6 }}>
        <div className="spread" style={{ padding: '0 4px' }}>
          <div className="cal-head-month">
            {month.toLocaleDateString('en-IN', { month: 'long' })}
            <span style={{ color: 'var(--text-3)', fontWeight: 500, marginLeft: 8, fontSize: 15 }}>
              {month.getFullYear()}
            </span>
          </div>
          <div className="row" style={{ gap: 0 }}>
            <button className="icon-btn" onClick={() => { setDir('back'); setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)); }} aria-label="Previous month">
              <Icon name="chevL" size={18} />
            </button>
            <button className="icon-btn" onClick={() => { setDir('fwd'); setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)); }} aria-label="Next month">
              <Icon name="chevR" size={18} />
            </button>
          </div>
        </div>
        <div key={month.getTime()} className={`cal-grid cal-swap${dir === 'back' ? ' back' : ''}`}>
          {DOW.map((d, i) => <div key={i} className="cal-dow">{d}</div>)}
          {cells.map((d, i) => {
            const inMonth = d.getMonth() === month.getMonth();
            const isToday = d.toDateString() === today;
            const isSel = d.toDateString() === selected.toDateString();
            const done = doneByDay.has(d.toDateString());
            const plan = planned(d) && d >= new Date(new Date().setHours(0, 0, 0, 0));
            return (
              <button
                key={i}
                className={`cal-day${inMonth ? '' : ' dim'}${isToday ? ' today' : ''}${isSel ? ' sel' : ''}${done ? ' has-done' : ''}`}
                onClick={() => setSelected(new Date(d))}
              >
                {d.getDate()}
                <span className={`cal-dot${done ? ' done' : plan ? ' plan' : ''}`} style={{ opacity: done || plan ? 1 : 0 }} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">
          {selected.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        {selDone.map((s) => (
          <button key={s.id} className="card stack" style={{ gap: 6, textAlign: 'left' }} onClick={() => onOpenSession(s.id)}>
            <div className="spread">
              <span style={{ fontWeight: 600, fontSize: 14 }}>
                Session · {new Date(s.startedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}
              </span>
              <span className="chip" style={{ background: 'var(--good-soft)', color: 'var(--good)', border: 'none', fontSize: 11 }}>done</span>
            </div>
            {s.summary && <div style={{ color: 'var(--text-2)', fontSize: 13.5, lineHeight: 1.55 }}>{s.summary}</div>}
          </button>
        ))}
        {selRules.map((r) => (
          <button key={r.id} className="card spread" style={{ textAlign: 'left' }} onClick={() => setEditing(r)}>
            <div className="row" style={{ gap: 12 }}>
              <Icon name="bell" size={18} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>{fmtTime(r.hour, r.minute)}</div>
                <div style={{ color: 'var(--text-3)', fontSize: 12 }}>
                  {r.days.length === 7 ? 'Every day' : r.days.map((d) => DOW_FULL[d]).join(', ')}
                </div>
              </div>
            </div>
            <Icon name="chevR" size={16} />
          </button>
        ))}
        {selDone.length === 0 && selRules.length === 0 && (
          <div className="card" style={{ color: 'var(--text-3)', fontSize: 13.5, textAlign: 'center' }}>
            Nothing here yet.
          </div>
        )}
      </div>

      {editing && (
        <RuleEditor
          rule={editing}
          onSave={persist}
          onDelete={schedule.some((r) => r.id === editing.id) ? () => remove(editing.id) : undefined}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function RuleEditor({ rule, onSave, onDelete, onClose }: {
  rule: ScheduleRule;
  onSave: (r: ScheduleRule) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [r, setR] = useState(rule);
  return (
    <Sheet onClose={onClose}>
      <div className="stack" style={{ gap: 20 }}>
        <h2 style={{ fontSize: 20, textAlign: 'center' }}>Regular session</h2>
        <div className="center">
          <input
            type="time"
            className="field"
            style={{ fontSize: 26, textAlign: 'center', maxWidth: 190, fontFamily: 'var(--font-display)' }}
            value={`${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}`}
            onChange={(e) => {
              const [h, m] = e.target.value.split(':').map(Number);
              if (!Number.isNaN(h)) setR({ ...r, hour: h, minute: m });
            }}
          />
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <div className="label" style={{ textAlign: 'center' }}>Repeats on</div>
          <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
            {DOW_FULL.map((d, i) => (
              <button
                key={d}
                className={`chip${r.days.includes(i) ? ' on' : ''}`}
                style={{ padding: '7px 0', width: 44, minHeight: 44, justifyContent: 'center' }}
                onClick={() =>
                  setR({ ...r, days: r.days.includes(i) ? r.days.filter((x) => x !== i) : [...r.days, i].sort() })
                }
              >
                {d.slice(0, 2)}
              </button>
            ))}
          </div>
        </div>
        <div className="stack" style={{ gap: 10 }}>
          <button className="btn btn-primary" disabled={r.days.length === 0} onClick={() => onSave(r)}>Save</button>
          {onDelete && (
            <button className="btn btn-quiet" style={{ color: 'var(--danger)' }} onClick={onDelete}>
              Remove schedule
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
