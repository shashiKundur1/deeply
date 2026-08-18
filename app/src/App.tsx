import { useEffect, useState } from 'react';
import { useStore, unfinishedSession, getState, closeStaleSessions } from './lib/store';
import type { Session } from './lib/types';
import { syncNotifications } from './lib/notify';
import { initBackNav, minimize } from './lib/backnav';
import { overrideKeys } from './lib/env';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Icon } from './components/ui';
import Onboarding from './screens/Onboarding';
import Home from './screens/Home';
import Practice from './screens/Practice';
import Calendar from './screens/Calendar';
import Progress from './screens/Progress';
import Settings from './screens/Settings';
import SessionScreen from './screens/Session';
import { ActivityDetail, SessionDetail, HomeworkScreen, WinsScreen } from './screens/Details';
import { ActivityPlayer } from './screens/Player';
import { addActivityLog, uid } from './lib/store';
import { playSound } from './lib/sound';
import type { ActivityDef } from './lib/activities';

type Tab = 'home' | 'practice' | 'calendar' | 'progress';
type Detail =
  | { kind: 'activity'; id: string }
  | { kind: 'session'; id: string }
  | { kind: 'homework' }
  | { kind: 'wins' }
  | null;

export default function App() {
  const onboarded = useStore((s) => s.profile.onboarded);
  const theme = useStore((s) => s.profile.theme);
  const [tab, setTab] = useState<Tab>('home');
  const [inSession, setInSession] = useState<false | { resume?: Session }>(false);
  const [showSettings, setShowSettings] = useState(false);
  const [detail, setDetail] = useState<Detail>(null);
  const [playing, setPlaying] = useState<ActivityDef | null>(null);

  const apiKeys = useStore((s) => s.profile.apiKeys);
  useEffect(() => {
    if (apiKeys) overrideKeys(apiKeys);
  }, [apiKeys]);

  useEffect(() => {
    if (onboarded) {
      closeStaleSessions(); // a session abandoned yesterday still counts as time spent
      void syncNotifications();
    }
  }, [onboarded]);

  // dev-only: ?screen=practice|calendar|progress|settings|activity:<id>|homework|wins for captures
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const q = new URLSearchParams(location.search).get('screen');
    if (!q) return;
    if (q === 'settings') setShowSettings(true);
    else if (q === 'homework') setDetail({ kind: 'homework' });
    else if (q === 'wins') setDetail({ kind: 'wins' });
    else if (q.startsWith('activity:')) setDetail({ kind: 'activity', id: q.slice(9) });
    else if (q === 'practice' || q === 'calendar' || q === 'progress') setTab(q);
    else if (q === 'crash') { throw new Error('dev crash screen'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (Capacitor.isNativePlatform()) {
      const dark = theme === 'dusk' || theme === 'midnight';
      void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
      void StatusBar.setBackgroundColor({ color: dark ? (theme === 'dusk' ? '#211c18' : '#131417') : (theme === 'sage' ? '#f2f5f0' : '#faf6f0') }).catch(() => {});
    }
  }, [theme]);

  const tabRef = { current: tab };
  tabRef.current = tab;
  useEffect(() => {
    initBackNav(() => {
      // no overlay open: back goes Home first, then minimizes the app
      setTab((t) => {
        if (t !== 'home') return 'home';
        minimize();
        return t;
      });
    });
  }, []);

  if (!onboarded) return <Onboarding />;
  if (inSession) {
    return (
      <SessionScreen
        resume={inSession.resume}
        onExit={() => setInSession(false)}
      />
    );
  }
  if (showSettings) return <Settings onBack={() => setShowSettings(false)} />;

  if (playing) {
    return (
      <ActivityPlayer
        activity={playing}
        onClose={() => setPlaying(null)}
        onDone={(id, note) => {
          addActivityLog({ id: uid(), activityId: id, ts: Date.now(), note });
          playSound('activityDone', 0.4);
          void syncNotifications();
          setPlaying(null);
          setDetail(null);
        }}
      />
    );
  }

  if (detail) {
    if (detail.kind === 'activity') {
      return <ActivityDetail id={detail.id} onBack={() => setDetail(null)} onStart={(a) => setPlaying(a)} />;
    }
    if (detail.kind === 'session') return <SessionDetail id={detail.id} onBack={() => setDetail(null)} />;
    if (detail.kind === 'homework') return <HomeworkScreen onBack={() => setDetail(null)} />;
    return <WinsScreen onBack={() => setDetail(null)} />;
  }

  const talk = () => {
    const resume = unfinishedSession(getState());
    setInSession(resume ? { resume } : {});
  };

  return (
    <div className="shell">
      {tab === 'home' && (
        <Home
          onTalk={talk}
          onNew={() => setInSession({})}
          onPractice={() => setTab('practice')}
          onSettings={() => setShowSettings(true)}
          onOpenSession={(id) => setDetail({ kind: 'session', id })}
          onOpenHomework={() => setDetail({ kind: 'homework' })}
        />
      )}
      {tab === 'practice' && <Practice onSettings={() => setShowSettings(true)} onOpen={(id) => setDetail({ kind: 'activity', id })} />}
      {tab === 'calendar' && <Calendar onSettings={() => setShowSettings(true)} onOpenSession={(id) => setDetail({ kind: 'session', id })} />}
      {tab === 'progress' && <Progress onSettings={() => setShowSettings(true)} onOpenWins={() => setDetail({ kind: 'wins' })} />}

      <nav className="tabbar">
        <button className={`tab${tab === 'home' ? ' active' : ''}`} onClick={() => setTab('home')}>
          <span className="tab-ico"><Icon name="home" /></span> Home
        </button>
        <button className={`tab${tab === 'practice' ? ' active' : ''}`} onClick={() => setTab('practice')}>
          <span className="tab-ico"><Icon name="leaf" /></span> Practice
        </button>
        <div className="tab-talk">
          <button className="tab-talk-btn" onClick={talk} aria-label="Start session">
            <Icon name="mic" />
          </button>
        </div>
        <button className={`tab${tab === 'calendar' ? ' active' : ''}`} onClick={() => setTab('calendar')}>
          <span className="tab-ico"><Icon name="calendar" /></span> Sessions
        </button>
        <button className={`tab${tab === 'progress' ? ' active' : ''}`} onClick={() => setTab('progress')}>
          <span className="tab-ico"><Icon name="chart" /></span> Progress
        </button>
      </nav>
    </div>
  );
}
