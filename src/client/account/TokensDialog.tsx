// The access tokens this server gave hubs (tassello --hub), for its
// administrators: with one, a hub's users reach this robot through the hub,
// each with their own role, never above the token's. Made here (shown once,
// to give the hub), or by a hub's administrator signing in from the hub;
// removed, the hub no longer reaches it.

import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { ROLE_LABELS, ROLES, type NewToken, type Role, type TokenInfo } from '../../shared/auth.ts';
import { auth } from '../auth.ts';
import { Modal, useDialogs } from '../dialogs.tsx';
import { notify } from '../notifications.tsx';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function TokensDialog({ onClose }: { onClose: () => void }) {
  const dialogs = useDialogs();
  const [tokens, setTokens] = useState<TokenInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<NewToken | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('admin');

  const refresh = useCallback(async () => {
    try {
      setTokens(await auth.listTokens());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    try {
      setMade(await auth.addToken(name.trim(), role));
      setName('');
    } catch (e) {
      setError(errorText(e));
    }
    await refresh();
  };

  const remove = async (token: TokenInfo) => {
    if (
      await dialogs.confirm({
        title: `Remove ${token.name}?`,
        message: 'Its hub no longer reaches this robot: its pages there close.',
        confirmLabel: 'Remove',
        danger: true,
      })
    ) {
      try {
        await auth.removeToken(token.id);
      } catch (e) {
        notify(`Could not remove ${token.name}: ${errorText(e)}`, 'error');
      }
      await refresh();
    }
  };

  return (
    <Modal title="Hubs reaching this robot" onClose={onClose} wide>
      <div className="modal-body users-dialog">
        <p className="field-help">
          A hub (another Tassello, started with --hub) shows this robot in its panels, for its own users, with the
          access token this robot gave it. They act here with their role on the hub, never above the token’s.
        </p>
        {error && <div className="login-error">{error}</div>}
        {made && (
          <div className="users-given" role="status">
            <div>
              Token of <strong>{made.info.name}</strong>, shown only now: give it to the hub (its Robots dialog, or
              tassello robots add … --token-stdin).
            </div>
            <code className="users-password">{made.token}</code>
            <div className="users-given-actions">
              <button
                type="button"
                className="button"
                onClick={() =>
                  navigator.clipboard?.writeText(made.token).then(
                    () => notify('Copied', 'info'),
                    () => notify('Copying needs HTTPS: select it instead', 'error'),
                  )
                }
              >
                Copy
              </button>
              <button type="button" className="button" onClick={() => setMade(null)}>
                Done
              </button>
            </div>
          </div>
        )}
        {tokens === null ? (
          <div className="widget-message">Loading…</div>
        ) : tokens.length === 0 ? (
          <p className="field-help">No hub reaches this robot.</p>
        ) : (
          <div className="users-table-wrap">
            <table className="users-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>At most</th>
                  <th>Last used</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {tokens.map((token) => (
                  <tr key={token.id}>
                    <td>
                      <strong>{token.name}</strong>
                      <div className="users-sub">Made {new Date(token.created).toLocaleString()}</div>
                    </td>
                    <td>{ROLE_LABELS[token.role]}</td>
                    <td>{token.lastUsed ? new Date(token.lastUsed).toLocaleString() : 'Never'}</td>
                    <td className="users-actions">
                      <button type="button" className="button danger" onClick={() => void remove(token)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <form className="token-add" onSubmit={(e) => void add(e)}>
          <label className="field">
            <span className="field-label">New token, named after its hub</span>
            <input value={name} placeholder="hub-ops" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Its users here, at most</span>
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="button primary" disabled={!name.trim()}>
            Make a token
          </button>
        </form>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
