// The robot's rosbags on a page (rosbags.ts): a list, the details of each under
// it, the recordings and the playback above

import { useState, type MouseEvent } from 'react';

import type { BagInfo, Playback } from '../../../shared/rosbag.ts';
import { useDialogs } from '../../dialogs.tsx';
import { FileBrowser } from '../../editor/FileInput.tsx';
import { CloseIcon, DownloadIcon, FilmIcon, FolderIcon, MoreIcon, PlayIcon, RecordIcon, SearchIcon, StopIcon, WrenchIcon } from '../../icons.tsx';
import { formatSize } from '../file_manager/model.ts';
import { ContextMenu, type MenuItem } from '../file_manager/parts.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { PlayDialog, RecordDialog } from './BagDialogs.tsx';
import { baseName, optionsSummary, repairPercent, repairStatus, storageLabel, topicRate } from './model.ts';
import { FALLBACK_CAPABILITIES } from './options.ts';
import { PlaybackControls } from './parts.tsx';
import { useRobotPlayback } from './playback.ts';
import { bagFacts, rosbags as base, useRosbags, type RosbagsConfig } from './rosbags.ts';

function BagDetails({ bag }: { bag: BagInfo }) {
  return (
    <div className="bag-details">
      <dl className="bag-facts">
        {bagFacts(bag).map(({ name, value, prose }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className={prose ? 'prose' : undefined}>{value}</dd>
          </div>
        ))}
        <div>
          <dt>Files</dt>
          <dd>
            {bag.files.map((file) => (
              <span key={file.name} className="bag-file">
                {file.name} <span className="bag-muted-inline">{formatSize(file.size)}</span>
              </span>
            ))}
          </dd>
        </div>
      </dl>
      {bag.topics.length > 0 && (
        <table className="bag-topics">
          <thead>
            <tr>
              <th scope="col">Topic</th>
              <th scope="col">Type</th>
              <th scope="col" className="num">
                Messages
              </th>
              <th scope="col" className="num">
                Rate
              </th>
            </tr>
          </thead>
          <tbody>
            {bag.topics.map((topic) => (
              <tr key={topic.name}>
                <td className="bag-topics-name">{topic.name}</td>
                <td className="bag-topics-type">{topic.type}</td>
                <td className="num">{topic.count ?? '?'}</td>
                <td className="num">{topicRate(topic, bag.duration)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function PlaybackBar({ playback, now, editable }: { playback: Playback; now: number; editable: boolean }) {
  const { name, ended, note, ...controls } = useRobotPlayback(playback, now);
  const stop = (
    <button
      type="button"
      className="icon-button"
      title={ended ? 'Close' : 'Stop playing (ros2 bag play exits)'}
      aria-label={ended ? 'Close' : 'Stop playing'}
      disabled={!editable && !ended}
      onClick={controls.stop}
    >
      {ended ? <CloseIcon width={16} height={16} /> : <StopIcon width={14} height={14} />}
    </button>
  );
  return (
    <div className={`bag-playback ${playback.state}`} role="group" aria-label={`Playback of ${name}`}>
      <span className="bag-playback-name" title={`${playback.path}${playback.topics.length ? `: ${playback.topics.join(', ')}` : ''}`}>
        <FilmIcon width={14} height={14} />
        {name}
        {playback.loop && <span className="bag-badge">loop</span>}
        {playback.clock && <span className="bag-badge">/clock</span>}
      </span>
      {note !== null ? (
        <div className="bag-controls">
          <span className={playback.error ? 'bag-controls-error' : 'bag-controls-note'} title={note}>
            {note}
          </span>
          {ended && editable && (
            <button type="button" className="button bag-small" onClick={controls.again}>
              <PlayIcon width={12} height={12} /> Again
            </button>
          )}
          {stop}
        </div>
      ) : (
        <PlaybackControls
          playing={controls.playing}
          position={controls.position}
          duration={playback.duration}
          rate={controls.rate}
          disabled={!editable}
          onPlay={controls.onPlay}
          onSeek={controls.onSeek}
          onRate={controls.onRate}
        >
          {stop}
        </PlaybackControls>
      )}
    </div>
  );
}

function RosbagsWidget({ config }: WidgetProps<RosbagsConfig>) {
  const rosbags = useRosbags(config, useDialogs());
  const { folder, path, filter, editable, bags, missing, status, now, capabilities, recordings, playback, playing, repairing } = rosbags;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [recordDialog, setRecordDialog] = useState(false);
  const [playDialog, setPlayDialog] = useState<BagInfo | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);

  // Under its button, or where the pointer is
  const bagMenu = (event: MouseEvent<HTMLElement>, bag: BagInfo, pointer = false) => {
    const box = event.currentTarget.getBoundingClientRect();
    const open = expanded === bag.path;
    setMenu({
      x: pointer ? event.clientX : box.right - 200,
      y: pointer ? event.clientY : box.bottom + 4,
      items: rosbags.menu(bag, () => setPlayDialog(bag), [
        { label: open ? 'Hide the details' : 'Details', run: () => setExpanded(open ? null : bag.path) },
      ]),
    });
  };

  let content;
  if (missing) {
    content = <p className="bag-empty">{missing}</p>;
  } else {
    content = (
      <ul className="bag-list" aria-label={`Rosbags of ${path}`}>
        {bags.map((bag) => {
          const open = expanded === bag.path;
          const blocked = rosbags.blocked(bag);
          return (
            <li key={bag.path} className={`bag-item${open ? ' open' : ''}${rosbags.isBusy(bag.path) ? ' busy' : ''}`}>
              <div className="bag-row">
                <button
                  type="button"
                  className="bag-name"
                  aria-expanded={open}
                  title={bag.path}
                  onClick={() => setExpanded(open ? null : bag.path)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    bagMenu(e, bag, true);
                  }}
                >
                  <span className="bag-title">
                    <span className="bag-title-text">{bag.name}</span>
                    {bag.recording && <span className="bag-badge rec">REC</span>}
                    {rosbags.isPlayed(bag) && <span className="bag-badge play">playing</span>}
                    {bag.repair && <span className="bag-badge">repairing</span>}
                  </span>
                  <span className="bag-meta">{rosbags.meta(bag)}</span>
                </button>
                <span className="bag-storage" title={bag.compression ? `${bag.compression.format}, by ${bag.compression.mode}` : undefined}>
                  {storageLabel(bag.storage)}
                  {bag.compression && <span className="bag-zip">{bag.compression.format}</span>}
                </span>
                <span className="bag-size">{formatSize(bag.size)}</span>
                <div className="bag-actions">
                  {editable && (
                    <button
                      type="button"
                      className="overlay-button"
                      title={playing ? 'A bag is being played: stop it first' : 'Play on the robot (ros2 bag play)'}
                      aria-label={`Play ${bag.name}`}
                      disabled={blocked || playing}
                      onClick={() => void rosbags.play(bag)}
                    >
                      <PlayIcon width={14} height={14} />
                    </button>
                  )}
                  <button type="button" className="overlay-button" title="Download" aria-label={`Download ${bag.name}`} onClick={() => rosbags.download(bag)}>
                    <DownloadIcon width={15} height={15} />
                  </button>
                  <button type="button" className="overlay-button" title="More" aria-label={`More on ${bag.name}`} aria-haspopup="menu" onClick={(e) => bagMenu(e, bag)}>
                    <MoreIcon width={15} height={15} />
                  </button>
                </div>
              </div>
              {bag.repair ? (
                <div className="bag-problem bag-repair" role="status">
                  <span className="bag-problem-text">{repairStatus(bag.repair)}</span>
                  <span className="bag-repair-meter" aria-hidden="true">
                    <span style={{ width: `${repairPercent(bag.repair)}%` }} />
                  </span>
                  {editable && (
                    <button type="button" className="button bag-small" title="Stop repairing it: nothing is written" onClick={rosbags.cancelRepair}>
                      Cancel
                    </button>
                  )}
                </div>
              ) : (
                bag.problem && (
                  <div className="bag-problem">
                    <span className="bag-problem-text">{bag.problem}</span>
                    {bag.repairable && editable && (
                      <button
                        type="button"
                        className="button bag-small"
                        disabled={blocked || repairing}
                        title={repairing ? 'Another bag is being repaired: one at a time' : 'Write its metadata.yaml from its files, for ros2 bag to play it'}
                        onClick={() => void rosbags.repair(bag)}
                      >
                        <WrenchIcon width={12} height={12} /> Repair
                      </button>
                    )}
                  </div>
                )
              )}
              {open && <BagDetails bag={bag} />}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="bag">
      <div className="bag-toolbar" role="toolbar" aria-label="Rosbags">
        <button type="button" className="bag-folder" title={`${path}: choose another folder`} onClick={() => setBrowsing(true)}>
          <FolderIcon width={14} height={14} />
          <span className="bag-folder-text">{folder}</span>
        </button>
        <label className="bag-search bag-filter">
          <SearchIcon width={13} height={13} />
          <input
            type="search"
            value={filter}
            placeholder="Filter…"
            aria-label="Only the bags whose name or topics contain"
            title="Only the bags whose name, or one of whose topics, contains any of these, separated by ;"
            spellCheck={false}
            onChange={(e) => rosbags.setFilter(e.target.value)}
          />
        </label>
        {editable && (
          <button type="button" className="button bag-record-button" title="Record a rosbag (ros2 bag record)" onClick={() => setRecordDialog(true)}>
            <RecordIcon width={14} height={14} />
            Record
          </button>
        )}
      </div>
      {recordings.length > 0 && (
        <ul className="bag-recordings" aria-label="Recordings">
          {recordings.map((recording) => {
            const { what, figures } = rosbags.recordingTexts(recording);
            return (
              <li key={recording.path} className="bag-recording">
                <span className="bag-rec-dot" aria-hidden="true" />
                <span className="bag-recording-text" title={`${recording.path}\n${optionsSummary(recording.options, capabilities?.defaultStorage ?? FALLBACK_CAPABILITIES.defaultStorage)}`}>
                  <strong>{baseName(recording.path)}</strong>
                  <span className="bag-meta">{what}</span>
                </span>
                <span className="bag-recording-figures">{figures}</span>
                {editable && (
                  <button
                    type="button"
                    className="button bag-small danger"
                    disabled={rosbags.isBusy(recording.path)}
                    title="Stop recording, completing the bag"
                    onClick={() => void rosbags.stopRecording(recording.path)}
                  >
                    <StopIcon width={11} height={11} /> Stop
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {playback && <PlaybackBar playback={playback} now={now} editable={editable} />}
      <div className="bag-main">{content}</div>
      <div className={`bag-status ${status.tone}`} title={status.text}>
        <span className="bag-status-text">{status.text}</span>
      </div>
      {recordDialog && (
        <RecordDialog
          folder={path}
          topics={rosbags.defaultTopics}
          capabilities={capabilities}
          onClose={() => setRecordDialog(false)}
        />
      )}
      {playDialog && <PlayDialog bag={playDialog} last={rosbags.lastPlayback} onClose={() => setPlayDialog(null)} />}
      {browsing && (
        <FileBrowser
          kind="folder"
          start={path}
          onChoose={(chosen) => {
            setBrowsing(false);
            rosbags.setFolder(chosen);
            setExpanded(null);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
      {menu && <ContextMenu x={Math.max(4, menu.x)} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

export const rosbagsWidget = defineWidget<RosbagsConfig>({ ...base, component: RosbagsWidget });
