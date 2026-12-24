// The file manager's overview: the robot's disks, their size, use and free
// space (and of their inodes, when they run short), and what takes the space
// of the folder shown, analyzed on demand: its largest entries, its files by
// type, the largest and the latest files anywhere under it.

import type { FsDisk } from '../../../shared/file_manager.ts';
import { HardDriveIcon, PieChartIcon, RefreshIcon } from '../../icons.tsx';
import { ago, displayPath } from './model.ts';
import {
  analysisSummary,
  diskTexts,
  largestFiles,
  largestInside,
  latestFiles,
  sizeByType,
  type Bar,
  type FoundFile,
} from './overview.ts';
import { UsageBar } from './parts.tsx';
import { useAnalysis } from './readings.ts';

function Bars({ title, bars, onPick }: { title: string; bars: Bar[]; onPick?: (bar: Bar) => void }) {
  return (
    bars.length > 0 && (
      <>
        <h4>{title}</h4>
        <ul className="fm-bars">
          {bars.map((bar) => (
            <li key={bar.key}>
              <button type="button" className="fm-bar-row" disabled={!onPick} onClick={() => onPick?.(bar)} title={bar.label}>
                <span className="fm-bar-label">{bar.label}</span>
                <span className="fm-bar-size">{bar.size}</span>
                <span className="fm-bar-note">{bar.note}</span>
                <span className="fm-bar">
                  <span style={{ width: `${bar.share * 100}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </>
    )
  );
}

function Files({ title, files, onReveal }: { title: string; files: FoundFile[]; onReveal: (path: string) => void }) {
  return (
    files.length > 0 && (
      <>
        <h4>{title}</h4>
        <ul className="fm-file-list">
          {files.map(({ path, name, where, value }) => (
            <li key={path}>
              <button type="button" className="fm-file-row" title={path} onClick={() => onReveal(path)}>
                <span className="fm-bar-label">{name}</span>
                <span className="bt-muted fm-file-where">{where}</span>
                <span className="fm-bar-size">{value}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    )
  );
}

export function Overview({
  folder,
  home,
  disks,
  now,
  onGo,
  onReveal,
  onRefreshDisks,
}: {
  folder: string;
  home: string;
  // null: not shown (the widget confined to a folder)
  disks: FsDisk[] | null;
  now: number;
  onGo: (folder: string) => void;
  // A file: its folder shown, it selected
  onReveal: (path: string) => void;
  onRefreshDisks: () => void;
}) {
  const { result, at, busy, error, analyze, label } = useAnalysis(folder);
  const summary = result && analysisSummary(result);
  return (
    <div className="fm-overview">
      {disks && (
        <section>
          <h3>
            Disks
            <button type="button" className="icon-button fm-heading-button" aria-label="Read the disks again" title="Read again" onClick={onRefreshDisks}>
              <RefreshIcon width={14} height={14} />
            </button>
          </h3>
          <ul className="fm-disks">
            {disks.map((disk) => {
              const { tone, about, free, of, used, inodes } = diskTexts(disk);
              return (
                <li key={disk.mount}>
                  <button type="button" className={`fm-disk-card ${tone}`} onClick={() => onGo(disk.mount)} title={`Go to ${disk.mount}`}>
                    <span className="fm-disk-head">
                      <HardDriveIcon width={16} height={16} />
                      <strong>{disk.mount}</strong>
                      <span className="bt-muted">{about}</span>
                    </span>
                    <UsageBar used={disk.used} total={disk.used + disk.free} />
                    <span className="fm-disk-numbers">
                      <span>
                        <strong>{free}</strong>
                        {of}
                      </span>
                      <span>{used}</span>
                    </span>
                    {inodes && <span className="fm-error">{inodes}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section>
        <h3>This folder</h3>
        <p className="fm-overview-path">{displayPath(folder, home)}</p>
        {!result && (
          <p className="bt-muted fm-overview-hint">What takes its space: its largest entries, its files by type, the largest and the latest files under it.</p>
        )}
        <div className="fm-analyze">
          <button type="button" className={`button${result ? '' : ' primary'}`} disabled={busy} onClick={analyze}>
            <PieChartIcon width={16} height={16} />
            {label}
          </button>
          {result && !busy && <span className="bt-muted">Analyzed {ago(at, now)}</span>}
        </div>
        {error && <p className="fm-error">{error}</p>}
        {result && summary && (
          <>
            <p className="fm-summary">
              <strong>{summary.size}</strong>
              {summary.what}
              <span className="bt-muted">{summary.note}</span>
            </p>
            {summary.partial && <p className="fm-error">{summary.partial}</p>}
            <Bars title="Largest inside" bars={largestInside(result)} onPick={({ path, folder: inside }) => (inside ? onGo : onReveal)(path!)} />
            <Bars title="By type" bars={sizeByType(result)} />
            <Files title="Largest files" files={largestFiles(result)} onReveal={onReveal} />
            <Files title="Latest changes" files={latestFiles(result, now)} onReveal={onReveal} />
          </>
        )}
      </section>
    </div>
  );
}
