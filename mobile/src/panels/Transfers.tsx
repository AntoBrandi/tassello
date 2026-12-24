// The files going between the phone and the robot, under the panels

import { StyleSheet, View } from 'react-native';

import { CloseIcon, DownloadIcon, UploadIcon } from '../../../src/client/icons.tsx';
import { IconButton, Words } from '../parts.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';
import { transferText, useTransfers } from '../transfers.ts';

export function Transfers() {
  const theme = useTheme();
  return useTransfers().map((transfer) => (
    <View key={transfer.id} style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Icon of={transfer.toRobot ? UploadIcon : DownloadIcon} size={18} color={theme.accent} />
      <Words lines={1} style={styles.name}>
        {transfer.name}
      </Words>
      <Words size={12.5} tone="muted">
        {transferText(transfer)}
      </Words>
      <IconButton icon={CloseIcon} label={`Stop with ${transfer.name}`} onPress={transfer.cancel} />
    </View>
  ));
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingLeft: 14, paddingRight: 4, borderTopWidth: 1 },
  name: { flex: 1 },
});
