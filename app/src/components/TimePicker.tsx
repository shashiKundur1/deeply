import { useEffect, useRef } from 'react';

/**
 * Scroll-wheel time picker, built for this app rather than borrowed from the OS.
 * The native <input type="time"> is a system dropdown that ignores the design
 * system entirely, so this replaces it: two snapping wheels and an AM/PM pair.
 */
export function TimePicker({ hour, minute, onChange }: {
  hour: number;
  minute: number;
  onChange: (h: number, m: number) => void;
}) {
  const pm = hour >= 12;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;

  const setHour12 = (h12: number) => {
    const h = (h12 % 12) + (pm ? 12 : 0);
    onChange(h, minute);
  };
  const setPm = (isPm: boolean) => {
    const h = (hour % 12) + (isPm ? 12 : 0);
    onChange(h, minute);
  };

  return (
    <div className="stack" style={{ gap: 12, alignItems: 'center' }}>
      <div className="timewheel" style={{ position: 'relative' }}>
        <div className="wheel-frame" />
        <Wheel
          values={Array.from({ length: 12 }, (_, i) => i + 1)}
          value={hour12}
          onPick={setHour12}
          label="Hour"
        />
        <span className="wheel-colon">:</span>
        <Wheel
          values={Array.from({ length: 12 }, (_, i) => i * 5)}
          value={Math.round(minute / 5) * 5 % 60}
          onPick={(m) => onChange(hour, m)}
          format={(v) => String(v).padStart(2, '0')}
          label="Minute"
        />
        <div className="ampm">
          <button className={pm ? '' : 'on'} onClick={() => setPm(false)} aria-pressed={!pm}>AM</button>
          <button className={pm ? 'on' : ''} onClick={() => setPm(true)} aria-pressed={pm}>PM</button>
        </div>
      </div>
    </div>
  );
}

function Wheel({ values, value, onPick, format, label }: {
  values: number[];
  value: number;
  onPick: (v: number) => void;
  format?: (v: number) => string;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<number | undefined>(undefined);
  const ITEM = 42;

  // keep the wheel parked on the selected value when it changes from outside
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const idx = Math.max(0, values.indexOf(value));
    const target = idx * ITEM;
    if (Math.abs(el.scrollTop - target) > 2) el.scrollTop = target;
  }, [value, values]);

  return (
    <div
      className="wheel"
      ref={ref}
      role="listbox"
      aria-label={label}
      onScroll={() => {
        window.clearTimeout(settle.current);
        settle.current = window.setTimeout(() => {
          const el = ref.current;
          if (!el) return;
          const idx = Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM)));
          if (values[idx] !== value) onPick(values[idx]);
        }, 90);
      }}
    >
      <div className="wheel-pad" />
      {values.map((v) => (
        <div
          key={v}
          className={`wheel-item${v === value ? ' sel' : ''}`}
          role="option"
          aria-selected={v === value}
          onClick={() => onPick(v)}
        >
          {format ? format(v) : v}
        </div>
      ))}
      <div className="wheel-pad" />
    </div>
  );
}
