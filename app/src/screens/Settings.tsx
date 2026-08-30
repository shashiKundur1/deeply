import { useEffect, useState } from 'react';
import { useStore, updateProfile, setPracticeReminder } from '../lib/store';
import { pushBack } from '../lib/backnav';
import { syncNotifications } from '../lib/notify';
import { VOICES, RIME_VOICES, overrideKeys, ENV, LANGUAGES } from '../lib/env';
import { GEMINI_VOICES, GeminiVoice } from '../lib/gemini-voice';
import { LIVE_VOICES, LiveVoice } from '../lib/live-voice';
import { Voice } from '../lib/voice';
import { Icon } from '../components/ui';
import { TimePicker } from '../components/TimePicker';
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
  const [voiceTest, setVoiceTest] = useState<string | null>(null);

  const testVoice = async () => {
    setVoiceTest('Testing…');
    if (profile.voiceProvider === 'cartesia') { setVoiceTest('Switch to another engine to test here.'); return; }
    if (profile.voiceProvider === 'live') {
      const lv = new LiveVoice({ apiKey: ENV.GEMINI_API_KEY, speaker: profile.voiceId });
      lv.setSystemPrompt('You are Dr. Elena. Say one short warm greeting, nothing else.');
      const problem = await lv.selfTest();
      setVoiceTest(problem ?? 'Connected.');
      if (!problem) { await lv.ask('Say hello to me in one short sentence.').catch(() => {}); }
      setTimeout(() => lv.destroy(), 12000);
      return;
    }
    const v = profile.voiceProvider === 'gemini'
      ? new GeminiVoice({ apiKey: ENV.GEMINI_API_KEY, speaker: profile.voiceId })
      : new Voice({ apiKey: ENV.RIME_API_KEY, speaker: profile.voiceId, lang: profile.lang });
    const problem = await v.selfTest();
    if (problem) { setVoiceTest(`Not working: ${problem}`); return; }
    try {
      await v.beginUtterance();
      await v.say('This is how I will sound in our sessions.', true);
      await v.waitUntilDone();
      setVoiceTest('Working. You should have heard me just now.');
    } catch (e) {
      setVoiceTest(`Reached the service but could not play: ${(e as Error).message}`);
    } finally {
      v.destroy();
    }
  };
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
        <div className="label">Language</div>
        <div className="row" style={{ gap: 8 }} role="radiogroup" aria-label="Language">
          {(Object.entries(LANGUAGES) as [keyof typeof LANGUAGES, typeof LANGUAGES.en][]).map(([code, cfg]) => (
            <button
              key={code}
              className={`chip${profile.lang === code ? ' on' : ''}`}
              style={{ flex: 1, justifyContent: 'center', minHeight: 48, flexDirection: 'column', gap: 2, padding: '8px 6px' }}
              role="radio"
              aria-checked={profile.lang === code}
              onClick={() => updateProfile(
                profile.voiceProvider === 'gemini' || profile.voiceProvider === 'live'
                  ? { lang: code }
                  : { lang: code, voiceId: cfg.voices[0].id, voiceProvider: 'rime' },
              )}
            >
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>{cfg.label}</span>
              <span style={{ fontSize: 11, opacity: 0.75 }}>{cfg.native}</span>
            </button>
          ))}
        </div>
        <div style={{ color: 'var(--text-3)', fontSize: 12, lineHeight: 1.5 }}>
          Hinglish mixes Hindi and English the way people actually speak, rather than translating everything.
        </div>
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <div className="label">Voice engine</div>
        <div className="row" style={{ gap: 8 }} role="radiogroup" aria-label="Voice engine">
          {([['live', 'Gemini Live'], ['rime', 'Rime'], ['gemini', 'Gemini'], ['cartesia', 'Cartesia']] as const).map(([id, label]) => (
            <button
              key={id}
              className={`chip${profile.voiceProvider === id ? ' on' : ''}`}
              style={{ flex: 1, justifyContent: 'center', minHeight: 44 }}
              role="radio"
              aria-checked={profile.voiceProvider === id}
              onClick={() => updateProfile({
                voiceProvider: id,
                voiceId: id === 'rime' ? RIME_VOICES[0].id
                  : id === 'gemini' ? GEMINI_VOICES[0].id
                  : id === 'live' ? LIVE_VOICES[0].id : VOICES[0].id,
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
          {(profile.voiceProvider === 'cartesia' ? VOICES
            : profile.voiceProvider === 'gemini' ? GEMINI_VOICES
            : profile.voiceProvider === 'live' ? LIVE_VOICES
            : (LANGUAGES[profile.lang] ?? LANGUAGES.en).voices).map((v) => (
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

      <div className="card stack" style={{ gap: 10 }}>
        <button className="btn btn-ghost" onClick={testVoice}>Test the voice</button>
        {voiceTest && (
          <div style={{
            fontSize: 13, lineHeight: 1.5,
            color: voiceTest.startsWith('Working') ? 'var(--good)' : voiceTest === 'Testing…' ? 'var(--text-2)' : 'var(--danger)',
          }}>
            {voiceTest}
          </div>
        )}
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
          <div style={{ fontWeight: 600, fontSize: 14.5 }}>Show the transcript</div>
          <div style={{ color: 'var(--text-3)', fontSize: 12.5, marginTop: 2 }}>Off by default, so a session is talking, not reading</div>
        </div>
        <Toggle
          label="Show the transcript while talking"
          on={profile.showTranscript}
          onFlip={() => updateProfile({ showTranscript: !profile.showTranscript })}
        />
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
          <TimePicker
            hour={reminder.hour}
            minute={reminder.minute}
            onChange={(hour, minute) => { setPracticeReminder({ hour, minute }); void syncNotifications(); }}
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
