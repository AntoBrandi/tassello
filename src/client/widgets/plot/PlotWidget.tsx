// The plot on a page: its legend, tools and chart

import { useState } from 'react';

import { DownloadIcon, PauseIcon, PlayIcon, PlusIcon, SlidersIcon } from '../../icons.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { seriesText } from './model.ts';
import { plot as base, usePlot, type PlotConfig } from './plot.ts';
import { PlotChart } from './PlotChart.tsx';
import { SeriesDialog } from './SeriesDialog.tsx';

function PlotWidget({ config, editing, updateConfig }: WidgetProps<PlotConfig>) {
  const plot = usePlot(config);
  const { series, legend, notes } = plot;
  const [choosing, setChoosing] = useState(false);
  return (
    <div className="plot">
      {series.length === 0 ? (
        <div className="widget-message plot-empty">
          <p>Numbers of any topic over time: odometry, a battery’s voltage, joints’ efforts.</p>
          <button type="button" className="button" disabled={editing} onClick={() => setChoosing(true)}>
            <PlusIcon width={16} height={16} />
            Add series
          </button>
          {editing && <p>Or list them in its properties.</p>}
        </div>
      ) : (
        <>
          <div className="plot-head">
            <div className="plot-legend">
              {legend.map(({ path, name, color, on, value }) => (
                <button
                  key={path}
                  type="button"
                  className="plot-legend-item"
                  aria-pressed={on}
                  title={`${path}: ${on ? 'hide' : 'show'} it`}
                  onClick={() => plot.toggle(path)}
                >
                  <span className="plot-key" style={{ background: `var(${color})` }} aria-hidden="true" />
                  <span className="plot-legend-name">{name}</span>
                  <strong>{value}</strong>
                </button>
              ))}
            </div>
            <div className="plot-tools">
              {plot.view.live ? (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Pause"
                  title="Pause (Space)"
                  disabled={editing}
                  onClick={plot.pause}
                >
                  <PauseIcon width={16} height={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="button plot-live"
                  title="Go on live (double click)"
                  disabled={editing}
                  onClick={plot.goLive}
                >
                  <PlayIcon width={13} height={13} />
                  Live
                </button>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label="Export as CSV"
                title="Export what is shown as CSV"
                disabled={editing || !plot.sampled}
                onClick={plot.exportCsv}
              >
                <DownloadIcon width={16} height={16} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Series"
                title="Series"
                disabled={editing}
                onClick={() => setChoosing(true)}
              >
                <SlidersIcon width={16} height={16} />
              </button>
            </div>
          </div>
          {notes.length > 0 && (
            <ul className="plot-notes">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <PlotChart {...plot.chart} disabled={editing} />
        </>
      )}
      {series.length === 0 && notes.length > 0 && (
        <ul className="plot-notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {choosing && <SeriesDialog series={series} onChange={(next) => updateConfig({ series: seriesText(next) })} onClose={() => setChoosing(false)} />}
    </div>
  );
}

export const plotWidget = defineWidget<PlotConfig>({ ...base, component: PlotWidget });
