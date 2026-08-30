import { useEffect, useRef, useState } from 'react';
import type { ActivityDef } from '../lib/activities';
import { playSound } from '../lib/sound';
import { startAmbience, type Ambience } from '../lib/ambience';
import { getState } from '../lib/store';
import { pushBack } from '../lib/backnav';
import { Icon } from '../components/ui';

/**
 * The guided exercise player. Each activity kind gets its own screen: a breathing
 * orb that actually paces you, a stepper that shows where you are, and a journal
 * that keeps what you write.
 */
export function ActivityPlayer({ activity, onDone, onClose }: {
  activity: ActivityDef;
  onDone: (id: string, note?: string) => void;
  onClose: () => void;
}) {
  useEffect(() => pushBack(onClose), [onClose]);
  return (
    <div className="player fade-in">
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

/* ───────────────── timed: breathing and body scan ───────────────── */

const PHASE_CLASS = (label: string): string => {
  const l = label.toLowerCase();
  if (/breathe in|inhale|tense|squeeze|clench|make tight/.test(l)) return 'inhale';
  if (/hold/.test(l)) return 'hold';
  if (/breathe out|exhale|release|drop|soften|let go/.test(l)) return 'exhale';
  return 'steady';
};

function TimedPlayer({ activity, onDone }: { activity: ActivityDef; onDone: (id: string) => void }) {
  const phases = activity.phases ?? [['Be here', 60]];
  const total = activity.minutes * 60;
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  const lastPhase = useRef(-1);

  const cycleLen = phases.reduce((a, [, s]) => a + s, 0);
  const inCycle = elapsed % cycleLen;
  let acc = 0;
  let phaseIdx = 0;
  for (let i = 0; i < phases.length; i++) {
    acc += phases[i][1];
    if (inCycle < acc) { phaseIdx = i; break; }
  }
  const phaseStart = acc - phases[phaseIdx][1];
  const intoPhase = inCycle - phaseStart;
  const phaseLeft = Math.max(1, phases[phaseIdx][1] - intoPhase);

  // A quiet bed under the exercise, synthesised rather than played from a file so
  // it works offline, weighs nothing, and can follow the breath. Off when he has
  // turned sounds off.
  const bed = useRef<Ambience | null>(null);
  useEffect(() => {
    if (!getState().profile.sounds) return;
    bed.current = startAmbience();
    return () => { bed.current?.stop(); bed.current = null; };
  }, []);

  useEffect(() => {
    if (phaseIdx !== lastPhase.current) {
      lastPhase.current = phaseIdx;
      playSound('breathCue', 0.22);
      bed.current?.cue(PHASE_CLASS(phases[phaseIdx][0]) as 'inhale' | 'hold' | 'exhale' | 'steady');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseIdx]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  const finished = elapsed >= total;
  const remaining = Math.max(0, total - elapsed);
  const [label] = phases[phaseIdx];
  const isBreath = phases.length > 1 && phases[phaseIdx][1] <= 12;

  // progress ring around the orb
  const R = 128, C = 2 * Math.PI * R;
  const frac = Math.min(1, elapsed / total);

  return (
    <div className="center" style={{ flex: 1, justifyContent: 'center', gap: 30, padding: 24, paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <div className="orb-stage">
        <div className="orb-ring" />
        <svg className="orb-progress" width="268" height="268" viewBox="0 0 268 268">
          <circle cx="134" cy="134" r={R} fill="none" stroke="var(--accent)" strokeOpacity="0.9"
            strokeWidth="3" strokeLinecap="round"
            strokeDasharray={`${C * frac} ${C}`} style={{ transition: 'stroke-dasharray 1s linear' }} />
        </svg>
        <div className={`orb-core ${finished ? 'steady' : PHASE_CLASS(label)}`}>
          {!finished && isBreath && <span className="count">{phaseLeft}</span>}
          {finished && <Icon name="check" size={40} />}
        </div>
      </div>

      <div style={{ maxWidth: 320 }}>
        <div className="phase-label">{finished ? 'Well done' : label}</div>
        <div className="phase-sub">
          {finished
            ? 'Take one more easy breath.'
            : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} left`}
        </div>
      </div>

      {phases.length > 1 && !finished && (
        <div className="step-dots">
          {phases.map((_, i) => <span key={i} className={`step-dot${i === phaseIdx ? ' on' : ''}`} />)}
        </div>
      )}

      <div className="stack" style={{ gap: 10, width: '100%', maxWidth: 320 }}>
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

/* ───────────────── steps ───────────────── */

function StepsPlayer({ activity, onDone }: { activity: ActivityDef; onDone: (id: string) => void }) {
  const steps = activity.steps ?? [];
  const [i, setI] = useState(0);
  const last = i >= steps.length - 1;
  return (
    <div className="center" style={{ flex: 1, justifyContent: 'center', gap: 28, padding: 24, paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <div className="step-dots">
        {steps.map((_, k) => <span key={k} className={`step-dot${k <= i ? ' on' : ''}`} />)}
      </div>
      <div style={{ color: 'var(--text-3)', fontSize: 12.5, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
        Step {i + 1} of {steps.length}
      </div>
      <div className="card center" style={{ padding: 30, maxWidth: 340, minHeight: 168, justifyContent: 'center' }}>
        <div style={{ fontSize: 17, lineHeight: 1.7, fontFamily: 'var(--font-display)' }}>{steps[i]}</div>
      </div>
      <div className="row" style={{ gap: 10, width: '100%', maxWidth: 320 }}>
        {i > 0 && (
          <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setI((x) => x - 1)}>Back</button>
        )}
        <button
          className="btn btn-primary"
          style={{ flex: 2 }}
          onClick={() => (last ? onDone(activity.id) : setI((x) => x + 1))}
        >
          {last ? 'Complete' : 'Next'}
        </button>
      </div>
    </div>
  );
}

/* ───────────────── journal ───────────────── */

function JournalPlayer({ activity, onDone }: { activity: ActivityDef; onDone: (id: string, note?: string) => void }) {
  const prompts = activity.prompts ?? [];
  const [answers, setAnswers] = useState<string[]>(prompts.map(() => ''));
  const [i, setI] = useState(0);
  const last = i >= prompts.length - 1;
  const canNext = answers[i].trim().length > 0;
  return (
    <div
      className="stack"
      style={{ flex: 1, justifyContent: 'center', gap: 20, padding: 24, paddingBottom: 'calc(var(--sab) + 24px)', maxWidth: 380, margin: '0 auto', width: '100%' }}
    >
      <div className="step-dots">
        {prompts.map((_, k) => <span key={k} className={`step-dot${k <= i ? ' on' : ''}`} />)}
      </div>
      <div style={{ fontSize: 17, lineHeight: 1.65, fontFamily: 'var(--font-display)', textAlign: 'center' }}>
        {prompts[i]}
      </div>
      <textarea
        className="field"
        rows={5}
        style={{ resize: 'none', lineHeight: 1.6 }}
        value={answers[i]}
        autoFocus
        placeholder="Whatever comes to mind."
        onChange={(e) => setAnswers((a) => a.map((x, k) => (k === i ? e.target.value : x)))}
      />
      <div className="row" style={{ gap: 10 }}>
        {i > 0 && (
          <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setI((x) => x - 1)}>Back</button>
        )}
        <button
          className="btn btn-primary"
          style={{ flex: 2 }}
          disabled={!canNext}
          onClick={() => {
            if (last) {
              const note = prompts.map((p, k) => `${p}\n${answers[k].trim()}`).join('\n\n');
              onDone(activity.id, note);
            } else setI((x) => x + 1);
          }}
        >
          {last ? 'Save and complete' : 'Next'}
        </button>
      </div>
    </div>
  );
}
