// What a panel's widgets reach, for administrators to choose: on a hub
// (tassello --hub), a robot (this server, one of the hub's, or one chosen when
// viewing among some), and a ROS domain on it (its own, or another, on which
// its server then keeps a node of its own for the panel's pages, see
// src/server/domains.ts), e.g. a domain on which bags play apart from the
// robot's own topics.

import { useMemo, useState, type FormEvent } from 'react';

import { isDomainId, MAX_DOMAIN_ID, type Panel } from '../shared/panel.ts';
import { ALL_ROBOTS, LOCAL_ROBOT, resolveSelection, selectionLabel, type RobotInfo } from '../shared/robots.ts';
import { Modal } from './dialogs.tsx';
import { RobotsInput } from './editor/PropertiesPanel.tsx';
import { localRobot, robotName } from './robots.ts';

type RobotMode = 'local' | 'robot' | 'picked';

export interface PanelTargetChange {
  robot?: string;
  robotPicker?: string[];
  domainId?: number;
  // Robots the panel names that the hub does not have, by what replaces them
  remap: Record<string, string>;
}

// Its robot and domain in words, for the panel's menu
export function targetLabel(panel: Pick<Panel, 'robot' | 'robotPicker' | 'domainId'>, robots: RobotInfo[], hub: boolean, serverDomainId: number | null): string {
  const domain = panel.domainId === undefined ? null : `domain ${panel.domainId}`;
  if (!hub) {
    return `ROS domain: ${domain ? String(panel.domainId) : serverDomainId === null ? 'the server’s' : `the server’s (${serverDomainId})`}`;
  }
  const robot = panel.robotPicker
    ? `chosen among ${selectionLabel(panel.robotPicker, robots)}`
    : panel.robot === undefined
      ? 'this server'
      : robotName(panel.robot, robots);
  return `Robot: ${robot}${domain ? `, ${domain}` : ''}`;
}

// The robots the panel and its widgets name that the hub does not have
export function unknownRobots(panel: Panel, robots: RobotInfo[]): string[] {
  const known = new Set([LOCAL_ROBOT, ...robots.map((robot) => robot.id)]);
  const named = [
    panel.robot,
    ...(panel.robotPicker ?? []).filter((item) => item !== ALL_ROBOTS && !item.startsWith('#')),
    ...panel.widgets.map((widget) => widget.robot),
    ...(panel.statusBar ?? []).map((widget) => widget.robot),
  ];
  return [...new Set(named.filter((id): id is string => id !== undefined && !known.has(id)))];
}

export function PanelRobotDialog({
  panel,
  robots,
  hub,
  serverDomainId,
  onChange,
  onClose,
}: {
  panel: Panel;
  robots: RobotInfo[];
  // Robots are a hub's: without, the domain only
  hub: boolean;
  serverDomainId: number | null;
  onChange: (change: PanelTargetChange) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<RobotMode>(
    panel.robotPicker ? 'picked' : panel.robot === undefined || panel.robot === LOCAL_ROBOT ? 'local' : 'robot',
  );
  const [robot, setRobot] = useState(panel.robotPicker ? '' : (panel.robot ?? robots[0]?.id ?? ''));
  const [picker, setPicker] = useState<string[]>(panel.robotPicker ?? [ALL_ROBOTS]);
  const [first, setFirst] = useState(panel.robotPicker ? (panel.robot ?? '') : '');
  const [ownDomain, setOwnDomain] = useState(panel.domainId !== undefined);
  const [text, setText] = useState(String(panel.domainId ?? serverDomainId ?? 0));
  const unknown = useMemo(() => unknownRobots(panel, robots), [panel, robots]);
  const [remap, setRemap] = useState<Record<string, string>>({});
  // This server too, if the picker offers it
  const offered = resolveSelection(picker, robots, localRobot());
  const value = Number(text);
  const validDomain = !ownDomain || (text.trim() !== '' && isDomainId(value));
  const valid = validDomain && (mode !== 'robot' || robot !== '') && (mode !== 'picked' || picker.length > 0);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    onChange({
      ...(mode === 'robot' && { robot }),
      ...(mode === 'picked' && { robotPicker: picker, ...(first && { robot: first }) }),
      ...(ownDomain && { domainId: value }),
      remap: Object.fromEntries(Object.entries(remap).filter(([, to]) => to)),
    });
    onClose();
  };

  const onRobot = mode !== 'local';
  return (
    <Modal title={`${hub ? 'Robot and ROS domain' : 'ROS domain'} of “${panel.name}”`} onClose={onClose}>
      <form className="modal-body" onSubmit={submit}>
        {hub && (
          <fieldset className="visibility-choices">
            <legend className="field-label">Its widgets reach</legend>
            <label className="visibility-choice">
              <input type="radio" name="robot" checked={mode === 'local'} onChange={() => setMode('local')} />
              <span>
                <strong>This server</strong>
                <span className="field-help">The robot Tassello runs on, or this hub’s own ROS graph</span>
              </span>
            </label>
            <label className="visibility-choice">
              <input type="radio" name="robot" checked={mode === 'robot'} onChange={() => setMode('robot')} disabled={robots.length === 0} />
              <span>
                <strong>A robot</strong>
                <span className="field-help">
                  {robots.length === 0 ? 'None yet: add robots in the account menu, Robots…' : 'One of the hub’s robots, always'}
                </span>
              </span>
            </label>
            {mode === 'robot' && (
              <select aria-label="Robot" value={robot} onChange={(e) => setRobot(e.target.value)}>
                {robot === '' && <option value="">Choose…</option>}
                {robots.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
            <label className="visibility-choice">
              <input type="radio" name="robot" checked={mode === 'picked'} onChange={() => setMode('picked')} />
              <span>
                <strong>Chosen when viewing</strong>
                <span className="field-help">
                  One panel for several robots: the top bar chooses which, the URL keeps it (#/{panel.id}@robot)
                </span>
              </span>
            </label>
            {mode === 'picked' && (
              <div className="picker-fields">
                <span className="field-label">Among</span>
                <RobotsInput value={picker} onChange={setPicker} />
                <label className="field">
                  <span className="field-label">Shown first</span>
                  <select value={first} onChange={(e) => setFirst(e.target.value)}>
                    <option value="">None: chosen in the top bar</option>
                    {offered.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </fieldset>
        )}
        <fieldset className="visibility-choices">
          <legend className="field-label">On the ROS domain</legend>
          <label className="visibility-choice">
            <input type="radio" name="domain" checked={!ownDomain} onChange={() => setOwnDomain(false)} />
            <span>
              <strong>
                {onRobot ? 'The robot’s own' : `The server’s domain${serverDomainId === null ? '' : `: ${serverDomainId}`}`}
              </strong>
              <span className="field-help">The ROS_DOMAIN_ID its Tassello was started with</span>
            </span>
          </label>
          <label className="visibility-choice">
            <input type="radio" name="domain" checked={ownDomain} onChange={() => setOwnDomain(true)} />
            <span>
              <strong>Another domain</strong>
              <span className="field-help">
                {onRobot ? 'Of the robot: its' : 'The server’s'} Tassello joins it with a node of its own. The panel’s
                terminals, button commands and bags run on it too: e.g. a bag replayed apart from the robot’s topics.
              </span>
            </span>
          </label>
        </fieldset>
        {ownDomain && (
          <label className="field">
            <span className="field-label">ROS_DOMAIN_ID</span>
            <input
              type="number"
              min={0}
              max={MAX_DOMAIN_ID}
              step={1}
              value={text}
              autoFocus
              aria-invalid={!validDomain}
              onChange={(e) => setText(e.target.value)}
            />
            <span className="field-help">
              {validDomain
                ? `0 to ${MAX_DOMAIN_ID}; on Linux, 0 to 101 or 215 to ${MAX_DOMAIN_ID} are safest`
                : `An integer from 0 to ${MAX_DOMAIN_ID}`}
            </span>
          </label>
        )}
        {hub && unknown.length > 0 && (
          <fieldset className="visibility-choices">
            <legend className="field-label">Robots this hub does not have</legend>
            <span className="field-help">The widgets reaching them show it, and reach nothing else: replace them</span>
            {unknown.map((id) => (
              <label key={id} className="field remap-field">
                <span>“{id}” →</span>
                <select value={remap[id] ?? ''} onChange={(e) => setRemap((current) => ({ ...current, [id]: e.target.value }))}>
                  <option value="">Keep</option>
                  <option value={LOCAL_ROBOT}>This server</option>
                  {robots.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!valid}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

// The panel with what its widgets reach changed
export function withTarget(panel: Panel, change: PanelTargetChange): Panel {
  const { robot: _robot, robotPicker: _picker, domainId: _domain, ...rest } = panel;
  const remapped = (id: string | undefined) => (id !== undefined && change.remap[id] ? change.remap[id] : id);
  const reach = <T extends { robot?: string }>(instance: T): T => {
    const robot = remapped(instance.robot);
    const { robot: _old, ...others } = instance;
    return (robot === undefined ? others : { ...others, robot }) as T;
  };
  return {
    ...rest,
    ...(change.robot !== undefined && { robot: change.robot }),
    ...(change.robotPicker && { robotPicker: change.robotPicker.map((item) => remapped(item) ?? item) }),
    ...(change.domainId !== undefined && { domainId: change.domainId }),
    widgets: panel.widgets.map(reach),
    ...(panel.statusBar && { statusBar: panel.statusBar.map(reach) }),
  };
}
