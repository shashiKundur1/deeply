import { useEffect, useRef, type ReactNode } from 'react';

const paths: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5M5 9.5V21h5v-6h4v6h5V9.5" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="17" rx="2.5" />
      <path d="M3 10h18M8 2.5V7M16 2.5V7" />
    </>
  ),
  chart: <path d="M4 20V10M10 20V4M16 20v-9M21 20H3" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5" />
    </>
  ),
  send: <path d="m4 12 16-8-4.5 16-3.9-6.1L4 12z" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  plus: <path d="M12 5v14M5 12h14" />,
  chevL: <path d="m14.5 6-6 6 6 6" />,
  chevR: <path d="m9.5 6 6 6-6 6" />,
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
    </>
  ),
  pause: <path d="M9 5v14M15 5v14" />,
  flame: <path d="M12 3c1 3-3.5 5-3.5 9a5.5 5.5 0 0 0 11 0c0-2.5-1.5-4-2.5-5-.2 1.4-.8 2.3-2 3 .5-2.5-1-6-3-7z" />,
  bell: <path d="M6 9.5a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6M10 19.5a2.2 2.2 0 0 0 4 0" />,
  leaf: <path d="M5 19C5 10 10 4.5 19.5 4.5c0 9.5-5.5 14.5-13 14.5H5zm0 0c3-6 6.5-9.5 11-12" />,
  trash: <path d="M4.5 6.5h15M9.5 6V4h5v2M7 6.5 8 20.5h8l1-14M10.5 10v7M13.5 10v7" />,
};

export function Icon({ name, size = 22 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

export function Sheet({ onClose, children, label = 'Dialog' }: {
  onClose: () => void;
  children: ReactNode;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-veil" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        ref={ref}
      >
        <div className="sheet-grab" />
        {children}
      </div>
    </div>
  );
}

export function MoodScale({ value, onPick }: { value?: number; onPick: (n: number) => void }) {
  return (
    <div className="mood-scale" role="radiogroup" aria-label="Mood, one to ten">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          className={`mood-n${value === n ? ' on' : ''}`}
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} out of 10`}
          onClick={() => onPick(n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
