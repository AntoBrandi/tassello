// A robot's own panels, imported into a hub (tassello --hub), for its
// administrators: each a new panel of the hub reaching that robot, on the
// ROS domain it had there. Their uploaded images and behavior trees stay on
// the robot, where its widgets find them.

import { useEffect, useState, type FormEvent } from 'react';

import type { PanelSummary } from '../shared/panel.ts';
import type { RobotInfo } from '../shared/robots.ts';
import { api } from './api.ts';
import { Modal } from './dialogs.tsx';
import { freeName, panelFile } from './panel_files.ts';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function ImportRobotPanelsDialog({
  robots,
  taken,
  onImported,
  onClose,
}: {
  robots: RobotInfo[];
  // The hub's panels' names
  taken: string[];
  // The panels made, the last one to show
  onImported: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [robot, setRobot] = useState(robots[0]?.id ?? '');
  const [panels, setPanels] = useState<PanelSummary[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPanels(null);
    setChosen(new Set());
    setError(null);
    if (!robot) {
      return;
    }
    let current = true;
    api.listRobotPanels(robot).then(
      (listed) => current && setPanels(listed),
      (e: unknown) => current && setError(errorText(e)),
    );
    return () => {
      current = false;
    };
  }, [robot]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const names = [...taken];
    const made: string[] = [];
    const name = robots.find((r) => r.id === robot)?.name ?? robot;
    try {
      for (const id of chosen) {
        const panel = await api.getRobotPanel(robot, id);
        const created = await api.createPanel({
          ...panelFile(panel),
          name: freeName(`${panel.name} (${name})`, names),
          robot,
          minRole: panel.minRole,
        });
        names.push(created.name);
        made.push(created.id);
      }
      onImported(made);
      onClose();
    } catch (e) {
      setError(errorText(e));
      if (made.length > 0) {
        onImported(made);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Import panels from a robot" onClose={onClose}>
      <form className="modal-body" onSubmit={(e) => void submit(e)}>
        {error && <div className="login-error">{error}</div>}
        <label className="field">
          <span className="field-label">Robot</span>
          <select value={robot} onChange={(e) => setRobot(e.target.value)}>
            {robots.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <span className="field-help">Its panels become this hub’s, reaching it: one panel to keep, no more copies on each robot</span>
        </label>
        {panels === null ? (
          !error && <div className="widget-message">Loading…</div>
        ) : panels.length === 0 ? (
          <p className="field-help">It has no panels.</p>
        ) : (
          <fieldset className="visibility-choices">
            <legend className="field-label">Its panels</legend>
            {panels.map((panel) => (
              <label key={panel.id} className="visibility-choice">
                <input
                  type="checkbox"
                  checked={chosen.has(panel.id)}
                  onChange={(e) =>
                    setChosen((current) => {
                      const next = new Set(current);
                      if (e.target.checked) {
                        next.add(panel.id);
                      } else {
                        next.delete(panel.id);
                      }
                      return next;
                    })
                  }
                />
                <span>
                  <strong>{panel.name}</strong>
                  {panel.domainId !== undefined && <span className="field-help">ROS domain {panel.domainId}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={chosen.size === 0 || busy}>
            {busy ? 'Importing…' : `Import ${chosen.size || ''}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
