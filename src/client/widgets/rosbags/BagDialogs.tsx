// The Rosbags widget's dialogs: a recording to start (ros2 bag record), its
// topics chosen among the graph's, with its options; and a bag to play (ros2
// bag play), with its own.

import { useId, type FormEvent } from 'react';

import { Modal } from '../../dialogs.tsx';
import { SearchIcon } from '../../icons.tsx';
import { PLAY_HINT, usePlayForm, useRecordForm, type PlayFormProps, type RecordFormProps } from './forms.ts';
import { elapsed, formatDuration, optionsSummary } from './model.ts';
import { BagPathField, RecordOptionsFields } from './parts.tsx';

function submitting(start: () => Promise<void>) {
  return (event: FormEvent) => {
    event.preventDefault();
    void start();
  };
}

export function RecordDialog(props: RecordFormProps) {
  const id = useId();
  const { capabilities, onClose } = props;
  const form = useRecordForm(props);
  const { path, all, chosen, toggle, filter, rows, typed, regex, exclude, options, known, starting, error } = form;

  return (
    <Modal title="Record a rosbag" onClose={onClose} wide resizable>
      <form className="modal-body bag-dialog" onSubmit={submitting(form.start)}>
        <BagPathField path={path} onChange={form.setPath} />

        <div className={`field${all ? '' : ' bag-choosing'}`}>
          <span className="field-label">Topics</span>
          <div className="bag-segments" role="radiogroup" aria-label="Topics">
            <label>
              <input type="radio" name={`${id}-what`} checked={!all} onChange={() => form.setAll(false)} />
              Those chosen
            </label>
            <label>
              <input type="radio" name={`${id}-what`} checked={all} onChange={() => form.setAll(true)} />
              All of them
            </label>
          </div>
          {!all && (
            <>
              <div className="bag-topic-tools">
                <label className="bag-search">
                  <SearchIcon width={13} height={13} />
                  <input type="search" value={filter} placeholder="Filter…" aria-label="Only the topics containing" spellCheck={false} onChange={(e) => form.setFilter(e.target.value)} />
                </label>
                <button type="button" className="link-button" onClick={form.chooseShown}>
                  All shown
                </button>
                <button type="button" className="link-button" onClick={form.chooseNone}>
                  None
                </button>
              </div>
              <ul className="bag-topic-list" aria-label="Topics to record">
                {rows.map((row) => (
                  <li key={row.name}>
                    <label className="bag-topic">
                      <input type="checkbox" checked={chosen.has(row.name)} onChange={(e) => toggle(row.name, e.target.checked)} />
                      <span className="bag-topic-name">{row.name}</span>
                      <span className="bag-topic-type" title={row.type}>
                        {row.note}
                      </span>
                    </label>
                  </li>
                ))}
                {rows.length === 0 && <li className="bag-muted">{form.noRows}</li>}
              </ul>
              <div className="bag-topic-tools">
                <input
                  className="bag-typed"
                  value={typed}
                  placeholder="/a_topic_not_published_yet"
                  aria-label="Another topic"
                  spellCheck={false}
                  onChange={(e) => form.setTyped(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      form.addTyped();
                    }
                  }}
                />
                <button type="button" className="button" disabled={!typed.trim()} onClick={form.addTyped}>
                  Add
                </button>
                <span className="field-help">{chosen.size} chosen</span>
              </div>
            </>
          )}
        </div>

        <div className="bag-regexes">
          {!all && (
            <label className="field">
              <span className="field-label">Also those matching</span>
              <input value={regex} placeholder="^/camera/.*/compressed$" spellCheck={false} onChange={(e) => form.setRegex(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span className="field-label">But not those matching</span>
            <input value={exclude} placeholder="/image_raw$" spellCheck={false} onChange={(e) => form.setExclude(e.target.value)} />
          </label>
        </div>

        <details className="bag-advanced">
          <summary>
            Advanced <span className="bag-advanced-summary">{optionsSummary(options, known.defaultStorage)}</span>
          </summary>
          <RecordOptionsFields options={options} capabilities={capabilities} onChange={form.setOptions} />
        </details>

        {error && <p className="field-help error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!form.ready}>
            {starting ? 'Starting…' : 'Record'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PlayDialog(props: PlayFormProps) {
  const id = useId();
  const { bag, onClose } = props;
  const form = usePlayForm(props);
  const { duration, rate, loop, offset, clock, paused, chosen, rows, starting, error } = form;

  return (
    <Modal title={`Play ${bag.name}`} onClose={onClose} wide>
      <form className="modal-body bag-dialog" onSubmit={submitting(form.start)}>
        <p className="dialog-message">{PLAY_HINT}</p>
        <div className="bag-options">
          <label className="bag-option-label" htmlFor={`${id}-rate`}>
            Rate
          </label>
          <div className="bag-option">
            <select id={`${id}-rate`} value={rate} onChange={(e) => form.setRate(Number(e.target.value))}>
              {form.rates.map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
            <label className="bag-check">
              <input type="checkbox" checked={loop} onChange={(e) => form.setLoop(e.target.checked)} />
              Loop
            </label>
          </div>
          {duration > 0 && (
            <>
              <label className="bag-option-label" htmlFor={`${id}-offset`}>
                From
              </label>
              <div className="bag-option">
                <input
                  id={`${id}-offset`}
                  type="range"
                  className="bag-offset"
                  min={0}
                  max={duration}
                  step={Math.max(1, duration / 1000)}
                  value={offset}
                  onChange={(e) => form.setOffset(Number(e.target.value))}
                />
                <span className="bag-offset-time">
                  {elapsed(offset)} / {formatDuration(duration)}
                </span>
              </div>
            </>
          )}
          <span className="bag-option-label">Also</span>
          <div className="bag-option bag-checks">
            <label title="Nodes using sim time follow the bag’s clock">
              <input type="checkbox" checked={clock} onChange={(e) => form.setClock(e.target.checked)} />
              Publish /clock
            </label>
            <label>
              <input type="checkbox" checked={paused} onChange={(e) => form.setPaused(e.target.checked)} />
              Start paused
            </label>
          </div>
        </div>
        {rows.length > 0 && (
          <div className="field">
            <div className="bag-topic-tools">
              <span className="field-label">Topics</span>
              <button type="button" className="link-button" onClick={form.chooseAll}>
                All
              </button>
              <button type="button" className="link-button" onClick={form.chooseNone}>
                None
              </button>
            </div>
            <ul className="bag-topic-list" aria-label="Topics to play">
              {rows.map((topic) => (
                <li key={topic.name}>
                  <label className="bag-topic">
                    <input type="checkbox" checked={chosen.has(topic.name)} onChange={(e) => form.toggle(topic.name, e.target.checked)} />
                    <span className="bag-topic-name">{topic.name}</span>
                    <span className="bag-topic-type" title={topic.type}>
                      {topic.note}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && <p className="field-help error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!form.ready}>
            {starting ? 'Opening…' : 'Play'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
