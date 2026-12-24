// The Networking widget's sheets: what is selected (its details.ts), a network
// joined, a connection made or changed (its forms.ts), a network shared

import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Path, Rect, Svg } from 'react-native-svg';

import type { NetworkConnection } from '../../../../src/shared/networking.ts';
import { copyText } from '../../../../src/client/clipboard.ts';
import { CopyIcon, EyeIcon, EyeOffIcon } from '../../../../src/client/icons.tsx';
import { notify } from '../../../../src/client/notifications.tsx';
import type { DetailsButton, NetworkDetails, NetworkFact } from '../../../../src/client/widgets/networking/details.ts';
import { useConnectionForm, useJoinForm, useShare, type Form, type FormField } from '../../../../src/client/widgets/networking/forms.ts';
import { kindIcon } from '../../../../src/client/widgets/networking/icons.ts';
import type { PageState } from '../../../../src/client/widgets/networking/model.ts';
import { qrPath } from '../../../../src/client/widgets/networking/qr.ts';
import type { ConnectionRequest, DialogRequest, JoinRequest } from '../../../../src/client/widgets/networking/settings.ts';
import { Field, Select, Toggle } from '../../fields.tsx';
import { Message } from '../../panels/Reached.tsx';
import { Button, Dot, IconButton, Words } from '../../parts.tsx';
import { Sheet } from '../../sheet.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';
import { NetworkIcon, TONES } from './parts.tsx';

const QR = 240;

function Fact({ fact: { label, lines, note, mono, tone } }: { fact: NetworkFact }) {
  return (
    <View style={styles.fact}>
      <Words size={12.5} tone="muted" style={styles.name}>
        {label}
      </Words>
      <View style={styles.fills}>
        {lines.length === 0 && (
          <Words size={12.5} tone="muted">
            None
          </Words>
        )}
        {lines.map((line) => (
          <View key={line} style={styles.line}>
            {tone && <Dot tone={TONES[tone]} />}
            <Words size={mono ? 12 : 13} mono={mono} selectable style={styles.value}>
              {line}
            </Words>
          </View>
        ))}
        {note && (
          <Words size={12} tone="muted">
            {note}
          </Words>
        )}
      </View>
    </View>
  );
}

function Facts({ facts }: { facts: NetworkFact[] }) {
  return (
    <View style={styles.facts}>
      {facts.map((fact) => (
        <Fact key={fact.label} fact={fact} />
      ))}
    </View>
  );
}

// done: what is selected gives way to what the button opens
function ActionButton({ button: { label, kind, blocked, run }, done }: { button: DetailsButton; done: () => void }) {
  return (
    <Button
      label={label}
      kind={kind}
      disabled={blocked !== null}
      onPress={() => {
        done();
        run();
      }}
    />
  );
}

export function DetailsSheet({ details, onClose }: { details: NetworkDetails; onClose: () => void }) {
  const theme = useTheme();
  const { saved, choices, buttons } = details;
  return (
    <Sheet
      title={details.name}
      open
      onClose={onClose}
      tools={<NetworkIcon signal={details.signal} icon={kindIcon(details.kind)} size={20} color={theme.textMuted} />}
      footer={buttons.length > 0 && buttons.map((button) => <ActionButton key={button.label} button={button} done={onClose} />)}
    >
      {details.error && <Words tone="danger">{details.error}</Words>}
      {details.note && <Words tone="muted">{details.note}</Words>}
      <Facts facts={details.facts} />
      {saved && (
        <>
          <Words bold style={styles.part}>
            {saved.title}
          </Words>
          <Facts facts={saved.facts} />
        </>
      )}
      {choices.length > 0 && (
        <Words bold style={styles.part}>
          Connect with
        </Words>
      )}
      {choices.map(({ connection, button }) => (
        <View key={connection.uuid} style={styles.choice}>
          <Icon of={kindIcon(connection.kind)} size={18} color={theme.textMuted} />
          <Words size={14} lines={1} style={styles.fills}>
            {connection.name}
          </Words>
          <ActionButton button={button} done={onClose} />
        </View>
      ))}
    </Sheet>
  );
}

function PasswordField({ field }: { field: Extract<FormField, { kind: 'password' }> }) {
  const [shown, setShown] = useState(field.shown ?? false);
  return (
    <View style={styles.password}>
      <Field
        label={field.label}
        value={field.value}
        placeholder={field.placeholder}
        help={field.help}
        problem={field.problem}
        secret={!shown}
        mono
        autoFocus={field.first}
        style={styles.fills}
        onChange={field.onChange}
      />
      <IconButton
        icon={shown ? EyeOffIcon : EyeIcon}
        label={shown ? 'Hide the password' : 'Show the password'}
        style={styles.beside}
        onPress={() => setShown(!shown)}
      />
      {field.renew && <Button label="New one" style={styles.beside} onPress={field.renew} />}
    </View>
  );
}

function FormInput({ field, half }: { field: FormField; half?: boolean }) {
  const style = half ? styles.fills : undefined;
  switch (field.kind) {
    case 'heading':
      return (
        <Words bold size={14} style={styles.heading}>
          {field.text}
        </Words>
      );
    case 'warning':
      return <Words tone="warning">{field.text}</Words>;
    case 'toggle':
      return <Toggle label={field.label} help={field.help} on={field.on} onChange={field.onChange} />;
    case 'text':
      return (
        <Field
          label={field.label}
          value={field.value}
          placeholder={field.placeholder}
          help={field.help}
          problem={field.problem}
          mono
          // Not over the rest of the form, with something in it already
          autoFocus={field.first && field.value === ''}
          style={style}
          onChange={field.onChange}
        />
      );
    case 'password':
      return <PasswordField field={field} />;
    case 'choice':
      return (
        <View style={[styles.asked, style]}>
          <Select label={field.label} value={field.value} options={field.options} disabled={field.disabled} onChange={field.onChange} />
          {(field.problem || field.help) && (
            <Words tone={field.problem ? 'danger' : 'muted'} size={12}>
              {field.problem || field.help}
            </Words>
          )}
        </View>
      );
  }
}

function fieldKey(field: FormField): string {
  return 'label' in field ? field.label : field.text;
}

function FormSheet({ form, onClose }: { form: Form; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Sheet
      title={form.title}
      open
      onClose={onClose}
      footer={
        <>
          {/* In sight however long the form is */}
          {(form.risk || form.error) && (
            <View style={styles.warnings}>
              {form.risk && <Words tone="warning">{form.risk}</Words>}
              {form.error && <Words tone="danger">{form.error}</Words>}
            </View>
          )}
          <Button label={form.submitLabel} kind={form.risk ? 'danger' : 'primary'} disabled={form.busy} onPress={form.submit} />
        </>
      }
    >
      {form.about && (
        <View style={styles.line}>
          <NetworkIcon signal={form.about.signal} icon={null} size={16} color={theme.textMuted} />
          <Words size={12.5} tone="muted">
            {form.about.text}
          </Words>
        </View>
      )}
      {form.fields.map((field) =>
        Array.isArray(field) ? (
          <View key={field.map(fieldKey).join()} style={styles.row}>
            {field.map((one) => (
              <FormInput key={fieldKey(one)} field={one} half />
            ))}
          </View>
        ) : (
          <FormInput key={fieldKey(field)} field={field} />
        ),
      )}
    </Sheet>
  );
}

interface Shown<Request> {
  request: Request;
  state: PageState;
  onClose: () => void;
}

function JoinSheet({ request, state, onClose }: Shown<JoinRequest>) {
  return <FormSheet form={useJoinForm(state, request, onClose, 'phone')} onClose={onClose} />;
}

function ConnectionSheet({ request, state, onClose }: Shown<ConnectionRequest>) {
  return <FormSheet form={useConnectionForm(state, request, onClose, 'phone')} onClose={onClose} />;
}

function Copy({ text, what }: { text: string; what: string }) {
  return <IconButton icon={CopyIcon} label={`Copy the ${what}`} onPress={() => void copyText(text).then(() => notify(`Copied the ${what}`))} />;
}

function ShareSheet({ connection, onClose }: { connection: NetworkConnection; onClose: () => void }) {
  const { network, error } = useShare(connection);
  const [shown, setShown] = useState(false);
  const code = useMemo(() => (network?.qr ? qrPath(network.qr) : null), [network]);
  return (
    <Sheet title={`Share ${connection.ssid || connection.name}`} open onClose={onClose}>
      {!network && <Message text={error ?? 'Reading the password…'} error={error !== null} />}
      {network && code && (
        <View style={styles.code}>
          <View accessible accessibilityRole="image" accessibilityLabel={`QR code to join ${network.ssid}`} style={styles.white}>
            <Svg width={QR} height={QR} viewBox={`0 0 ${code.size} ${code.size}`}>
              <Rect width={code.size} height={code.size} fill="#fff" />
              <Path d={code.d} fill="#000" />
            </Svg>
          </View>
          <Words size={12.5} tone="muted">
            Point another phone’s camera at it to join {network.ssid}
          </Words>
        </View>
      )}
      {network && (
        <>
          <View style={styles.shared}>
            <Words tone="muted" style={styles.name}>
              Network
            </Words>
            <Words selectable style={styles.fills}>
              {network.ssid}
            </Words>
            <Copy text={network.ssid} what="network’s name" />
          </View>
          <View style={styles.shared}>
            <Words tone="muted" style={styles.name}>
              Security
            </Words>
            <Words style={styles.fills}>{network.security}</Words>
          </View>
          {network.password !== null && (
            <View style={styles.shared}>
              <Words tone="muted" style={styles.name}>
                Password
              </Words>
              {network.unreadable ? (
                <Words tone="muted" style={styles.fills}>
                  {network.unreadable}
                </Words>
              ) : (
                <>
                  <Words mono style={styles.fills}>
                    {shown ? network.password : '•'.repeat(Math.min(16, network.password.length))}
                  </Words>
                  <IconButton
                    icon={shown ? EyeOffIcon : EyeIcon}
                    label={shown ? 'Hide the password' : 'Show the password'}
                    onPress={() => setShown(!shown)}
                  />
                  <Copy text={network.password} what="password" />
                </>
              )}
            </View>
          )}
        </>
      )}
    </Sheet>
  );
}

export function NetworkSheet({ request, ...props }: Shown<DialogRequest>) {
  switch (request.kind) {
    case 'join':
    case 'password':
      return <JoinSheet request={request} {...props} />;
    case 'create':
    case 'edit':
      return <ConnectionSheet request={request} {...props} />;
    case 'share':
      return <ShareSheet connection={request.connection} onClose={props.onClose} />;
  }
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  facts: { gap: 7, paddingHorizontal: 4 },
  part: { marginTop: 8, paddingHorizontal: 4 },
  fact: { flexDirection: 'row', gap: 10 },
  name: { width: 92 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  value: { flexShrink: 1 },
  heading: { marginTop: 8 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 4 },
  asked: { gap: 4 },
  row: { flexDirection: 'row', gap: 10 },
  warnings: { width: '100%', gap: 6 },
  password: { flexDirection: 'row', gap: 4 },
  // In line with the field, under its label
  beside: { marginTop: 21, height: 42 },
  code: { alignItems: 'center', gap: 10, paddingVertical: 6 },
  white: { padding: 4, borderRadius: 8, backgroundColor: '#fff' },
  shared: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 4 },
});
