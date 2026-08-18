/**
 * System screens: offline, crash (error boundary), generic something-went-wrong.
 */
import { Component, useEffect, useState, type ReactNode } from 'react';
import logo from '../assets/logo-mark.png';

function SystemScreen({ emoji, title, body, actionLabel, onAction }: {
  emoji?: string;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="screen fade-in" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="center" style={{ flex: 1, justifyContent: 'center', gap: 18 }}>
        <img src={logo} alt="" style={{ width: 84, height: 84, borderRadius: 24, objectFit: 'cover', opacity: 0.9 }} />
        <div className="center" style={{ gap: 8 }}>
          <h1 style={{ fontSize: 24 }}>{title}</h1>
          <p style={{ color: 'var(--text-2)', maxWidth: 300, fontSize: 14.5, lineHeight: 1.6 }}>{body}</p>
        </div>
        {actionLabel && onAction && (
          <button className="btn btn-primary" style={{ maxWidth: 280, marginTop: 6 }} onClick={onAction}>
            {actionLabel}
          </button>
        )}
        {emoji && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{emoji}</span>}
      </div>
    </div>
  );
}

/** Full-screen takeover whenever the device loses its connection. */
export function OfflineGate({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState(navigator.onLine);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  if (!online) {
    return (
      <SystemScreen
        title="No internet"
        body="Deeply needs a connection to talk with Dr. Elena. Your sessions and progress are safe on this device — I'll wait right here."
        actionLabel={checking ? 'Checking…' : 'Try again'}
        onAction={() => {
          setChecking(true);
          void fetch('https://generativelanguage.googleapis.com/', { mode: 'no-cors' })
            .then(() => setOnline(true))
            .catch(() => {})
            .finally(() => setChecking(false));
        }}
      />
    );
  }
  return <>{children}</>;
}

/** Catches render crashes anywhere in the tree. */
export class CrashBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    if (this.state.crashed) {
      return (
        <SystemScreen
          title="Something broke"
          body="That's on us, not you. Nothing you shared has been lost — a restart usually clears it right up."
          actionLabel="Restart Deeply"
          onAction={() => location.reload()}
        />
      );
    }
    return this.props.children;
  }
}

/** Generic something-is-up screen for recoverable feature failures. */
export function TroubleScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <SystemScreen
      title="Something's up"
      body="That didn't go through — it's usually a wobbly connection or a busy server. Give it another try in a moment."
      actionLabel="Try again"
      onAction={onRetry}
    />
  );
}
