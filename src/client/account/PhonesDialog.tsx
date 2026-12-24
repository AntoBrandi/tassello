// The phones that reach this robot by themselves, with Tassello's app: each
// acts as its user, with a key of its own. Added by scanning a code shown here
// (or in the app, by signing in once); removed, or once its user's password
// changes, it signs in again. A user sees their own, administrators everyone's.

import { useCallback, useEffect, useRef, useState } from 'react';

import type { DeviceInfo, PairingInvite, UserInfo } from '../../shared/auth.ts';
import { errorText } from '../api.ts';
import { auth, currentUser, may } from '../auth.ts';
import { Modal, useDialogs } from '../dialogs.tsx';
import { notify } from '../notifications.tsx';
import { QrCode } from '../QrCode.tsx';

// While a code is shown: whether a phone scanned it
const REFRESH_MS = 2000;

export function PhonesDialog({ onClose }: { onClose: () => void }) {
  const dialogs = useDialogs();
  const admin = may('admin');
  const me = currentUser()?.username ?? '';
  const [phones, setPhones] = useState<DeviceInfo[] | null>(null);
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [username, setUsername] = useState(me);
  const [invite, setInvite] = useState<PairingInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Those there were when the code was shown
  const known = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    try {
      const now = await auth.listPhones();
      setPhones(now);
      setError(null);
      return now;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  useEffect(() => {
    if (admin) {
      auth.listUsers().then(
        (all) => setUsers(all.filter((user) => !user.disabled && !user.mustChangePassword)),
        (e: unknown) => setError(errorText(e)),
      );
    }
  }, [admin]);

  useEffect(() => {
    if (!invite) {
      return;
    }
    const timer = setInterval(() => {
      void refresh().then((now) => {
        const added = now?.find((phone) => phone.username === invite.username && !known.current.has(phone.id));
        if (added) {
          notify(`${added.name} added: it reaches this robot as ${added.username}`, 'info');
          setInvite(null);
        }
      });
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [invite, refresh]);

  const add = async () => {
    const now = await refresh();
    if (!now) {
      return;
    }
    known.current = new Set(now.map((phone) => phone.id));
    try {
      setInvite(await auth.invitePhone(username));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const remove = async (phone: DeviceInfo) => {
    if (
      await dialogs.confirm({
        title: `Remove ${phone.name}?`,
        message: 'It is disconnected, and signs in again to reach this robot.',
        confirmLabel: 'Remove',
        danger: true,
      })
    ) {
      try {
        await auth.removePhone(phone.id);
      } catch (e) {
        notify(`Could not remove ${phone.name}: ${errorText(e)}`, 'error');
      }
      await refresh();
    }
  };

  return (
    <Modal title="Phones" onClose={onClose} wide>
      <div className="modal-body users-dialog">
        <p className="field-help">
          With the Tassello app, a phone keeps this robot in its list and opens its panels. It does what its user may
          do, until it is removed here, its user’s password changes, or it is not used for 90 days.
        </p>
        {error && <div className="login-error">{error}</div>}
        {invite ? (
          <PhoneCode key={invite.link} invite={invite} onAgain={() => void add()} onDone={() => setInvite(null)} />
        ) : (
          <div className="token-add">
            {admin && users.length > 1 && (
              <label className="field">
                <span className="field-label">The phone of</span>
                <select value={username} onChange={(e) => setUsername(e.target.value)}>
                  {users.map((user) => (
                    <option key={user.username} value={user.username}>
                      {user.displayName === user.username ? user.username : `${user.displayName} (${user.username})`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className="button primary" onClick={() => void add()}>
              Add a phone
            </button>
          </div>
        )}
        {phones === null ? (
          <div className="widget-message">Loading…</div>
        ) : phones.length === 0 ? (
          <p className="field-help">No phones yet.</p>
        ) : (
          <div className="users-table-wrap">
            <table className="users-table">
              <thead>
                <tr>
                  <th>Phone</th>
                  {admin && <th>User</th>}
                  <th>Last used</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {phones.map((phone) => (
                  <tr key={phone.id}>
                    <td>
                      <strong>{phone.name}</strong>
                      <div className="users-sub">Added {new Date(phone.created).toLocaleString()}</div>
                    </td>
                    {admin && <td>{phone.username}</td>}
                    <td>{new Date(phone.lastUsed).toLocaleString()}</td>
                    <td className="users-actions">
                      <button type="button" className="button danger" onClick={() => void remove(phone)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

function PhoneCode({ invite, onAgain, onDone }: { invite: PairingInvite; onAgain: () => void; onDone: () => void }) {
  const [shown] = useState(() => Date.now());
  const [now, setNow] = useState(shown);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil(invite.seconds - (now - shown) / 1000));
  return (
    <div className="phone-code">
      {left > 0 && <QrCode text={invite.link} label={`Code to add a phone of ${invite.username ?? 'anyone'}`} />}
      <div>
        {left > 0 ? (
          <>
            <p>
              In the Tassello app, tap <strong>+</strong> and scan this code. The phone will act as{' '}
              <strong>{invite.username}</strong>: show it to nobody else.
            </p>
            <p className="field-help" role="timer">
              For one phone, for {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
            </p>
            {location.protocol === 'http:' && (
              <p className="field-help">
                This page is served over HTTP: someone on the same network could read the phone’s key.
              </p>
            )}
          </>
        ) : (
          <p>This code is too old to be scanned.</p>
        )}
        <div className="users-given-actions">
          {left === 0 && (
            <button type="button" className="button primary" onClick={onAgain}>
              Show another
            </button>
          )}
          <button type="button" className="button" onClick={onDone}>
            {left > 0 ? 'Hide the code' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
