import type { Level } from './model.ts';

// Of a level, its shape as well as its colour: a check, a triangle, a cross,
// a dashed ring (nothing known)
// markColor: of what is on it
export function LevelIcon({ level, size = 14, markColor = 'var(--diag-mark)' }: { level: Level; size?: number; markColor?: string }) {
  const mark = { fill: 'none', stroke: markColor, strokeWidth: 1.8, strokeLinecap: 'round' } as const;
  return (
    <svg className={`diag-icon ${level}`} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {level === 'ok' && (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="m4.8 8.3 2.2 2.1 4.2-4.6" strokeLinejoin="round" {...mark} />
        </>
      )}
      {level === 'warn' && (
        <>
          <path d="M8 1.2c.5 0 .9.3 1.2.8l6 10.6c.5.9-.1 2-1.2 2H2c-1.1 0-1.7-1.1-1.2-2l6-10.6c.3-.5.7-.8 1.2-.8Z" fill="currentColor" />
          <path d="M8 5.6v3.6M8 11.9v.1" {...mark} />
        </>
      )}
      {level === 'error' && (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="m5.5 5.5 5 5M10.5 5.5l-5 5" {...mark} />
        </>
      )}
      {level === 'stale' && (
        <>
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeDasharray="2.4 2" />
          <circle cx="8" cy="8" r="1.6" fill="currentColor" />
        </>
      )}
    </svg>
  );
}
