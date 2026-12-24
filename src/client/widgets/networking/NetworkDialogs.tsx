// The Networking widget's dialogs: a network joined, a connection made or
// changed (see forms.ts), a network shared by its QR code.

import { useState } from 'react';

import type { NetworkConnection } from '../../../shared/networking.ts';
import { Modal } from '../../dialogs.tsx';
import { CopyIcon, EyeIcon, EyeOffIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { QrCode } from '../../QrCode.tsx';
import { copyText, errorMessage } from '../file_manager/folders.ts';
import { useConnectionForm, useJoinForm, useShare, type Form, type FormField } from './forms.ts';
import type { PageState } from './model.ts';
import { Field, PasswordInput, SignalIcon, Toggle } from './parts.tsx';
import type { ConnectionRequest, DialogRequest, JoinRequest } from './settings.ts';

function FormInput({ field }: { field: FormField }) {
  switch (field.kind) {
    case 'heading':
      return <h3 className="net-form-heading">{field.text}</h3>;
    case 'warning':
      return <p className="net-warning">{field.text}</p>;
    case 'toggle':
      return <Toggle label={field.label} help={field.help} checked={field.on} onChange={field.onChange} />;
    case 'text':
      return (
        <Field label={field.label} help={field.help} error={field.problem}>
          {(id) => (
            <input
              id={id}
              value={field.value}
              placeholder={field.placeholder}
              inputMode={field.numeric ? 'decimal' : undefined}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus={field.first}
              onChange={(e) => field.onChange(e.target.value)}
            />
          )}
        </Field>
      );
    case 'password':
      return (
        <Field label={field.label} help={field.help} error={field.problem}>
          {(id) => (
            <div className="net-password-row">
              <PasswordInput
                id={id}
                value={field.value}
                placeholder={field.placeholder}
                autoFocus={field.first}
                initiallyShown={field.shown}
                onChange={field.onChange}
              />
              {field.renew && (
                <button type="button" className="button" onClick={field.renew}>
                  New one
                </button>
              )}
            </div>
          )}
        </Field>
      );
    case 'choice':
      return (
        <Field label={field.label} help={field.help} error={field.problem}>
          {(id) => (
            <select id={id} value={field.value} disabled={field.disabled} onChange={(e) => field.onChange(e.target.value)}>
              {field.options.map(({ value, label, disabled }) => (
                <option key={value} value={value} disabled={disabled}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      );
  }
}

function fieldKey(field: FormField): string {
  return 'label' in field ? field.label : field.text;
}

function FormDialog({ form, wide, onClose }: { form: Form; wide?: boolean; onClose: () => void }) {
  return (
    <Modal title={form.title} onClose={onClose} wide={wide}>
      <form
        className={`modal-body${wide ? ' net-form' : ''}`}
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        {form.about && (
          <p className="net-dialog-meta">
            <SignalIcon signal={form.about.signal} size={16} />
            {form.about.text}
          </p>
        )}
        {form.fields.map((field) =>
          Array.isArray(field) ? (
            <div key={field.map(fieldKey).join()} className="net-form-row">
              {field.map((one) => (
                <FormInput key={fieldKey(one)} field={one} />
              ))}
            </div>
          ) : (
            <FormInput key={fieldKey(field)} field={field} />
          ),
        )}
        {form.risk && <p className="net-warning">{form.risk}</p>}
        {form.error && (
          <p className="net-error" role="alert">
            {form.error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={`button ${form.risk ? 'danger' : 'primary'}`} disabled={form.busy}>
            {form.submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface Shown<Request> {
  request: Request;
  state: PageState;
  onClose: () => void;
}

function JoinDialog({ request, state, onClose }: Shown<JoinRequest>) {
  return <FormDialog form={useJoinForm(state, request, onClose, 'page')} onClose={onClose} />;
}

function ConnectionDialog({ request, state, onClose }: Shown<ConnectionRequest>) {
  return <FormDialog form={useConnectionForm(state, request, onClose, 'page')} wide onClose={onClose} />;
}

function CopyButton({ text, what }: { text: string; what: string }) {
  return (
    <button
      type="button"
      className="overlay-button"
      title={`Copy the ${what}`}
      aria-label={`Copy the ${what}`}
      onClick={() =>
        copyText(text).then(
          () => notify(`Copied the ${what}`),
          (e: unknown) => notify(`Could not copy the ${what}: ${errorMessage(e)}`, 'error'),
        )
      }
    >
      <CopyIcon width={15} height={15} />
    </button>
  );
}

function ShareDialog({ connection, onClose }: { connection: NetworkConnection; onClose: () => void }) {
  const { network, error } = useShare(connection);
  const [shown, setShown] = useState(false);
  let password = null;
  if (network?.unreadable) {
    password = <span className="net-muted">{network.unreadable}</span>;
  } else if (network?.password) {
    password = (
      <>
        <span className="net-secret">{shown ? network.password : '•'.repeat(Math.min(16, network.password.length))}</span>
        <button
          type="button"
          className="overlay-button"
          title={shown ? 'Hide the password' : 'Show the password'}
          aria-label={shown ? 'Hide the password' : 'Show the password'}
          aria-pressed={shown}
          onClick={() => setShown((on) => !on)}
        >
          {shown ? <EyeOffIcon width={15} height={15} /> : <EyeIcon width={15} height={15} />}
        </button>
        <CopyButton text={network.password} what="password" />
      </>
    );
  }
  return (
    <Modal title={`Share ${connection.ssid || connection.name}`} onClose={onClose}>
      <div className="modal-body">
        {error && <p className="net-error">{error}</p>}
        {!error && !network && <p className="net-muted">Reading the password…</p>}
        {network?.qr && (
          <div className="net-share-code">
            <QrCode text={network.qr} label={`QR code to join ${network.ssid}`} />
            <p className="net-muted">Point a phone’s camera at it to join {network.ssid}</p>
          </div>
        )}
        {network && (
          <dl className="net-facts net-share-facts">
            <div>
              <dt>Network</dt>
              <dd>
                <span>{network.ssid}</span>
                <CopyButton text={network.ssid} what="network’s name" />
              </dd>
            </div>
            <div>
              <dt>Security</dt>
              <dd>{network.security}</dd>
            </div>
            {password && (
              <div>
                <dt>Password</dt>
                <dd>{password}</dd>
              </div>
            )}
          </dl>
        )}
        <div className="modal-actions">
          <button type="button" className="button primary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function NetworkDialog({ request, ...props }: Shown<DialogRequest>) {
  switch (request.kind) {
    case 'join':
    case 'password':
      return <JoinDialog request={request} {...props} />;
    case 'create':
    case 'edit':
      return <ConnectionDialog request={request} {...props} />;
    case 'share':
      return <ShareDialog connection={request.connection} onClose={props.onClose} />;
  }
}
