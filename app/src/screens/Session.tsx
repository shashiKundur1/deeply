import { useEffect, useRef, useState } from 'react';
import type { Session } from '../lib/types';
import { getState, upsertSession, addHomework, uid, useStore } from '../lib/store';
import { LiveStt } from '../lib/deepgram';
import { Speaker, sentenceChunks } from '../lib/cartesia';
import { ENV, LANGUAGES } from '../lib/env';
import { RimeVoice, stripTags } from '../emotion-engine-rime';
import {
  counselorTurn, crisisCheck, CRISIS_RESPONSE, memorizeExchange, recallFor, refreshNotes, wrapUpSession, pickTopic,
} from '../lib/counselor';
import { SessionEngine, type TalkState } from '../lib/engine';
import { remember } from '../lib/mem0';
import { syncNotifications } from '../lib/notify';
import { playSound } from '../lib/sound';
import { pushBack } from '../lib/backnav';
import { Icon, Sheet, MoodScale } from '../components/ui';
import portrait from '../assets/elena.jpg';

type Phase = 'moodPre' | 'live' | 'moodPost' | 'wrapping' | 'done';

/** Render text with 10-digit helpline numbers as tap-to-dial links. */
function withDialLinks(text: string) {
  const parts = text.split(/(\b\d{10}\b)/g);
  return parts.map((p, i) =>
    /^\d{10}$/.test(p)
      ? <a key={i} href={`tel:${p}`} style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'underline' }}>{p}</a>
      : <span key={i}>{p}</span>,
  );
}

const stateLabel: Record<TalkState, string> = {
  idle: '',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: '',
};

function newSession(): Session {
  const first = !getState().sessions.some((x) => x.endedAt);
  return {
    id: uid(), startedAt: Date.now(), topics: [], wins: [], messages: [],
    kind: first ? 'intake' : 'regular',
    topic: first ? undefined : pickTopic(),
  };
}

export default function SessionScreen({ onExit, resume }: { onExit: () => void; resume?: Session }) {
  const speakReplies = useStore((s) => s.profile.speakReplies);
  const voiceId = useStore((s) => s.profile.voiceId);

  const [phase, setPhase] = useState<Phase>(resume ? 'live' : 'moodPre');
  const [talk, setTalk] = useState<TalkState>('idle');
  const [micOn, setMicOn] = useState(false);
  const [interim, setInterim] = useState('');
  const [liveReply, setLiveReply] = useState('');
  const [draft, setDraft] = useState('');
  const [toast, setToast] = useState('');
  const [wrap, setWrap] = useState<{ summary: string; homework: { title: string; detail: string } | null } | null>(null);
  const [, bump] = useState(0);

  const engineRef = useRef<SessionEngine | null>(null);
  const speakerRef = useRef<Speaker | RimeVoice | null>(null);
  const sttRef = useRef<LiveStt | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const speakRef = useRef(speakReplies);
  useEffect(() => { speakRef.current = speakReplies; }, [speakReplies]);

  /* ---- engine + adapters, created once ---- */
  if (!engineRef.current) {
    const session = resume ?? newSession();
    const profile = getState().profile;
    const langCfg = LANGUAGES[profile.lang] ?? LANGUAGES.en;
    const speaker = profile.voiceProvider === 'cartesia'
      ? new Speaker(voiceId)
      : new RimeVoice({
          apiKey: ENV.RIME_API_KEY,
          speaker: profile.voiceId,
          model: langCfg.model,
          lang: langCfg.rimeLang,
          sampleRate: langCfg.sampleRate,
        });
    if (speaker instanceof RimeVoice) {
      speaker.setListener(profile.name);
      speaker.onQuotaError = () => setToast('Voice credits have run out. Add your own key in Settings, or switch the voice engine.');
      speaker.onError = (msg) => setToast(`Voice problem: ${msg}`);
      // fail loudly at the start rather than silently mid-session
      void speaker.selfTest().then((problem) => {
        if (problem) setToast(`Voice unavailable: ${problem}. Check Settings.`);
      });
    }
    speakerRef.current = speaker;
    engineRef.current = new SessionEngine({
      session,
      speaker,
      speakEnabled: () => speakRef.current,
      io: {
        llmStream: (s, mem, onDelta, signal) => counselorTurn(s, mem, onDelta, signal),
        recall: recallFor,
        memorize: memorizeExchange,
        refreshNotes,
        crisisCheck,
        crisisResponse: CRISIS_RESPONSE,
        sentenceChunks,
        now: Date.now,
        emit: (ev) => {
          switch (ev.type) {
            case 'state': setTalk(ev.state); break;
            case 'messages': upsertSession({ ...session }); bump((n) => n + 1); break;
            case 'liveReply': setLiveReply(ev.text); break;
            case 'interim': setInterim(ev.text); break;
            case 'toast': setToast(ev.text); break;
          }
        },
      },
    });
  }
  const engine = engineRef.current;
  const session = engine.session;

  useEffect(() => { speakerRef.current?.setVoice(voiceId); }, [voiceId]);

  useEffect(() => {
    return () => {
      engine.end();
      speakerRef.current?.destroy();
      sttRef.current?.stop();
      sttRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = logRef.current;
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.messages.length, liveReply, interim, toast]);

  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => pushBack(() => {
    if (phaseRef.current === 'live') endSessionRef.current();
    else if (phaseRef.current === 'moodPre' || phaseRef.current === 'done') onExitRef.current();
    // moodPost/wrapping: back is a no-op; finish the flow
  }), []);
  const onExitRef = useRef(onExit);
  useEffect(() => { onExitRef.current = onExit; }, [onExit]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /* ---- voice ---- */
  const startVoice = async () => {
    if (sttRef.current) return;
    const stt = new LiveStt({
      onInterim: (t) => engine.sttInterim(t),
      onFinal: (t) => engine.sttFinal(t),
      onUtteranceEnd: () => engine.sttUtteranceEnd(),
      onSpeechStart: () => {},
      onError: (e) => setToast(e),
    }, (LANGUAGES[getState().profile.lang] ?? LANGUAGES.en).deepgram);
    try {
      sttRef.current = stt;
      await stt.start();
      if (sttRef.current !== stt) { stt.stop(); return; }
      setMicOn(true);
      engine.setListening(true);
    } catch {
      if (sttRef.current === stt) sttRef.current = null;
      stt.stop();
      setMicOn(false);
      setToast('Microphone unavailable, you can type instead.');
    }
  };

  const stopVoice = () => {
    sttRef.current?.stop();
    sttRef.current = null;
    setMicOn(false);
    setInterim('');
    engine.setListening(false);
  };

  /* ---- lifecycle ---- */
  const begin = async (mood: number) => {
    session.moodPre = mood;
    setPhase('live');
    upsertSession({ ...session });
    playSound('sessionStart', 0.35);
    void startVoice();
    void engine.start(); // Elena opens
  };

  useEffect(() => {
    if (resume) {
      upsertSession({ ...session });
      void startVoice();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = () => {
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    engine.userText(t);
  };

  const endSession = () => {
    engine.end();
    stopVoice();
    if (session.messages.length < 2) { onExit(); return; }
    setPhase('moodPost');
  };
  const endSessionRef = useRef(endSession);
  endSessionRef.current = endSession;

  const finish = async (mood: number) => {
    session.moodPost = mood;
    session.endedAt = Date.now();
    setPhase('wrapping');
    const w = await wrapUpSession(session);
    session.summary = w.summary;
    session.topics = w.topics;
    session.wins = w.wins;
    session.nextFocus = w.nextFocus;
    if (w.homework) {
      addHomework({
        id: uid(), title: w.homework.title, detail: w.homework.detail,
        assignedAt: Date.now(), sessionId: session.id, status: 'pending',
      });
    }
    upsertSession({ ...session });
    remember(getState().profile.userId, [
      { role: 'assistant', content: `Session record ${new Date().toDateString()}: ${w.summary} Next focus: ${w.nextFocus}` },
    ]);
    void syncNotifications();
    playSound('sessionEnd', 0.35);
    setWrap({ summary: w.summary, homework: w.homework });
    setPhase('done');
  };

  /* ---- render ---- */
  const ringClass = talk === 'speaking' ? 'speaking' : talk === 'listening' ? 'listening' : '';

  return (
    <div className="talk fade-in">
      <div className="talk-head">
        <button className="icon-btn" onClick={() => (phase === 'live' ? endSession() : onExit())} aria-label="Close">
          <Icon name="x" />
        </button>
        <div className="talk-head-name">
          <div className="t1">Dr. Elena</div>
          <div className="t2">{resume ? 'Resumed session' : session.kind === 'intake' ? 'First session' : session.topic ? `Today: ${session.topic.length > 34 ? session.topic.slice(0, 32) + '…' : session.topic}` : 'Private session'}</div>
        </div>
        {phase === 'live' ? (
          <button className="icon-btn" onClick={endSession} aria-label="End session">
            <Icon name="check" />
          </button>
        ) : <span />}
      </div>

      <div className="portrait-wrap">
        <div className={`portrait-ring ${ringClass}`}>
          <img className="portrait-img" src={portrait} alt="Dr. Elena" />
        </div>
        <div className="talk-state">{stateLabel[talk]}</div>
      </div>

      <div
        className="chatlog"
        ref={logRef}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {session.messages.map((m, i) => (
          <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'elena'}`}>{withDialLinks(stripTags(m.text))}</div>
        ))}
        {liveReply && <div className="msg elena">{stripTags(liveReply)}</div>}
        {interim && <div className="msg user interim">{interim}</div>}
        {toast && <div className="msg sys">{toast}</div>}
      </div>

      {phase === 'live' && (
        <div className="talk-foot">
          <textarea
            className="talk-input"
            placeholder="Type if you'd rather not talk…"
            value={draft}
            rows={1}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
            }}
          />
          {draft.trim() ? (
            <button className="round-btn hot" onClick={send} aria-label="Send">
              <Icon name="send" />
            </button>
          ) : (
            <button
              className={`round-btn ${micOn ? 'live' : ''}`}
              onClick={() => (micOn ? stopVoice() : startVoice())}
              aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
            >
              <Icon name="mic" />
            </button>
          )}
        </div>
      )}

      {phase === 'moodPre' && (
        <Sheet onClose={onExit}>
          <div className="stack" style={{ gap: 18 }}>
            <div className="center" style={{ gap: 6 }}>
              <h2 style={{ fontSize: 21 }}>Before we start</h2>
              {session.topic && (
                <div style={{ color: 'var(--text-2)', fontSize: 13.5, lineHeight: 1.5, maxWidth: 300 }}>
                  Today's focus: <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{session.topic}</span>
                </div>
              )}
              <div style={{ color: 'var(--text-2)', fontSize: 14 }}>How are you feeling right now?</div>
            </div>
            <MoodScale onPick={begin} />
            <div style={{ textAlign: 'center', color: 'var(--text-3)', fontSize: 12 }}>1, really low&ensp;·&ensp;10, really good</div>
          </div>
        </Sheet>
      )}

      {phase === 'moodPost' && (
        <Sheet onClose={() => setPhase('live')}>
          <div className="stack" style={{ gap: 18 }}>
            <div className="center" style={{ gap: 6 }}>
              <h2 style={{ fontSize: 21 }}>Before you go</h2>
              <div style={{ color: 'var(--text-2)', fontSize: 14 }}>And how do you feel now?</div>
            </div>
            <MoodScale onPick={finish} />
          </div>
        </Sheet>
      )}

      {phase === 'wrapping' && (
        <Sheet onClose={() => {}}>
          <div className="center" style={{ gap: 10, padding: '10px 0 20px' }}>
            <div className="talk-state">Dr. Elena is writing her notes…</div>
          </div>
        </Sheet>
      )}

      {phase === 'done' && wrap && (
        <Sheet onClose={onExit}>
          <div className="stack" style={{ gap: 16 }}>
            <h2 style={{ fontSize: 21, textAlign: 'center' }}>Session complete</h2>
            <div className="card" style={{ fontSize: 14, color: 'var(--text-2)', lineHeight: 1.6 }}>{wrap.summary}</div>
            {wrap.homework && (
              <div className="card" style={{ borderColor: 'rgba(240,154,118,0.35)' }}>
                <div className="label" style={{ marginBottom: 6 }}>Until next time</div>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{wrap.homework.title}</div>
                <div style={{ fontSize: 13.5, color: 'var(--text-2)' }}>{wrap.homework.detail}</div>
              </div>
            )}
            <button className="btn btn-primary" onClick={onExit}>Done</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
