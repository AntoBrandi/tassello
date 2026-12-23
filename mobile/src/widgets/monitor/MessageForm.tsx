// The page's form of a message (src/client/widgets/monitor/MessageForm.tsx),
// drawn natively: its fields, or its JSON

import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { InterfaceInfo, MessageField, MessageSchema } from '../../../../src/shared/monitor.ts';
import { ChevronDownIcon, ChevronRightIcon, MinusIcon, PlusIcon, UndoIcon } from '../../../../src/client/icons.tsx';
import {
  fieldType,
  JSON_HINT,
  TIME_TYPE,
  useJsonText,
  useListText,
  useNumberText,
  type Path,
  type SetField,
} from '../../../../src/client/widgets/monitor/form.ts';
import { defaultValue, fieldConstants, setAt } from '../../../../src/client/widgets/monitor/model.ts';
import { Field, Select, Tabs, Toggle } from '../../fields.tsx';
import { Button, IconButton, Words } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';

interface FieldProps {
  info: InterfaceInfo;
  schema: MessageSchema;
  field: MessageField;
  value: unknown;
  path: Path;
  onSet: SetField;
  disabled: boolean;
}

function FieldName({ field }: { field: MessageField }) {
  return (
    <Words size={13} style={styles.fills}>
      {field.name}{' '}
      <Words size={11} tone="muted">
        {fieldType(field)}
      </Words>
    </Words>
  );
}

// Its name above what it is
function Named({ field, children }: { field: MessageField; children: ReactNode }) {
  return (
    <View style={styles.named}>
      <FieldName field={field} />
      {children}
    </View>
  );
}

function NumberField({ value, disabled, label, onValue }: {
  value: unknown;
  disabled: boolean;
  label: string;
  onValue: (value: unknown) => void;
}) {
  const { text, invalid, edit } = useNumberText(value, onValue);
  return (
    <Field
      mono
      style={styles.fills}
      value={text}
      placeholder={label}
      onChange={edit}
      disabled={disabled}
      keyboard="numeric"
      problem={invalid ? 'Not a number' : null}
    />
  );
}

function ListField({ field, value, disabled, onValue }: { field: MessageField; value: unknown; disabled: boolean; onValue: (value: unknown) => void }) {
  const { text, error, hint, edit } = useListText(field, value, onValue);
  return <Field mono value={text} placeholder={hint} problem={error} disabled={disabled} onChange={edit} />;
}

function PrimitiveField({ schema, field, value, path, onSet, disabled }: FieldProps) {
  if (field.type === 'bool') {
    return (
      <Toggle label={field.name} help={fieldType(field)} on={value === true} disabled={disabled} onChange={(on) => onSet(path, on)} />
    );
  }
  if (field.type === 'string' || field.type === 'wstring') {
    return (
      <Named field={field}>
        <Field mono placeholder={field.name} value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={(text) => onSet(path, text)} />
      </Named>
    );
  }
  const constants = fieldConstants(schema, field.type);
  const constant = constants.find((c) => c.value === value);
  return (
    <Named field={field}>
      <View style={styles.beside}>
        <NumberField value={value} disabled={disabled} label={field.name} onValue={(v) => onSet(path, v)} />
        {constants.length > 0 && (
          <Select
            title={field.name}
            style={styles.fills}
            disabled={disabled}
            value={constant?.name ?? ''}
            options={[...(constant ? [] : [{ value: '', label: '–' }]), ...constants.map((c) => ({ value: c.name, label: c.name, help: String(c.value) }))]}
            onChange={(name) => {
              const chosen = constants.find((c) => c.name === name);
              if (chosen) {
                onSet(path, chosen.value);
              }
            }}
          />
        )}
      </View>
    </Named>
  );
}

// Its seconds and nanoseconds, or now
function TimeField({ field, value, path, onSet, disabled }: Omit<FieldProps, 'info' | 'schema'>) {
  const now = value === 'now';
  const time = (value !== null && typeof value === 'object' ? value : {}) as { sec?: unknown; nanosec?: unknown };
  return (
    <View style={styles.named}>
      <Toggle
        label={field.array === 'none' ? field.name : 'time'}
        help={now ? 'Now, at each message' : fieldType(field)}
        on={now}
        disabled={disabled}
        onChange={(on) => onSet(path, on ? 'now' : { sec: 0, nanosec: 0 })}
      />
      {!now && (
        <View style={styles.beside}>
          <NumberField label="seconds" value={time.sec ?? 0} disabled={disabled} onValue={(v) => onSet([...path, 'sec'], v)} />
          <NumberField label="nanoseconds" value={time.nanosec ?? 0} disabled={disabled} onValue={(v) => onSet([...path, 'nanosec'], v)} />
        </View>
      )}
    </View>
  );
}

// Folds; what it holds is indented
function Group({ field, count, children }: { field: MessageField; count?: number; children: ReactNode }) {
  const theme = useTheme();
  const [open, setOpen] = useState(true);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.group} onPress={() => setOpen((now) => !now)}>
        <Icon of={open ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
        <FieldName field={field} />
        {count !== undefined && (
          <Words size={12} tone="muted">
            {count} item{count === 1 ? '' : 's'}
          </Words>
        )}
      </Pressable>
      {open && <View style={[styles.inside, { borderColor: theme.border }]}>{children}</View>}
    </View>
  );
}

function Fields({ info, type, value, path, onSet, disabled }: { info: InterfaceInfo; type: string; value: unknown; path: Path; onSet: SetField; disabled: boolean }) {
  const schema = info.schemas[type];
  if (!schema || schema.fields.length === 0) {
    return <Words tone="muted">{schema ? 'No fields' : `No definition of ${type}`}</Words>;
  }
  const object = (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  return schema.fields.map((field) => (
    <MessagePart
      key={field.name}
      info={info}
      schema={schema}
      field={field}
      value={object[field.name]}
      path={[...path, field.name]}
      onSet={onSet}
      disabled={disabled}
    />
  ));
}

function MessagePart(props: FieldProps) {
  const { info, field, value, path, onSet, disabled } = props;
  if (field.array === 'none') {
    if (field.primitive) {
      return <PrimitiveField {...props} />;
    }
    if (field.type === TIME_TYPE) {
      return <TimeField field={field} value={value} path={path} onSet={onSet} disabled={disabled} />;
    }
    return (
      <Group field={field}>
        <Fields info={info} type={field.type} value={value} path={path} onSet={onSet} disabled={disabled} />
      </Group>
    );
  }
  if (field.primitive) {
    return (
      <Named field={field}>
        <ListField field={field} value={value} disabled={disabled} onValue={(v) => onSet(path, v)} />
      </Named>
    );
  }
  // A list of messages
  const items = Array.isArray(value) ? value : [];
  const resizable = field.array !== 'fixed';
  const full = field.array === 'bounded' && field.size !== null && items.length >= field.size;
  return (
    <Group field={field} count={items.length}>
      {items.map((item, i) => (
        <View key={i} style={styles.named}>
          <View style={styles.beside}>
            <Words size={12} tone="muted" style={styles.fills}>
              [{i}]
            </Words>
            {resizable && (
              <IconButton icon={MinusIcon} size={32} label={`Remove item ${i}`} disabled={disabled} onPress={() => onSet(path, items.filter((_, k) => k !== i))} />
            )}
          </View>
          {field.type === TIME_TYPE ? (
            <TimeField field={field} value={item} path={[...path, i]} onSet={onSet} disabled={disabled} />
          ) : (
            <Fields info={info} type={field.type} value={item} path={[...path, i]} onSet={onSet} disabled={disabled} />
          )}
        </View>
      ))}
      {resizable && (
        <Button
          icon={PlusIcon}
          label={`Add ${field.name.replace(/s$/, '')}`}
          disabled={disabled || full}
          onPress={() => onSet(path, [...items, defaultValue(info.schemas, field.type)])}
        />
      )}
    </Group>
  );
}

function JsonField({ value, onChange, disabled }: { value: unknown; onChange: (value: unknown) => void; disabled: boolean }) {
  const { text, error, edit } = useJsonText(value, onChange);
  return <Field mono lines={12} value={text} placeholder="The message, as JSON" disabled={disabled} onChange={edit} problem={error} help={JSON_HINT} />;
}

export function MessageForm({ info, type, value, initial, onChange, disabled = false }: {
  info: InterfaceInfo;
  // The part's type: a message's, a service's request, an action's goal
  type: string;
  value: unknown;
  // What Reset brings back
  initial: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
}) {
  const [as, setAs] = useState<'fields' | 'json'>('fields');
  return (
    <View style={styles.form}>
      <View style={styles.beside}>
        <View style={styles.fills}>
          <Tabs
            value={as}
            options={[
              { value: 'fields', label: 'Fields' },
              { value: 'json', label: 'JSON' },
            ]}
            onChange={setAs}
          />
        </View>
        <IconButton icon={UndoIcon} label="Back to the default values" disabled={disabled} onPress={() => onChange(initial)} />
      </View>
      {as === 'json' ? (
        <JsonField value={value} onChange={onChange} disabled={disabled} />
      ) : (
        <Fields info={info} type={type} value={value} path={[]} onSet={(path, v) => onChange(setAt(value, path, v))} disabled={disabled} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  form: { gap: 10 },
  named: { gap: 4 },
  beside: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  inside: { gap: 10, marginLeft: 6, paddingLeft: 12, borderLeftWidth: 1 },
});
