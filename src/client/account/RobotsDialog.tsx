// A hub's robots (tassello --hub), for its administrators: how the hub reaches
// each, robots added (by signing in on the robot once as one of its
// administrators, or with a token it gave), renamed, tagged, restricted to a
// role, removed (the robot then forgets the hub's token).

import { useState, type FormEvent } from 'react';

import { ROLE_LABELS, ROLES, type Role } from '../../shared/auth.ts';
import { slugify } from '../../shared/panel.ts';
import { isRegistryId, LOCAL_ROBOT, type RobotInfo, type RobotStatus } from '../../shared/robots.ts';
import { api, ApiError } from '../api.ts';
import { Modal, useDialogs } from '../dialogs.tsx';
import { notify } from '../notifications.tsx';
import { useRobotsState } from '../robots.ts';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const STATE_LABELS: Record<RobotStatus['state'], string> = {
  connecting: 'Connecting…',
  online: 'Online',
  offline: 'Offline',
  refused: 'Refused the hub',
  incompatible: 'Another version',
};

export function statusText(status: RobotStatus | undefined): string {
  if (!status) {
    return 'Unknown';
  }
  return STATE_LABELS[status.state];
}

export function RobotsDialog({ onClose }: { onClose: () => void }) {
  const dialogs = useDialogs();
  const { robots, statuses } = useRobotsState();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RobotInfo | null>(null);

  const remove = async (robot: RobotInfo) => {
    if (
      await dialogs.confirm({
        title: `Remove ${robot.name}?`,
        message: 'The hub no longer reaches it, and the robot forgets the hub’s token. Widgets reaching it show it is unknown.',
        confirmLabel: 'Remove',
        danger: true,
      })
    ) {
      try {
        await api.removeRobot(robot.id);
      } catch (e) {
        notify(`Could not remove ${robot.name}: ${errorText(e)}`, 'error');
      }
    }
  };

  return (
    <Modal title="Robots of this hub" onClose={onClose} wide>
      <div className="modal-body users-dialog">
        {robots.length === 0 ? (
          <p className="field-help">
            No robots yet. A robot runs Tassello as usual; the hub reaches it with an access token it gives the hub.
          </p>
        ) : (
          <div className="users-table-wrap">
            <table className="users-table">
              <thead>
                <tr>
                  <th>Robot</th>
                  <th>Reached</th>
                  <th>Who reaches it</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {robots.map((robot) => {
                  const status = statuses.get(robot.id);
                  return (
                    <tr key={robot.id}>
                      <td>
                        <strong>{robot.name}</strong>
                        <div className="users-sub">
                          {robot.id} · {robot.url}
                          {robot.tags.length > 0 && ` · ${robot.tags.map((tag) => `#${tag}`).join(' ')}`}
                        </div>
                      </td>
                      <td>
                        <span className={`robot-state ${status?.state ?? 'connecting'}`}>{statusText(status)}</span>
                        <div className="users-sub">
                          {status?.state === 'online'
                            ? `${status.hostname} · Tassello ${status.version}${status.commands ? '' : ' · no commands (not an administrator’s token)'}`
                            : (status?.error ?? '')}
                        </div>
                      </td>
                      <td>{ROLE_LABELS[robot.minRole]}s and up</td>
                      <td className="users-actions">
                        <button type="button" className="button" onClick={() => setEditing(robot)}>
                          Edit…
                        </button>
                        <button type="button" className="button danger" onClick={() => void remove(robot)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add a robot…
          </button>
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {adding && <AddRobotDialog onClose={() => setAdding(false)} />}
      {editing && <EditRobotDialog robot={editing} onClose={() => setEditing(null)} />}
    </Modal>
  );
}

function tagsOf(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((tag) => tag.replace(/^#/, '').toLowerCase())
    .filter(Boolean);
}

// What is typed in the id field: a trailing - kept, to type tb3-1
function typedId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+/, '')
    .slice(0, 64);
}

function AddRobotDialog({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [tags, setTags] = useState('');
  const [minRole, setMinRole] = useState<Role>('viewer');
  const [how, setHow] = useState<'login' | 'token'>('login');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [tokenRole, setTokenRole] = useState<Role>('admin');
  // A certificate no authority vouches for: its fingerprint, to confirm
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const robotId = id ? id.replace(/[-_]+$/, '') : slugify(name, '');
  const idProblem =
    robotId === LOCAL_ROBOT ? '“local” is this server’s: choose another id' : robotId && !isRegistryId(robotId) ? 'Not a valid id' : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const added = await api.addRobot({
        id: robotId,
        name: name.trim() || robotId,
        url: url.trim(),
        tags: tagsOf(tags),
        minRole,
        ...(how === 'login' ? { login: { username, password }, role: tokenRole } : { token: token.trim() }),
        ...(fingerprint && confirmed && { fingerprint }),
      });
      notify(`Added ${added.robot.name}: ${added.info.hostname}, Tassello ${added.info.version}`);
      if (added.robot.url?.startsWith('http:')) {
        notify('Reached over HTTP: its token crosses the network readable. HTTPS is safer (--tls-cert on the robot)', 'error');
      }
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && typeof e.body.fingerprint === 'string') {
        setFingerprint(e.body.fingerprint);
        setConfirmed(false);
      } else {
        setError(errorText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const ready = url.trim() && robotId && !idProblem && (how === 'login' ? username && password : token.trim()) && (!fingerprint || confirmed);
  return (
    <Modal title="Add a robot" onClose={onClose}>
      <form className="modal-body" onSubmit={(e) => void submit(e)}>
        {error && <div className="login-error">{error}</div>}
        <label className="field">
          <span className="field-label">Address</span>
          <input
            value={url}
            autoFocus
            placeholder="https://10.0.0.21:8080"
            onChange={(e) => {
              setUrl(e.target.value);
              setFingerprint(null);
            }}
          />
          <span className="field-help">Its Tassello’s, as its own page is opened at</span>
        </label>
        <label className="field">
          <span className="field-label">Name</span>
          <input value={name} placeholder="TurtleBot 1" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Id</span>
          <input value={id} placeholder={slugify(name, 'tb3-1')} onChange={(e) => setId(typedId(e.target.value))} />
          <span className={`field-help${idProblem ? ' error' : ''}`}>
            {idProblem ?? 'In the panels and in the URLs: not changed later'}
          </span>
        </label>
        <label className="field">
          <span className="field-label">Tags</span>
          <input value={tags} placeholder="amr lab" onChange={(e) => setTags(e.target.value)} />
          <span className="field-help">Groups, for the panels and widgets of several robots: #amr</span>
        </label>
        <label className="field">
          <span className="field-label">Who reaches it</span>
          <select value={minRole} onChange={(e) => setMinRole(e.target.value as Role)}>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}s and up
              </option>
            ))}
          </select>
        </label>
        <fieldset className="visibility-choices">
          <legend className="field-label">The hub’s access to it</legend>
          <label className="visibility-choice">
            <input type="radio" name="how" checked={how === 'login'} onChange={() => setHow('login')} />
            <span>
              <strong>Sign in on the robot, once</strong>
              <span className="field-help">As one of its administrators: the robot makes a token for the hub; the password is not kept</span>
            </span>
          </label>
          <label className="visibility-choice">
            <input type="radio" name="how" checked={how === 'token'} onChange={() => setHow('token')} />
            <span>
              <strong>A token it gave</strong>
              <span className="field-help">tassello tokens add hub, on the robot</span>
            </span>
          </label>
        </fieldset>
        {how === 'login' ? (
          <>
            <label className="field">
              <span className="field-label">Robot administrator</span>
              <input value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Password</span>
              <input type="password" value={password} autoComplete="off" onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">The hub’s users there, at most</span>
              <select value={tokenRole} onChange={(e) => setTokenRole(e.target.value as Role)}>
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
              <span className="field-help">Each with their own role, never above this. The hub’s buttons run their commands only with an administrator’s</span>
            </label>
          </>
        ) : (
          <label className="field">
            <span className="field-label">Token</span>
            <input value={token} autoComplete="off" spellCheck={false} onChange={(e) => setToken(e.target.value)} />
          </label>
        )}
        {fingerprint && (
          <div className="users-given" role="alert">
            <div>
              No authority vouches for this robot’s certificate. Check its fingerprint on the robot (<code>openssl x509 -noout
              -fingerprint -sha256 -in cert.pem</code>): the hub then trusts this one only.
            </div>
            <code className="users-password">{fingerprint}</code>
            <label className="toggle">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span className="toggle-switch" aria-hidden="true" />
              <span className="field-label">It is the robot’s</span>
            </label>
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!ready || busy}>
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditRobotDialog({ robot, onClose }: { robot: RobotInfo; onClose: () => void }) {
  const [name, setName] = useState(robot.name);
  const [tags, setTags] = useState(robot.tags.join(' '));
  const [minRole, setMinRole] = useState<Role>(robot.minRole);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api.updateRobot(robot.id, { name: name.trim(), tags: tagsOf(tags), minRole });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Modal title={`${robot.name}`} onClose={onClose}>
      <form className="modal-body" onSubmit={(e) => void submit(e)}>
        {error && <div className="login-error">{error}</div>}
        <label className="field">
          <span className="field-label">Name</span>
          <input value={name} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Tags</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Who reaches it</span>
          <select value={minRole} onChange={(e) => setMinRole(e.target.value as Role)}>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}s and up
              </option>
            ))}
          </select>
        </label>
        <p className="field-help">Its address and token: remove the robot and add it again.</p>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary">
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
