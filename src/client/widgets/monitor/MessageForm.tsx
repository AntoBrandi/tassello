// A message to publish, to call a service with, or to send as an action's
// goal: a form made from its definition, or its JSON. Numbers are kept as
// typed while they are not numbers yet; times may be "now", which the server
// makes the time of each message, as ros2 topic pub does.

import { useId, useState } from 'react';

import type { InterfaceInfo, MessageField, MessageSchema } from '../../../shared/monitor.ts';
import { CodeIcon, ListIcon, MinusIcon, PlusIcon, UndoIcon } from '../../icons.tsx';
import { fieldType, INTEGER, JSON_HINT, TIME_TYPE, useJsonText, useListText, useNumberText, type Path, type SetField } from './form.ts';
import { defaultValue, fieldConstants, setAt } from './model.ts';

interface FieldProps {
  info: InterfaceInfo;
  schema: MessageSchema;
  field: MessageField;
  value: unknown;
  path: Path;
  onSet: SetField;
  disabled: boolean;
}

function NumberInput({
  value,
  integer,
  list,
  disabled,
  label,
  onValue,
}: {
  value: unknown;
  integer: boolean;
  list?: string;
  disabled: boolean;
  label: string;
  onValue: (value: unknown) => void;
}) {
  const { text, invalid, edit } = useNumberText(value, onValue);
  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      className={`mon-input${invalid ? ' invalid' : ''}`}
      value={text}
      list={list}
      disabled={disabled}
      aria-label={label}
      title={label}
      spellCheck={false}
      onChange={(event) => edit(event.target.value)}
    />
  );
}

// A list of numbers, booleans or strings, as text: 1, 2, 3
function ListInput({ field, value, disabled, onValue }: { field: MessageField; value: unknown; disabled: boolean; onValue: (value: unknown) => void }) {
  const { text, error, hint, edit } = useListText(field, value, onValue);
  return (
    <input
      type="text"
      className={`mon-input${error ? ' invalid' : ''}`}
      value={text}
      placeholder={hint}
      title={error ?? hint}
      disabled={disabled}
      aria-label={field.name}
      spellCheck={false}
      onChange={(event) => edit(event.target.value)}
    />
  );
}

function FieldLabel({ field, htmlFor }: { field: MessageField; htmlFor?: string }) {
  return (
    <label className="mon-field-label" htmlFor={htmlFor}>
      <span className="mon-field-name">{field.name}</span>
      <span className="mon-field-type">{fieldType(field)}</span>
    </label>
  );
}

function PrimitiveField({ schema, field, value, path, onSet, disabled }: FieldProps) {
  const id = useId();
  const constants = fieldConstants(schema, field.type);
  let input;
  if (field.type === 'bool') {
    input = (
      <input
        id={id}
        type="checkbox"
        className="mon-check"
        checked={value === true}
        disabled={disabled}
        onChange={(event) => onSet(path, event.target.checked)}
      />
    );
  } else if (field.type === 'string' || field.type === 'wstring') {
    input = (
      <input
        id={id}
        type="text"
        className="mon-input"
        value={typeof value === 'string' ? value : ''}
        maxLength={field.stringBound ?? undefined}
        disabled={disabled}
        spellCheck={false}
        onChange={(event) => onSet(path, event.target.value)}
      />
    );
  } else {
    input = (
      <>
        <NumberInput
          value={value}
          integer={INTEGER.test(field.type)}
          list={constants.length ? `${id}-constants` : undefined}
          disabled={disabled}
          label={field.name}
          onValue={(v) => onSet(path, v)}
        />
        {constants.length > 0 && (
          <datalist id={`${id}-constants`}>
            {constants.map((c) => (
              <option key={c.name} value={String(c.value)} label={c.name} />
            ))}
          </datalist>
        )}
      </>
    );
  }
  const constant = constants.find((c) => c.value === value);
  return (
    <div className="mon-field">
      <FieldLabel field={field} htmlFor={id} />
      <div className="mon-field-input">
        {input}
        {constant && <span className="mon-field-constant">{constant.name}</span>}
      </div>
    </div>
  );
}

// A builtin_interfaces/msg/Time: its seconds and nanoseconds, or now
function TimeField({ field, value, path, onSet, disabled, label }: Omit<FieldProps, 'info' | 'schema'> & { label?: string }) {
  const now = value === 'now';
  const time = (value !== null && typeof value === 'object' ? value : {}) as { sec?: unknown; nanosec?: unknown };
  return (
    <div className="mon-field">
      {label ? <span className="mon-field-label"><span className="mon-field-name">{label}</span></span> : <FieldLabel field={field} />}
      <div className="mon-field-input mon-time">
        {now ? (
          <span className="mon-time-now">Now, at each message</span>
        ) : (
          <>
            <NumberInput
              value={time.sec ?? 0}
              integer
              disabled={disabled}
              label={`${field.name} seconds`}
              onValue={(v) => onSet([...path, 'sec'], v)}
            />
            <NumberInput
              value={time.nanosec ?? 0}
              integer
              disabled={disabled}
              label={`${field.name} nanoseconds`}
              onValue={(v) => onSet([...path, 'nanosec'], v)}
            />
          </>
        )}
        <button
          type="button"
          className="mon-chip"
          aria-pressed={now}
          title={now ? 'A time of its own' : 'The time each message is sent at'}
          disabled={disabled}
          onClick={() => onSet(path, now ? { sec: 0, nanosec: 0 } : 'now')}
        >
          now
        </button>
      </div>
    </div>
  );
}

function Fields({ info, type, value, path, onSet, disabled }: { info: InterfaceInfo; type: string; value: unknown; path: Path; onSet: SetField; disabled: boolean }) {
  const schema = info.schemas[type];
  if (!schema) {
    return <p className="mon-muted">No definition of {type}</p>;
  }
  if (schema.fields.length === 0) {
    return <p className="mon-muted">No fields</p>;
  }
  const object = (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  return (
    <>
      {schema.fields.map((field) => (
        <Field
          key={field.name}
          info={info}
          schema={schema}
          field={field}
          value={object[field.name]}
          path={[...path, field.name]}
          onSet={onSet}
          disabled={disabled}
        />
      ))}
    </>
  );
}

function Field(props: FieldProps) {
  const { info, field, value, path, onSet, disabled } = props;
  if (field.array === 'none') {
    if (field.primitive) {
      return <PrimitiveField {...props} />;
    }
    if (field.type === TIME_TYPE) {
      return <TimeField field={field} value={value} path={path} onSet={onSet} disabled={disabled} />;
    }
    return (
      <details className="mon-group" open>
        <summary>
          <FieldLabel field={field} />
        </summary>
        <div className="mon-group-body">
          <Fields info={info} type={field.type} value={value} path={path} onSet={onSet} disabled={disabled} />
        </div>
      </details>
    );
  }
  if (field.primitive) {
    return (
      <div className="mon-field">
        <FieldLabel field={field} />
        <div className="mon-field-input">
          <ListInput field={field} value={value} disabled={disabled} onValue={(v) => onSet(path, v)} />
        </div>
      </div>
    );
  }
  // A list of messages
  const items = Array.isArray(value) ? value : [];
  const resizable = field.array !== 'fixed';
  const full = field.array === 'bounded' && field.size !== null && items.length >= field.size;
  return (
    <details className="mon-group" open>
      <summary>
        <FieldLabel field={field} />
        <span className="mon-field-count">
          {items.length} item{items.length === 1 ? '' : 's'}
        </span>
      </summary>
      <div className="mon-group-body">
        {items.map((item, index) => (
          <div key={index} className="mon-item">
            <div className="mon-item-header">
              <span className="mon-item-index">[{index}]</span>
              {resizable && (
                <button
                  type="button"
                  className="overlay-button"
                  title="Remove this item"
                  aria-label={`Remove item ${index}`}
                  disabled={disabled}
                  onClick={() => onSet(path, items.filter((_, i) => i !== index))}
                >
                  <MinusIcon width={14} height={14} />
                </button>
              )}
            </div>
            {field.type === TIME_TYPE ? (
              <TimeField field={field} label="time" value={item} path={[...path, index]} onSet={onSet} disabled={disabled} />
            ) : (
              <Fields info={info} type={field.type} value={item} path={[...path, index]} onSet={onSet} disabled={disabled} />
            )}
          </div>
        ))}
        {resizable && (
          <button
            type="button"
            className="mon-add"
            disabled={disabled || full}
            onClick={() => onSet(path, [...items, defaultValue(info.schemas, field.type)])}
          >
            <PlusIcon width={14} height={14} /> Add {field.name.replace(/s$/, '')}
          </button>
        )}
      </div>
    </details>
  );
}

function JsonEditor({ value, onChange, disabled }: { value: unknown; onChange: (value: unknown) => void; disabled: boolean }) {
  const { text, error, edit } = useJsonText(value, onChange);
  return (
    <div className="mon-json">
      <textarea
        className={`mon-json-text${error ? ' invalid' : ''}`}
        value={text}
        spellCheck={false}
        disabled={disabled}
        aria-label="The message, as JSON"
        onChange={(event) => edit(event.target.value)}
      />
      <p className={`mon-json-hint${error ? ' error' : ''}`}>
        {error ?? JSON_HINT}
      </p>
    </div>
  );
}

export function MessageForm({
  info,
  type,
  value,
  initial,
  onChange,
  disabled = false,
}: {
  info: InterfaceInfo;
  // The part's type: a message's, a service's request, an action's goal
  type: string;
  value: unknown;
  // What Reset brings back
  initial: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
}) {
  const [json, setJson] = useState(false);
  return (
    <div className="mon-form">
      <div className="mon-form-bar">
        <div className="mon-segmented" role="group" aria-label="Edit as">
          <button type="button" aria-pressed={!json} title="Field by field" onClick={() => setJson(false)}>
            <ListIcon width={13} height={13} /> Fields
          </button>
          <button type="button" aria-pressed={json} title="As JSON" onClick={() => setJson(true)}>
            <CodeIcon width={13} height={13} /> JSON
          </button>
        </div>
        <span className="mon-spacer" />
        <button
          type="button"
          className="overlay-button"
          title="Back to the default values"
          aria-label="Back to the default values"
          disabled={disabled}
          onClick={() => onChange(initial)}
        >
          <UndoIcon width={15} height={15} />
        </button>
      </div>
      {json ? (
        <JsonEditor value={value} onChange={onChange} disabled={disabled} />
      ) : (
        <div className="mon-fields">
          <Fields info={info} type={type} value={value} path={[]} onSet={(path, v) => onChange(setAt(value, path, v))} disabled={disabled} />
        </div>
      )}
    </div>
  );
}
