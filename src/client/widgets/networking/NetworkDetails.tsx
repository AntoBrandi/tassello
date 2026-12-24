// What is selected in the Networking widget (see details.ts), beside or under
// its list

import { CloseIcon } from '../../icons.tsx';
import type { DetailsButton, NetworkDetails, NetworkFact } from './details.ts';
import { kindIcon } from './icons.ts';
import { Dot, SignalIcon } from './parts.tsx';

function Facts({ facts }: { facts: NetworkFact[] }) {
  return (
    <dl className="net-facts">
      {facts.map(({ label, lines, note, mono, tone, title }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd title={title}>
            {tone && (
              <>
                <Dot tone={tone} />{' '}
              </>
            )}
            {lines.length === 0 && <span className="net-muted">None</span>}
            {lines.length === 1 && !note ? (
              <span className={mono ? 'net-mono' : undefined}>{lines[0]}</span>
            ) : (
              lines.map((line) => (
                <span key={line} className={`net-fact-line${mono ? ' net-mono' : ''}`}>
                  {line}
                </span>
              ))
            )}
            {note && <span className="net-fact-line net-muted">{note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ActionButton({ label, kind, blocked, run }: DetailsButton) {
  return (
    <button
      type="button"
      className={`button${kind === 'plain' ? '' : ` ${kind}`}`}
      disabled={blocked !== null}
      title={blocked ?? undefined}
      onClick={run}
    >
      {label}
    </button>
  );
}

export function Details({ details, onClose }: { details: NetworkDetails; onClose: () => void }) {
  const { name, signal, saved, choices, buttons } = details;
  const Icon = kindIcon(details.kind);
  return (
    <section className="net-details" aria-label={`${name}: details`}>
      <header className="net-details-header">
        <span className="net-details-icon">
          {signal !== null ? <SignalIcon signal={signal} size={16} /> : <Icon width={16} height={16} />}
        </span>
        <strong className="net-details-name" title={name}>
          {name}
        </strong>
        <span className="net-spacer" />
        <button type="button" className="overlay-button" title="Close (Esc)" aria-label="Close" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="net-details-body">
        {details.error && <p className="net-error">{details.error}</p>}
        {details.note && <p className="net-muted">{details.note}</p>}
        <Facts facts={details.facts} />
        {saved && (
          <>
            <h3>{saved.title}</h3>
            <Facts facts={saved.facts} />
          </>
        )}
        {choices.length > 0 && (
          <>
            <h3>Connect with</h3>
            <ul className="net-choices">
              {choices.map(({ connection, button }) => {
                const ChoiceIcon = kindIcon(connection.kind);
                return (
                  <li key={connection.uuid}>
                    <ChoiceIcon width={15} height={15} />
                    <span className="net-choice-name">{connection.name}</span>
                    <ActionButton {...button} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {buttons.length > 0 && (
        <footer className="net-details-actions">
          {buttons.map((button) => (
            <ActionButton key={button.label} {...button} />
          ))}
        </footer>
      )}
    </section>
  );
}
