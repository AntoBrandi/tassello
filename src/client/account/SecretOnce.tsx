// A secret shown once, to pass on: a password made for a user, the access
// token made for a hub. The server keeps only its hash.

import type { ReactNode } from 'react';

import { errorText } from '../api.ts';
import { copyText } from '../clipboard.ts';
import { notify } from '../notifications.tsx';

export function SecretOnce({ value, children, onDone }: { value: string; children: ReactNode; onDone: () => void }) {
  return (
    <div className="users-given" role="status">
      <div>{children}</div>
      <code className="users-password">{value}</code>
      <div className="users-given-actions">
        <button
          type="button"
          className="button"
          onClick={() =>
            copyText(value).then(
              () => notify('Copied', 'info'),
              (e: unknown) => notify(`Not copied (${errorText(e)}): select it instead`, 'error'),
            )
          }
        >
          Copy
        </button>
        <button type="button" className="button" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
