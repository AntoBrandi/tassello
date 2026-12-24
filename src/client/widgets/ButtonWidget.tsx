// Runs a bash command on the robot, as the server's user, in its environment
// (the sourced workspace). The button takes its running colour until the
// command finishes, on every page showing it; pressing it again stops it.

import { useEffect, useRef } from 'react';

import { useDialogs } from '../dialogs.tsx';
import { notify } from '../notifications.tsx';
import { button, textColorOn, useCommandButton, type ButtonConfig } from './button.ts';
import { defineWidget, type WidgetProps } from './types.ts';

function ButtonWidget(props: WidgetProps<ButtonConfig>) {
  const { config, editing } = props;
  const dialogs = useDialogs();
  const { label, busy, status, output, press } = useCommandButton(
    props,
    ({ command, message, ...question }) =>
      dialogs.confirm({ ...question, message: command === undefined ? message : <pre className="dialog-command">{command}</pre> }),
    (problem) => notify(problem, 'error'),
  );
  const outputRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output]);

  const background = busy ? config.runningColor : config.color;
  return (
    <div className={`command-button${config.showOutput ? ' with-output' : ''}`}>
      <button
        type="button"
        className={`command-button-face${busy ? ' busy' : ''}`}
        style={{ backgroundColor: background, color: textColorOn(background) }}
        onClick={press}
        title={config.command}
        tabIndex={editing ? -1 : 0}
      >
        <span className="command-button-label">{label}</span>
        {status && (
          <span className={`command-button-status ${status.ok === null ? '' : status.ok ? 'ok' : 'failed'}`}>{status.text}</span>
        )}
      </button>
      {config.showOutput && (
        <pre ref={outputRef} className="command-output">
          {output || (busy ? '' : 'No output yet')}
        </pre>
      )}
    </div>
  );
}

export const buttonWidget = defineWidget<ButtonConfig>({ ...button, component: ButtonWidget });
