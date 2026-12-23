// A touch/mouse pad (joystick.ts)

import { useRef, type PointerEvent } from 'react';

import { TRAVEL, useJoystick, type JoystickProps } from './joystick.ts';

export type { JoystickProps } from './joystick.ts';

export function Joystick(props: JoystickProps) {
  const { axes, disabled, label } = props;
  const ref = useRef<HTMLDivElement>(null);
  const { knob, active, grab, move, release } = useJoystick(props);

  const offset = (event: PointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const travel = rect.width * TRAVEL;
    return {
      x: (event.clientX - (rect.left + rect.width / 2)) / travel,
      y: -(event.clientY - (rect.top + rect.height / 2)) / travel,
    };
  };
  const letGo = (event: PointerEvent) => release(event.pointerId);

  return (
    <div className="joystick-slot">
      <div
        ref={ref}
        className={`joystick${axes === 'x' ? ' horizontal' : axes === 'y' ? ' vertical' : ''}${active ? ' active' : ''}${disabled ? ' disabled' : ''}`}
        onPointerDown={(event) => {
          if (event.button === 0 && grab(event.pointerId, offset(event))) {
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }}
        onPointerMove={(event) => move(event.pointerId, offset(event))}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onLostPointerCapture={letGo}
      >
        <div className="joystick-track" />
        <div
          className="joystick-knob"
          style={{
            left: `${50 + knob.x * TRAVEL * 100}%`,
            top: `${50 - knob.y * TRAVEL * 100}%`,
          }}
        />
      </div>
      <span className="joystick-label">{label}</span>
    </div>
  );
}
