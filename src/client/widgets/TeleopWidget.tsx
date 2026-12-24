// The Teleop widget (teleop.ts): its pads, on the page

import { RailIcon } from '../icons.tsx';
import { Joystick } from './Joystick.tsx';
import { teleop, useTeleop, type TeleopConfig } from './teleop.ts';
import { defineWidget, type WidgetProps } from './types.ts';

function TeleopWidget({ config, editing }: WidgetProps<TeleopConfig>) {
  const { pads, rail, railTitle, toggleRail, readout } = useTeleop(config, editing);
  return (
    <div className="teleop">
      <button
        type="button"
        className="overlay-button teleop-rail"
        aria-pressed={rail}
        title={railTitle}
        aria-label="On rails"
        disabled={editing}
        onClick={toggleRail}
      >
        <RailIcon width={17} height={17} />
      </button>
      <div className={`teleop-pads${pads.length > 1 ? ' two' : ''}`}>
        {pads.map(({ key, ...pad }) => (
          <Joystick key={key} {...pad} />
        ))}
      </div>
      <div className="teleop-readout">
        {readout ? (
          <>
            {readout.map((text) => (
              <span key={text[0]}>{text}</span>
            ))}
            <span className="teleop-topic">{config.topic}</span>
          </>
        ) : (
          <span className="offline">Disconnected</span>
        )}
      </div>
    </div>
  );
}

export const teleopWidget = defineWidget<TeleopConfig>({ ...teleop, component: TeleopWidget });
