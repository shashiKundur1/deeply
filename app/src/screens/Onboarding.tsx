import { useState } from 'react';
import { updateProfile } from '../lib/store';
import { Icon } from '../components/ui';
import portrait from '../assets/elena.jpg';

const GOAL_OPTIONS = [
  'Feel more confident during sex',
  'Work through performance anxiety',
  'Understand my desire better',
  'Rebuild intimacy with my partner',
  'A healthier relationship with porn',
  'Less shame, more ease',
  'Just have someone to talk to',
];

const HOW = [
  { icon: 'mic', title: 'Real sessions', body: 'Talk or type, any time, for as long as you need. She listens first.' },
  { icon: 'leaf', title: 'Daily practice', body: 'Three small guided exercises a day, chosen around what you two work on.' },
  { icon: 'calendar', title: 'She remembers', body: 'Every session builds on the last — goals, homework, and the small wins.' },
] as const;

export default function Onboarding() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [goals, setGoals] = useState<string[]>([]);

  return (
    <div className="screen fade-in" style={{ display: 'flex', flexDirection: 'column', paddingBottom: 32 }}>
      {step === 0 && (
        <div className="center" style={{ flex: 1, justifyContent: 'center', gap: 18 }}>
          <div className="portrait-ring listening" style={{ width: 156, height: 156 }}>
            <img src={portrait} alt="Dr. Elena" style={{ width: 148, height: 148, borderRadius: 999, objectFit: 'cover', position: 'relative', zIndex: 1, border: '2px solid rgba(244,239,234,0.14)' }} />
          </div>
          <div className="center" style={{ gap: 8 }}>
            <h1 style={{ fontSize: 30 }}>Meet Dr. Elena</h1>
            <p style={{ color: 'var(--text-2)', maxWidth: 300, fontSize: 15, lineHeight: 1.6 }}>
              A counselor for the things you never say out loud — intimacy, confidence, desire, shame.
              Nothing surprises her, and nothing leaves this space.
            </p>
          </div>
          <button className="btn btn-primary" style={{ maxWidth: 320, marginTop: 8 }} onClick={() => setStep(1)}>
            Get started
          </button>
          <p style={{ color: 'var(--text-3)', fontSize: 11.5, maxWidth: 320, lineHeight: 1.5 }}>
            Deeply is a wellness companion, not a licensed therapist or medical provider.
            In a crisis, contact iCall 9152987821 or AASRA 9820466726.
          </p>
        </div>
      )}

      {step === 1 && (
        <div className="stack" style={{ flex: 1, justifyContent: 'center', gap: 14, maxWidth: 360, margin: '0 auto', width: '100%' }}>
          <h2 style={{ fontSize: 24, textAlign: 'center', marginBottom: 8 }}>How this works</h2>
          {HOW.map((h) => (
            <div key={h.title} className="card row" style={{ gap: 14, padding: 16 }}>
              <div style={{
                width: 42, height: 42, minWidth: 42, borderRadius: 12, display: 'flex', alignItems: 'center',
                justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--accent)',
              }}>
                <Icon name={h.icon} size={20} />
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>{h.title}</div>
                <div style={{ color: 'var(--text-2)', fontSize: 13, marginTop: 2, lineHeight: 1.5 }}>{h.body}</div>
              </div>
            </div>
          ))}
          <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => setStep(2)}>
            Continue
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="stack" style={{ flex: 1, justifyContent: 'center', gap: 20, maxWidth: 340, margin: '0 auto', width: '100%' }}>
          <h2 style={{ fontSize: 24, textAlign: 'center' }}>What should she call you?</h2>
          <input
            className="field"
            placeholder="Your name"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            style={{ textAlign: 'center', fontSize: 17 }}
          />
          <button className="btn btn-primary" disabled={!name.trim()} onClick={() => setStep(3)}>
            Continue
          </button>
        </div>
      )}

      {step === 3 && (
        <div className="stack" style={{ flex: 1, justifyContent: 'center', gap: 20, maxWidth: 360, margin: '0 auto', width: '100%' }}>
          <div className="center" style={{ gap: 6 }}>
            <h2 style={{ fontSize: 24 }}>What brings you here?</h2>
            <div style={{ color: 'var(--text-2)', fontSize: 13.5 }}>Pick anything that fits — you can change this later.</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {GOAL_OPTIONS.map((g) => (
              <button
                key={g}
                className={`chip${goals.includes(g) ? ' on' : ''}`}
                onClick={() => setGoals((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]))}
              >
                {g}
              </button>
            ))}
          </div>
          <button
            className="btn btn-primary"
            onClick={() => updateProfile({ name: name.trim(), goals, onboarded: true })}
          >
            {goals.length ? 'Begin' : 'Skip for now'}
          </button>
        </div>
      )}
    </div>
  );
}
