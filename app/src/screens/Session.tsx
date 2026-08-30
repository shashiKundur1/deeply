import { useEffect, useRef, useState } from 'react';
import type { Session } from '../lib/types';
import { getState, upsertSession, addHomework, addActivityLog, uid, useStore, learnFromSession } from '../lib/store';
import { LiveStt } from '../lib/deepgram';
import { Speaker, sentenceChunks } from '../lib/cartesia';
import { ENV, LANGUAGES } from '../lib/env';
import { Voice } from '../lib/voice';
import { GeminiVoice } from '../lib/gemini-voice';
import { LiveVoice } from '../lib/live-voice';
import { makeLivePorts, type LivePorts } from '../lib/live-ports';
import { holdSessionOpen, releaseSession } from '../lib/keepalive';
import {
  counselorTurn, crisisCheck, CRISIS_RESPONSE, memorizeExchange, recallFor, refreshNotes, wrapUpSession, pickTopic, buildSystem,
  noteWhileHeSpeaks,
} from '../lib/counselor';
import { SessionEngine, type TalkState } from '../lib/engine';
import { mergeFacts } from '../lib/memory';
import { ActivityPlayer } from './Player';
import { ACTIVITIES } from '../lib/activities';
import { syncNotifications } from '../lib/notify';
import { playSound } from '../lib/sound';
import { pushBack } from '../lib/backnav';
import { Icon, Sheet, MoodScale } from '../components/ui';
import portrait from '../assets/elena.jpg';
import { VoiceAura } from '../components/VoiceAura';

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
  const showTranscript = useStore((s) => s.profile.showTranscript);

  const [phase, setPhase] = useState<Phase>(resume ? 'live' : 'moodPre');
  const [talk, setTalk] = useState<TalkState>('idle');
  const [micOn, setMicOn] = useState(false);
  const [interim, setInterim] = useState('');
  const [liveReply, setLiveReply] = useState('');
  const [draft, setDraft] = useState('');
  const [toast, setToast] = useState('');
  const [wrap, setWrap] = useState<{ summary: string; homework: { title: string; detail: string } | null } | null>(null);
  const [livePractice, setLivePractice] = useState<import('../lib/activities').ActivityDef | null>(null);
  const [typing, setTyping] = useState(false);
  const [, bump] = useState(0);

  const engineRef = useRef<SessionEngine | null>(null);
  const speakerRef = useRef<Speaker | Voice | GeminiVoice | LivePorts['speaker'] | null>(null);
  const sttRef = useRef<LiveStt | null>(null);
  const liveRef = useRef<LiveVoice | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const speakRef = useRef(speakReplies);
  useEffect(() => { speakRef.current = speakReplies; }, [speakReplies]);

  /* ---- engine + adapters, created once ---- */
  if (!engineRef.current) {
    const session = resume ?? newSession();
    const profile = getState().profile;
    // On the live path one socket writes the reply and speaks it at the same time,
    // so the engine's writer and speaker are both backed by that single connection.
    const live = profile.voiceProvider === 'live'
      ? new LiveVoice({ apiKey: ENV.GEMINI_API_KEY, speaker: profile.voiceId })
      : null;
    const livePorts = live ? makeLivePorts(live) : null;
    if (live) {
      live.setSystemPrompt(buildSystem(session, []));
      live.onQuotaError = () => setToast('Gemini voice quota has run out. Add your own key in Settings, or switch the voice engine.');
      live.onError = (msg) => setToast(`Voice problem: ${msg}`);
      live.onEndSession = () => endSessionRef.current();
      liveRef.current = live;

      // The server decides when a turn ends, so exchanges arrive on their own
      // rather than being driven from here. Show them as they happen.
      live.onUserText = (d) => {
        setInterim((t) => t + d);
        // Learning runs alongside the conversation, not after it: the socket hands
        // over his words as he says them, so by the time he stops, what he just
        // told her is already in her notes. It is deliberately off the reply path.
        noteWhileHeSpeaks(d);
      };
      // She can start a real guided exercise mid-call. The app keeps the clock and
      // draws the orb; she talks over the top of it. A language model cannot count
      // seconds, so the four-second hold has to be a real four seconds.
      live.onPractice = (id) => {
        const act = ACTIVITIES.find((a) => a.id === id)
          ?? getState().customActivities?.find((a) => a.id === id);
        if (act) setLivePractice(act);
      };
      live.onText = (d) => setLiveReply((t) => t + d);
      live.onStateChange = (on) => setTalk(on ? 'speaking' : 'listening');
      live.onUserSpoke = () => { setLiveReply(''); setTalk('listening'); };
      live.onExchange = (said, reply) => {
        const ts = Date.now();
        if (said) session.messages.push({ role: 'user', text: said, ts });
        if (reply) session.messages.push({ role: 'assistant', text: reply, ts: ts + 1 });
        setInterim('');
        setLiveReply('');
        if (said || reply) {
          upsertSession({ ...session });
          bump((n) => n + 1);
          if (said && reply) memorizeExchange(said, reply);
          void recallFor(said).catch(() => {});
        }
        setTalk('listening');
      };
      void live.selfTest().then((problem) => {
        if (problem) setToast(`Voice unavailable: ${problem}. Check Settings.`);
      });
    }

    const speaker = livePorts
      ? livePorts.speaker
      : profile.voiceProvider === 'cartesia'
        ? new Speaker(voiceId)
        : profile.voiceProvider === 'gemini'
          ? new GeminiVoice({ apiKey: ENV.GEMINI_API_KEY, speaker: profile.voiceId })
          : new Voice({ apiKey: ENV.RIME_API_KEY, speaker: profile.voiceId, lang: profile.lang });
    if (speaker instanceof Voice || speaker instanceof GeminiVoice) {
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
        llmStream: livePorts
          ? livePorts.llmStream
          : (s, mem, onDelta, signal) => counselorTurn(s, mem, onDelta, signal),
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
            case 'endSession': endSessionRef.current(); break;
          }
        },
      },
    });
  }
  const engine = engineRef.current;
  const session = engine.session;

  useEffect(() => { speakerRef.current?.setVoice(voiceId); }, [voiceId]);

  useEffect(() => {
    // the phone may be locked and pocketed mid-session; keep it running
    void holdSessionOpen();
    return () => {
      void releaseSession();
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

  /**
   * Live loudness for the aura. Read every frame, so it must stay cheap and must
   * never throw: on the engines that are not the live socket there is nothing to
   * measure, and the aura simply breathes instead of reacting.
   */
  const getLevels = useRef(() => {
    const live = liveRef.current;
    return live ? live.levels() : { mic: 0, out: 0 };
  }).current;

  /* ---- voice ---- */
  const startVoice = async () => {
    // On the live path the microphone goes straight down the same socket. There is
    // no separate recogniser to wait on, so she answers the moment you stop, and
    // she hears you cut in while she is still talking.
    if (liveRef.current) {
      const live = liveRef.current;
      if (micOn) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        await live.listen(stream);
        live.setMuted(false);
        setMicOn(true);
        engine.setListening(true);
      } catch {
        setMicOn(false);
        setToast('Microphone unavailable, you can type instead.');
      }
      return;
    }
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
    if (liveRef.current) {
      liveRef.current.setMuted(true);
      liveRef.current.stopListening();
      setMicOn(false);
      setInterim('');
      engine.setListening(false);
      return;
    }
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
    void releaseSession();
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
    learnFromSession(w);
    if (w.homework) {
      addHomework({
        id: uid(), title: w.homework.title, detail: w.homework.detail,
        assignedAt: Date.now(), sessionId: session.id, status: 'pending',
      });
    }
    upsertSession({ ...session });
    // the session record is a durable note about him, kept on the device
    mergeFacts([
      { text: `In the session on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}: ${w.summary}`, kind: 'history', confidence: 0.9 },
      ...(w.nextFocus ? [{ text: `Agreed to pick up next time: ${w.nextFocus}`, kind: 'goal' as const, confidence: 0.8 }] : []),
    ]);
    void syncNotifications();
    playSound('sessionEnd', 0.35);
    setWrap({ summary: w.summary, homework: w.homework });
    setPhase('done');
  };

  /* ---- render ---- */
  const elapsed = Math.floor((Date.now() - session.startedAt) / 60000);

  return (
    <div className={`talk talk-v2 state-${talk} fade-in`}>
      <div className="talk-head">
        <button className="icon-btn" onClick={() => (phase === 'live' ? endSession() : onExit())} aria-label="Close">
          <Icon name="x" />
        </button>
        <div className="talk-head-name">
          <div className="t1">Dr. Elena</div>
          <div className="t2">
            {resume ? 'Resumed session'
              : session.kind === 'intake' ? 'Your first session'
                : phase === 'live' && elapsed >= 1 ? `${elapsed} min in`
                  : 'Private session'}
          </div>
        </div>
        {phase === 'live' ? (
          <button className="icon-btn" onClick={endSession} aria-label="End session">
            <Icon name="check" />
          </button>
        ) : <span />}
      </div>

      {/* The focus gets its own line and its whole self. It used to be cut off at
          34 characters in the header, which made the one thing she planned to get
          to read like a truncated error. */}
      {phase === 'live' && session.topic && session.kind !== 'intake' && (
        <div className="talk-focus">
          <span className="talk-focus-label">Today</span>
          <span className="talk-focus-text">{session.topic}</span>
        </div>
      )}

      <div className="talk-stage">
        <div className="aura-wrap">
          <VoiceAura state={talk} levels={getLevels} size={306} />
          <div className={`portrait-ring ${talk === 'speaking' ? 'speaking' : talk === 'listening' ? 'listening' : ''}`}>
            <img className="portrait-img" src={portrait} alt="Dr. Elena" />
          </div>
        </div>
        <div className="talk-state" aria-live="polite">
          {talk === 'speaking' ? 'Elena is speaking'
            : talk === 'thinking' ? 'Thinking…'
              : micOn ? 'Listening'
                : phase === 'live' ? 'Microphone off' : ''}
        </div>
        {!showTranscript && phase === 'live' && micOn && talk === 'listening' && (
          <div className="talk-hint">Just talk. She hears you as you speak.</div>
        )}
      </div>

      {showTranscript ? (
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
            <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'elena'}`}>{withDialLinks(m.text)}</div>
          ))}
          {liveReply && <div className="msg elena">{liveReply}</div>}
          {interim && <div className="msg user interim">{interim}</div>}
          {toast && <div className="msg sys">{toast}</div>}
        </div>
      ) : (
        // Transcript off: this is a conversation, not a chat window. Nothing to read
        // along with, nothing to watch yourself say. Only things that genuinely need
        // an answer surface here — a crisis script, which must be readable and
        // dialable, and anything that has gone wrong.
        <div className="chatlog voice-only" aria-live="polite">
          {session.messages
            .filter((m) => m.role === 'assistant' && /\b\d{10}\b/.test(m.text))
            .slice(-1)
            .map((m, i) => <div key={i} className="msg elena">{withDialLinks(m.text)}</div>)}
          {toast && <div className="msg sys">{toast}</div>}
        </div>
      )}

      {/* She asked for an exercise mid-call: the app keeps the real clock and draws
          the real orb while she guides it in her own voice. */}
      {livePractice && (
        <div className="live-practice">
          <ActivityPlayer
            activity={livePractice}
            onDone={(id, note) => {
              addActivityLog({ id: uid(), activityId: id, ts: Date.now(), note });
              setLivePractice(null);
            }}
            onClose={() => setLivePractice(null)}
          />
        </div>
      )}

      {phase === 'live' && (
        <div className="talk-foot">
          {/* Typing is the exception here, not the default, so the field stays out
              of the way until it is asked for. */}
          {typing && (
            <div className="talk-compose">
              <textarea
                className="talk-input"
                placeholder="Type instead…"
                value={draft}
                rows={1}
                autoFocus
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
                }}
              />
              <button className="round-btn hot sm" onClick={send} aria-label="Send" disabled={!draft.trim()}>
                <Icon name="send" size={18} />
              </button>
            </div>
          )}
          <div className="talk-controls">
            <button
              className={`ctl ${typing ? 'on' : ''}`}
              onClick={() => setTyping((v) => !v)}
              aria-label={typing ? 'Hide the keyboard' : 'Type instead'}
            >
              <Icon name="keyboard" size={21} />
            </button>
            <button
              className={`ctl ctl-mic ${micOn ? 'live' : 'muted'}`}
              onClick={() => (micOn ? stopVoice() : startVoice())}
              aria-label={micOn ? 'Mute the microphone' : 'Turn the microphone on'}
            >
              <Icon name="mic" size={28} />
            </button>
            <button className="ctl ctl-end" onClick={endSession} aria-label="End the session">
              <Icon name="check" size={21} />
            </button>
          </div>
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
