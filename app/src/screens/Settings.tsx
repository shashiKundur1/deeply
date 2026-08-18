import { useEffect, useState } from 'react';
import { useStore, updateProfile, setPracticeReminder } from '../lib/store';
import { pushBack } from '../lib/backnav';
import { syncNotifications } from '../lib/notify';
import { VOICES, RIME_VOICES, overrideKeys } from '../lib/env';
import { Icon } from '../components/ui';
import portrait from '../assets/elena.jpg';

function Toggle({ on, onFlip, label }: { on: boolean; onFlip: () => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onFlip}
      style={{
        width: 46, height: 44, minWidth: 46, position: 'relative', background: 'none', border: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <span style={{
        width: 46, height: 27, borderRadius: 'var(--r-full)', position: 'relative', display: 'block',
        background: on ? 'var(--accent)' : 'var(--bg-high)',
        border: '1px solid var(--line)', transition: 'background 0.2s ease',
      }}>
        <span style={{
          position: 'absolute', top: 2.5, left: on ? 21 : 3,
          width: 20, height: 20, borderRadius: 'var(--r-full)', background: '#fff', transition: 'left 0.2s ease',
        }} />
      </span>
    </button>
  );
}

const KEY_FIELDS = [
  ['RIME_API_KEY', 'Rime (voice)'],
  ['CARTESIA_API_KEY', 'Cartesia (voice)'],
  ['GEMINI_API_KEY', 'Gemini (conversation)'],
  ['DEEPGRAM_API_KEY', 'Deepgram (listening)'],
  ['MEM0_API_KEY', 'mem0 (memory)'],
] as const;

export default function Settings({ onBack }: { onBack: () => void }) {
  const profile = useStore((s) => s.profile);
  const reminder = useStore((s) => s.practiceReminder);
  const [showKeys, setShowKeys] = useState(false);
  useEffect(() => pushBack(onBack), [onBack]);

  return (
    <div className="screen fade-in stack" style={{ gap: 18 }}>
      <div className="row" style={{ gap: 4 }}>
        <button className="icon-btn" onClick={onBack} aria-label="Back" style={{ marginLeft: -12 }}>
          <Icon name="chevL" />
        </button>
        <h1 style={{ fontSize: 24 }}>Settings</h1>
      </div>

      <div className="card row" style={{ gap: 14 }}>
        <img src={portrait} alt="" style={{ width: 46, height: 46, borderRadius: 999, objectFit: 'cover' }} />
        <div>
          <div style={{ fontWeight: 600 }}>Dr. Elena</div>
          <div style={{ color: 'var(--text-3)', fontSize: 12.5 }}>Your counselor · always private</div>
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Your name</div>
        <input
          className="field"
          value={profile.name}
          onChange={(e) => updateProfile({ name: e.target.value })}
        />
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Theme</div>
        <div className="row" style={{ gap: 8 }} role="radiogroup" aria-label="Theme">
          {([
            ['dawn', '#faf6f0', '#d4704b'],
            ['sage', '#f2f5f0', '#497a5e'],
            ['dusk', '#211c18', '#e08b5d'],
            ['midnight', '#131417', '#7f9bd1'],
          ] as const).map(([id, bg, dot]) => (
            <button
              key={id}
              onClick={() => updateProfile({ theme: id })}
              role="radio"
              aria-checked={profile.theme === id}
              aria-label={`${id} theme`}
              style={{
                flex: 1, height: 58, borderRadius: 14, background: bg,
                border: profile.theme === id ? `2px solid ${dot}` : '1px solid var(--line-strong)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5,
              }}
            >
              <span style={{ width: 16, height: 16, borderRadius: 8, background: dot }} />
              <span style={{ fontSize: 10.5, fontWeight: 600, color: bg === '#211c18' || bg === '#131417' ? '#eee' : '#444', textTransform: 'capitalize' }}>{id}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Voice engine</div>
        <div className="row" style={{ gap: 8 }} role="radiogroup" aria-label="Voice engine">
          {([['rime', 'Rime'], ['cartesia', 'Cartesia']] as const).map(([id, label]) => (
            <button
              key={id}
              className={`chip${profile.voiceProvider === id ? ' on' : ''}`}
              style={{ flex: 1, justifyContent: 'center', minHeight: 44 }}
              role="radio"
              aria-checked={profile.voiceProvider === id}
              onClick={() => updateProfile({
                voiceProvider: id,
                voiceId: id === 'rime' ? RIME_VOICES[0].id : VOICES[0].id,
              })}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ color: 'var(--text-3)', fontSize: 12, lineHeight: 1.5 }}>
          If one runs out of credits, switch here and Deeply keeps talking.
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Her voice</div>
        <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label="Counselor voice">
          {(profile.voiceProvider === 'cartesia' ? VOICES : RIME_VOICES).map((v) => (
            <button
              key={v.id}
              className="card spread"
              style={{ padding: 14, borderColor: profile.voiceId === v.id ? 'var(--accent)' : undefined, textAlign: 'left' }}
              role="radio"
              aria-checked={profile.voiceId === v.id}
              onClick={() => updateProfile({ voiceId: v.id })}
            >
              <span style={{ fontSize: 14.5, fontWeight: profile.voiceId === v.id ? 600 : 400 }}>{v.name}</span>
              {profile.voiceId === v.id && <span style={{ color: 'var(--accent)', fontSize: 13 }}>✓</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="card spread">
        <div>
          <div style={{ fontWeight: 600, fontSize: 14.5 }}>Speak replies aloud</div>
          <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>Turn off for silent, text-only sessions</div>
        </div>
        <Toggle label="Speak replies aloud" on={profile.speakReplies} onFlip={() => updateProfile({ speakReplies: !profile.speakReplies })} />
      </div>

      <div className="card spread">
        <div>
          <div style={{ fontWeight: 600, fontSize: 14.5 }}>Gentle sounds</div>
          <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>Soft chimes for sessions and practice</div>
        </div>
        <Toggle label="Gentle sounds" on={profile.sounds} onFlip={() => updateProfile({ sounds: !profile.sounds })} />
      </div>

      <div className="card stack" style={{ gap: 12 }}>
        <div className="spread">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14.5 }}>Daily practice reminder</div>
            <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>A gentle nudge for your three exercises</div>
          </div>
          <Toggle
            label="Daily practice reminder"
            on={reminder.enabled}
            onFlip={() => { setPracticeReminder({ enabled: !reminder.enabled }); void syncNotifications(); }}
          />
        </div>
        {reminder.enabled && (
          <input
            type="time"
            className="field"
            style={{ maxWidth: 140, textAlign: 'center' }}
            value={`${String(reminder.hour).padStart(2, '0')}:${String(reminder.minute).padStart(2, '0')}`}
            onChange={(e) => {
              const [h, m] = e.target.value.split(':').map(Number);
              if (!Number.isNaN(h)) { setPracticeReminder({ hour: h, minute: m }); void syncNotifications(); }
            }}
          />
        )}
      </div>

      <div className="card stack" style={{ gap: 12 }}>
        <button className="spread" style={{ textAlign: 'left', width: '100%' }} onClick={() => setShowKeys((v) => !v)}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14.5 }}>Your API keys</div>
            <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>
              Add your own key to replace the built-in one
            </div>
          </div>
          <Icon name={showKeys ? 'chevL' : 'chevR'} size={18} />
        </button>
        {showKeys && (
          <div className="stack" style={{ gap: 10 }}>
            {KEY_FIELDS.map(([field, label]) => (
              <div key={field} className="stack" style={{ gap: 5 }}>
                <div className="label" style={{ fontSize: 10.5 }}>{label}</div>
                <input
                  className="field"
                  style={{ fontSize: 13, fontFamily: 'monospace' }}
                  type="password"
                  placeholder={profile.apiKeys?.[field] ? 'saved' : 'using built-in key'}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    updateProfile({ apiKeys: { ...profile.apiKeys, [field]: v || undefined } });
                    if (v) overrideKeys({ [field]: v });
                  }}
                />
              </div>
            ))}
            <div style={{ color: 'var(--text-3)', fontSize: 11.5, lineHeight: 1.5 }}>
              Keys stay on this device. Leave a field empty to keep using the built-in key.
            </div>
          </div>
        )}
      </div>

      <div className="card stack" style={{ gap: 6 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>About Deeply</div>
        <p style={{ color: 'var(--text-3)', fontSize: 12.5, lineHeight: 1.6 }}>
          Deeply is a private wellness companion, not a licensed therapist or medical provider, and not a substitute
          for professional care. Everything you share stays on this device and in your private memory store.
          If you're in crisis: iCall 9152987821 · AASRA 9820466726 · emergency services.
        </p>
      </div>
    </div>
  );
}
