// Arm Teleop (arm_teleop.ts), drawn by the page

import { useRef, type PointerEvent } from 'react';

import type { ArmJointState } from '../../shared/protocol.ts';
import { positionText, rangePlace } from './arm.ts';
import { armTeleop, useArmTeleop, type ArmJoint, type ArmTeleopConfig } from './arm_teleop.ts';
import { Joystick } from './Joystick.tsx';
import { useJoystick, type JoystickProps } from './joystick.ts';
import { defineWidget, type WidgetProps } from './types.ts';

// Of the slider's width, from the centre
const KNOB_TRAVEL = 46;

// A slider that springs back to the centre
function JogSlider(props: Omit<JoystickProps, 'axes'>) {
  const ref = useRef<HTMLDivElement>(null);
  const { knob, active, grab, move, release } = useJoystick({ ...props, axes: 'x' });
  const offset = (event: PointerEvent) => {
    const { left, width } = ref.current!.getBoundingClientRect();
    return { x: ((event.clientX - left) / width) * 2 - 1, y: 0 };
  };
  const letGo = (event: PointerEvent) => release(event.pointerId);
  return (
    <div
      ref={ref}
      className={`jog-slider${active ? ' active' : ''}${props.disabled ? ' disabled' : ''}`}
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
      <div className="jog-slider-track" />
      <div className="jog-slider-knob" style={{ left: `${50 + knob.x * KNOB_TRAVEL}%` }} />
    </div>
  );
}

function RangeBar({ joint }: { joint: ArmJointState }) {
  const place = rangePlace(joint);
  if (!place) {
    return <div className="arm-range empty" />;
  }
  return (
    <div className="arm-range" title={place.title}>
      {place.zero !== null && <div className="arm-range-zero" style={{ left: `${place.zero}%` }} />}
      <div className="arm-range-position" style={{ left: `${place.position}%` }} />
    </div>
  );
}

function JointRow({ joint, name, refusal, disabled, onMove }: ArmJoint) {
  return (
    <div className={`arm-joint${joint.drivable ? '' : ' undriven'}`} title={refusal}>
      <span className="arm-joint-name" title={refusal || joint.name}>
        {name}
      </span>
      <JogSlider label={joint.name} disabled={disabled} onMove={onMove} />
      <div className="arm-joint-readout">
        <span className={joint.located ? '' : 'relative'}>
          {joint.position === null ? '–' : positionText(joint.position, joint)}
        </span>
        <RangeBar joint={joint} />
      </div>
    </div>
  );
}

function ArmTeleopWidget({ config, editing }: WidgetProps<ArmTeleopConfig>) {
  const { calibrating, pads, joints, empty, status } = useArmTeleop(config, editing);
  return (
    <div className="arm-teleop">
      {calibrating && <div className="arm-banner">Calibrating: the joints' limits are lifted</div>}
      {pads.length > 0 && (
        <div className="teleop-pads two arm-pads">
          {pads.map((pad) => (
            <Joystick key={pad.label} {...pad} />
          ))}
        </div>
      )}
      {joints.length > 0 && (
        <div className={`arm-joints${pads.length > 0 ? ' compact' : ''}`}>
          {joints.map((each) => (
            <JointRow key={each.joint.name} {...each} />
          ))}
        </div>
      )}
      {empty && <div className="widget-message">No joints in {config.controllers}</div>}
      <div className={`arm-status ${status.tone}`} title={status.text}>
        {status.text}
      </div>
    </div>
  );
}

export const armTeleopWidget = defineWidget<ArmTeleopConfig>({ ...armTeleop, component: ArmTeleopWidget });
