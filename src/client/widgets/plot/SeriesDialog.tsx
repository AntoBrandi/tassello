// The plot's series, chosen: a topic of the graph, then fields among those
// of its latest message that are numbers (a joint's named), or typed; each
// series' label. Those plotted are listed under the fields, which do not
// move as they are added.

import { useId } from 'react';

import { Modal } from '../../dialogs.tsx';
import { CheckIcon, CloseIcon, PlusIcon, SearchIcon } from '../../icons.tsx';
import { LIST_ITEMS, SHOWN_FIELDS, useSeriesChoice } from './choice.ts';
import { fieldLabel, MAX_SERIES, seriesName, seriesPath, valueText, type Series } from './model.ts';

export function SeriesDialog({
  series,
  onChange,
  onClose,
}: {
  series: Series[];
  onChange: (series: Series[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  const choice = useSeriesChoice(series, onChange);
  const { topicText, topics, topic, known, waiting, filter, matching, cut, plotted, full, typed } = choice;
  return (
    <Modal title="Plot series" onClose={onClose} resizable>
      <div className="modal-body plot-dialog">
        <section className="field plot-adding">
          <label className="field-label" htmlFor={`${id}-topic`}>
            Add from the topic
          </label>
          <input
            id={`${id}-topic`}
            className="plot-mono"
            list={`${id}-topics`}
            value={topicText}
            placeholder="/odom"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => choice.setTopicText(e.target.value)}
          />
          <datalist id={`${id}-topics`}>
            {topics.map((t) => (
              <option key={t.name} value={t.name} label={t.types.join(', ')} />
            ))}
          </datalist>
          {known && <span className="field-help plot-mono">{known.types.join(', ')}</span>}
          {waiting ? (
            <p className="field-help">{waiting}</p>
          ) : (
            <>
              <label className="bag-search">
                <SearchIcon width={13} height={13} />
                <input
                  type="search"
                  value={filter}
                  placeholder="Filter…"
                  aria-label="Only the fields containing"
                  spellCheck={false}
                  onChange={(e) => choice.setFilter(e.target.value)}
                />
              </label>
              <ul className="plot-fields" aria-label={`Fields of ${topic}`}>
                {matching.slice(0, SHOWN_FIELDS).map((f) => {
                  const on = plotted.has(seriesPath(topic, f.field));
                  return (
                    <li key={f.field}>
                      <button
                        type="button"
                        className="plot-field"
                        aria-pressed={on}
                        disabled={!on && full}
                        title={on ? 'Remove from the plot' : full ? `${MAX_SERIES} series at most` : 'Plot it'}
                        onClick={() => choice.toggle(f.field, fieldLabel(f))}
                      >
                        <span className="plot-field-mark" aria-hidden="true">
                          {on ? <CheckIcon width={13} height={13} /> : <PlusIcon width={13} height={13} />}
                        </span>
                        <code>{f.field}</code>
                        {f.name && <span className="plot-field-name">{f.name}</span>}
                        <span className="plot-field-value">{valueText(f.value)}</span>
                      </button>
                    </li>
                  );
                })}
                {matching.length === 0 && <li className="bag-muted">No field contains “{filter.trim()}”.</li>}
                {matching.length > SHOWN_FIELDS && (
                  <li className="bag-muted">
                    And {matching.length - SHOWN_FIELDS} more: filter them.
                  </li>
                )}
              </ul>
              {cut && <p className="field-help">Lists are cut to their first {LIST_ITEMS} items: type further ones below.</p>}
            </>
          )}
          {topic && (
            <form
              className="bag-topic-tools"
              onSubmit={(event) => {
                event.preventDefault();
                choice.addTyped();
              }}
            >
              <input
                className="bag-typed"
                value={typed}
                placeholder="Or a field: twist.twist.linear.x"
                aria-label={`A field of ${topic}`}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => choice.setTyped(e.target.value)}
              />
              <button type="submit" className="button" disabled={!typed.trim() || full}>
                Add
              </button>
            </form>
          )}
          {full && <p className="field-help">{MAX_SERIES} series at most: remove one to add another.</p>}
        </section>

        <section className="field">
          <span className="field-label">
            Plotted <span className="plot-count">{series.length} of {MAX_SERIES}</span>
          </span>
          {series.length === 0 ? (
            <p className="field-help">None yet: choose fields above.</p>
          ) : (
            <ul className="plot-series-list">
              {series.map((s, index) => (
                <li key={s.path}>
                  <span className="plot-key" style={{ background: `var(--plot-${index + 1})` }} aria-hidden="true" />
                  <input
                    key={s.label}
                    defaultValue={s.label}
                    placeholder={s.path}
                    aria-label={`Label of ${s.path}`}
                    title={`Its label, else ${s.path}`}
                    onBlur={(e) => choice.relabel(s.path, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                  {s.label && <code title={s.path}>{s.path}</code>}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove ${seriesName(s)}`}
                    title="Remove"
                    onClick={() => choice.remove(s.path)}
                  >
                    <CloseIcon width={15} height={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="modal-actions">
          <button type="button" className="button primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
