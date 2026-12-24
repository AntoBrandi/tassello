// What the Networking widget's views and dialogs share: the signals' icons, and
// the form's fields.

import { useId, useState, type ReactNode } from 'react';

import { EyeIcon, EyeOffIcon } from '../../icons.tsx';
import { signalLevel, type Tone } from './model.ts';

// Wi-Fi's arcs, those above the signal dimmed
export function SignalIcon({ signal, size = 18 }: { signal: number; size?: number }) {
  const level = signalLevel(signal);
  const lit = (from: number) => (level >= from ? undefined : 0.22);
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
      className="net-signal"
    >
      <path d="M2.5 9a14 14 0 0 1 19 0" opacity={lit(4)} />
      <path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" opacity={lit(3)} />
      <path d="M8.6 15.9a5 5 0 0 1 6.8 0" opacity={lit(2)} />
      <circle cx="12" cy="19.3" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function Dot({ tone }: { tone: Tone }) {
  return <span className={`net-dot ${tone}`} aria-hidden="true" />;
}

export function Field({
  label,
  help,
  error,
  children,
}: {
  label: string;
  help?: ReactNode;
  error?: string | null;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {error ? <p className="field-help error">{error}</p> : help && <p className="field-help">{help}</p>}
    </div>
  );
}

export function Toggle({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="field">
      <label className="toggle">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="toggle-switch" aria-hidden="true" />
        <span className="field-label">{label}</span>
      </label>
      {help && <p className="field-help">{help}</p>}
    </div>
  );
}

// A password, shown on demand. Browsers are not to offer theirs: it is the
// network's, not the dashboard's.
export function PasswordInput({
  id,
  value,
  placeholder,
  autoFocus = false,
  initiallyShown = false,
  onChange,
}: {
  id: string;
  value: string;
  placeholder?: string;
  autoFocus?: boolean;
  // A password made for it, which no one has seen yet
  initiallyShown?: boolean;
  onChange: (value: string) => void;
}) {
  const [shown, setShown] = useState(initiallyShown);
  return (
    <div className="net-password">
      <input
        id={id}
        type={shown ? 'text' : 'password'}
        value={value}
        placeholder={placeholder}
        autoComplete="new-password"
        autoCapitalize="off"
        spellCheck={false}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        className="overlay-button"
        title={shown ? 'Hide the password' : 'Show the password'}
        aria-label={shown ? 'Hide the password' : 'Show the password'}
        aria-pressed={shown}
        onClick={() => setShown((on) => !on)}
      >
        {shown ? <EyeOffIcon width={16} height={16} /> : <EyeIcon width={16} height={16} />}
      </button>
    </div>
  );
}
