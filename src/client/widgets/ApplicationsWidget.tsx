// The robot's applications, its systemd services (e.g. myrobot-*): their
// state, buttons to start, stop and restart them, and their output (their
// journal), shown like a button's. Of the system's service manager and the
// user's.

import { useEffect, useRef, useState } from 'react';

import type { ServiceInfo } from '../../shared/protocol.ts';
import { useDialogs } from '../dialogs.tsx';
import { PlayIcon, RefreshIcon, StopIcon, TerminalIcon } from '../icons.tsx';
import { applications, useApplications, useServiceOutput, type ApplicationsConfig } from './applications.ts';
import { defineWidget, type WidgetProps } from './types.ts';

function ServiceOutput({ service }: { service: ServiceInfo }) {
  const text = useServiceOutput(service);
  const outputRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const output = outputRef.current;
    if (output) {
      output.scrollTop = output.scrollHeight;
    }
  }, [text]);
  return (
    <pre ref={outputRef} className="command-output service-output">
      {text || 'No output yet'}
    </pre>
  );
}

function ApplicationsWidget({ config }: WidgetProps<ApplicationsConfig>) {
  const { services, problem, act } = useApplications(config, useDialogs().confirm);
  // Units whose output is shown
  const [open, setOpen] = useState<Set<string>>(new Set());
  if (problem) {
    return <div className={`widget-message${problem.error ? ' error' : ''}`}>{problem.text}</div>;
  }
  return (
    <ul className="services">
      {services.map(({ id, service, name, tags, state, running, busy }) => {
        const shown = open.has(id);
        return (
          <li key={id} className="service">
            <div className="service-row">
              <span className={`service-dot ${state.tone}`} aria-hidden="true" />
              <div className="service-text" title={`${service.unit}: ${service.description}`}>
                <span className="service-name">
                  {name}
                  {tags.map((tag) => (
                    <span key={tag} className="service-tag">
                      {tag}
                    </span>
                  ))}
                </span>
                <span className={`service-state ${state.tone}`}>{state.text}</span>
              </div>
              <div className="service-actions">
                {running ? (
                  <>
                    <button
                      type="button"
                      className="service-button"
                      title="Restart"
                      aria-label={`Restart ${service.unit}`}
                      disabled={busy}
                      onClick={() => act(service, 'restart')}
                    >
                      <RefreshIcon width={16} height={16} />
                    </button>
                    <button
                      type="button"
                      className="service-button stop"
                      title="Stop"
                      aria-label={`Stop ${service.unit}`}
                      disabled={busy}
                      onClick={() => act(service, 'stop')}
                    >
                      <StopIcon width={16} height={16} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="service-button start"
                    title="Start"
                    aria-label={`Start ${service.unit}`}
                    disabled={busy || service.load === 'not-found'}
                    onClick={() => act(service, 'start')}
                  >
                    <PlayIcon width={16} height={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="service-button"
                  title={shown ? 'Hide the output' : 'Show the output'}
                  aria-label={`Output of ${service.unit}`}
                  aria-pressed={shown}
                  onClick={() =>
                    setOpen((current) => {
                      const next = new Set(current);
                      if (!next.delete(id)) {
                        next.add(id);
                      }
                      return next;
                    })
                  }
                >
                  <TerminalIcon width={16} height={16} />
                </button>
              </div>
            </div>
            {shown && <ServiceOutput service={service} />}
          </li>
        );
      })}
    </ul>
  );
}

export const applicationsWidget = defineWidget<ApplicationsConfig>({ ...applications, component: ApplicationsWidget });
