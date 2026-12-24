// The page's Application Manager (src/client/widgets/applications.ts), drawn
// natively: a service's output is in a sheet

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ServiceInfo } from '../../../src/shared/protocol.ts';
import { PlayIcon, RefreshIcon, StopIcon, TerminalIcon } from '../../../src/client/icons.tsx';
import {
  applications,
  useApplications,
  useServiceOutput,
  type ApplicationsConfig,
  type ServiceTone,
} from '../../../src/client/widgets/applications.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { useDialogs } from '../panels/dialogs.tsx';
import { Message } from '../panels/Reached.tsx';
import { Dot, IconButton, Output, Scroll, Tag, Words, type Tone } from '../parts.tsx';
import { Sheet } from '../sheet.tsx';
import { useTheme } from '../theme.ts';

const TONES: Record<ServiceTone, Tone> = { on: 'success', busy: 'warning', failed: 'danger', off: 'muted' };

function ApplicationsWidget({ config }: WidgetProps<ApplicationsConfig>) {
  const theme = useTheme();
  const { services, problem, act } = useApplications(config, useDialogs().confirm);
  // Whose output is shown
  const [open, setOpen] = useState<string | null>(null);
  const shown = services.find(({ id }) => id === open);
  if (problem) {
    return <Message text={problem.text} error={problem.error} />;
  }
  return (
    <>
      <Scroll contentContainerStyle={styles.list}>
        {services.map(({ id, service, name, tags, state, running, busy }, i) => (
          <View key={id} style={[styles.row, i > 0 && { borderTopWidth: 1, borderColor: theme.border }]}>
            <Dot tone={TONES[state.tone]} />
            <View style={styles.text}>
              <View style={styles.name}>
                <Words bold size={14} lines={1} title={`${name}, ${service.description}`} style={styles.shrinks}>
                  {name}
                </Words>
                {tags.map((tag) => (
                  <Tag key={tag} text={tag} />
                ))}
              </View>
              <Words size={12} lines={1} tone={TONES[state.tone]}>
                {state.text}
              </Words>
            </View>
            {running ? (
              <>
                <IconButton icon={RefreshIcon} label={`Restart ${name}`} disabled={busy} onPress={() => void act(service, 'restart')} />
                <IconButton icon={StopIcon} tone="danger" label={`Stop ${name}`} disabled={busy} onPress={() => void act(service, 'stop')} />
              </>
            ) : (
              <IconButton
                icon={PlayIcon}
                tone="success"
                label={`Start ${name}`}
                disabled={busy || service.load === 'not-found'}
                onPress={() => void act(service, 'start')}
              />
            )}
            <IconButton icon={TerminalIcon} label={`Output of ${name}`} onPress={() => setOpen(id)} />
          </View>
        ))}
      </Scroll>
      <Sheet title={shown?.name ?? ''} tall open={shown !== undefined} onClose={() => setOpen(null)}>
        {shown && <ServiceOutput service={shown.service} />}
      </Sheet>
    </>
  );
}

function ServiceOutput({ service }: { service: ServiceInfo }) {
  return <Output text={useServiceOutput(service) || 'No output yet'} style={styles.output} />;
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54 },
  text: { flex: 1, gap: 1 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  shrinks: { flexShrink: 1 },
  output: { flex: 1 },
});

export const applicationsWidget = defineWidget<ApplicationsConfig>({ ...applications, component: ApplicationsWidget });
