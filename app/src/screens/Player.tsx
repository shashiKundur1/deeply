import { useEffect, useRef, useState } from 'react';
import type { ActivityDef } from '../lib/activities';
import { playSound } from '../lib/sound';
import { pushBack } from '../lib/backnav';
import { Icon } from '../components/ui';

/* ================= Activity player ================= */

export function ActivityPlayer({ activity, onDone, onClose }: {
  activity: ActivityDef;
  onDone: (id: string, note?: string) => void;
  onClose: () => void;
}) {
  useEffect(() => pushBack(onClose), [onClose]);
  return (
    <div className="talk fade-in" style={{ zIndex: 70 }}>
      <div className="talk-head">
        <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        <div className="talk-head-name">
          <div className="t1">{activity.title}</div>
          <div className="t2">{activity.minutes} min</div>
        </div>
        <span />
      </div>
      {activity.kind === 'timed' && <TimedPlayer activity={activity} onDone={onDone} />}
      {activity.kind === 'steps' && <StepsPlayer activity={activity} onDone={onDone} />}
      {activity.kind === 'journal' && <JournalPlayer activity={activity} onDone={onDone} />}
    </div>
  );
}

function TimedPlayer({ activity, onDone }: { activity: ActivityDef; onDone: (id: string) => void }) {
  const phases = activity.phases ?? [['Be here', 60]];
  const total = activity.minutes * 60;
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  const phaseRef = useRef(0);

  const cycleLen = phases.reduce((a, [, s]) => a + s, 0);
  const inCycle = elapsed % cycleLen;
  let acc = 0;
  let phaseIdx = 0;
  for (let i = 0; i < phases.length; i++) {
    acc += phases[i][1];
    if (inCycle < acc) { phaseIdx = i; break; }
  }

  useEffect(() => {
    if (phaseIdx !== phaseRef.current) {
      phaseRef.current = phaseIdx;
      playSound('breathCue', 0.25);
    }
  }, [phaseIdx]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  const finished = elapsed >= total;
  const remaining = Math.max(0, total - elapsed);
  const label = phases[phaseIdx][0];
  const isBreathing = activity.id === 'breathing';

  return (
    <div className="center" style={{ flex: 1, justifyContent: 'center', gap: 28, padding: 24, paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <div
        className={isBreathing ? `breath-orb phase-${phaseIdx}` : 'breath-orb steady'}
        style={{ '--phase-secs': `${phases[phaseIdx][1]}s` } as React.CSSProperties}
      />
      <div className="center" style={{ gap: 6 }}>
        <div style={{
          fontFamily: 'var(--font-display)',
          fontSize: (finished ? 'Well done' : label).length > 26 ? 16.5 : 22,
          lineHeight: 1.5, maxWidth: 320, textAlign: 'center',
        }}>{finished ? 'Well done' : label}</div>
        <div style={{ color: 'var(--text-3)', fontSize: 13 }}>
          {finished ? 'Take one more easy breath.' : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} left`}
        </div>
      </div>
      <div className="row" style={{ gap: 12, width: '100%', maxWidth: 320 }}>
        {!finished && (
          <button className="btn btn-ghost" onClick={() => setRunning((r) => !r)}>
            {running ? 'Pause' : 'Resume'}
          </button>
        )}
        <button className={`btn ${finished ? 'btn-primary' : 'btn-quiet'}`} onClick={() => onDone(activity.id)}>
          {finished ? 'Complete' : 'Finish early'}
        </button>
      </div>
    </div>
  );
}

function StepsPlayer({ activity, onDone }: { activity: ActivityDef; onDone: (id: string) => void }) {
  const steps = activity.steps ?? [];
  const [i, setI] = useState(0);
  const last = i >= steps.length - 1;
  return (
    <div className="center" style={{ flex: 1, justifyContent: 'center', gap: 26, padding: 24, paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <div className="row" style={{ gap: 6 }}>
        {steps.map((_, k) => (
          <span key={k} style={{
            width: k === i ? 20 : 7, height: 7, borderRadius: 4,
            background: k <= i ? 'var(--accent)' : 'var(--bg-high)',
            transition: 'all 0.25s ease',
          }} />
        ))}
      </div>
      <div className="card center" style={{ padding: 28, maxWidth: 340, minHeight: 140, justifyContent: 'center' }}>
        <div style={{ fontSize: 16.5, lineHeight: 1.65, fontFamily: 'var(--font-display)' }}>{steps[i]}</div>
      </div>
      <div style={{ width: '100%', maxWidth: 320 }}>
        <button
          className="btn btn-primary"
          onClick={() => (last ? onDone(activity.id) : setI((x) => x + 1))}
        >
          {last ? 'Complete' : 'Next'}
        </button>
      </div>
    </div>
  );
}

function JournalPlayer({ activity, onDone }: { activity: ActivityDef; onDone: (id: string, note?: string) => void }) {
  const prompts = activity.prompts ?? [];
  const [answers, setAnswers] = useState<string[]>(prompts.map(() => ''));
  const [i, setI] = useState(0);
  const last = i >= prompts.length - 1;
  const canNext = answers[i].trim().length > 0;
  return (
    <div className="stack" style={{ flex: 1, justifyContent: 'center', gap: 20, padding: 24, paddingBottom: 'calc(var(--sab) + 24px)', maxWidth: 380, margin: '0 auto', width: '100%' }}>
      <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
        {prompts.map((_, k) => (
          <span key={k} style={{
            width: k === i ? 20 : 7, height: 7, borderRadius: 4,
            background: k <= i ? 'var(--accent)' : 'var(--bg-high)',
            transition: 'all 0.25s ease',
          }} />
        ))}
      </div>
      <div style={{ fontSize: 16.5, lineHeight: 1.6, fontFamily: 'var(--font-display)', textAlign: 'center' }}>
        {prompts[i]}
      </div>
      <textarea
        className="field"
        rows={4}
        style={{ resize: 'none', lineHeight: 1.55 }}
        value={answers[i]}
        autoFocus
        onChange={(e) => setAnswers((a) => a.map((x, k) => (k === i ? e.target.value : x)))}
      />
      <button
        className="btn btn-primary"
        disabled={!canNext}
        onClick={() => {
          if (last) {
            const note = prompts.map((p, k) => `${p}\n${answers[k].trim()}`).join('\n\n');
            onDone(activity.id, note);
          } else setI((x) => x + 1);
        }}
      >
        {last ? 'Save & complete' : 'Next'}
      </button>
    </div>
  );
}
