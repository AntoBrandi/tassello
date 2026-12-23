// The page's Web Page (src/client/widgets/web_page): on phones, a card that
// opens it in the phone's browser. What the widgets' code draws in is not to
// show other sites.

import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { host } from 'tassello/host';

import { ExternalLinkIcon, GlobeIcon } from '../../../src/client/icons.tsx';
import { resolveAddress, shortAddress } from '../../../src/client/widgets/web_page/model.ts';
import { webPage, type WebPageConfig } from '../../../src/client/widgets/web_page/web_page.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Button, Words } from '../parts.tsx';
import { Message } from '../panels/Reached.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

function WebPageWidget({ config }: WidgetProps<WebPageConfig>) {
  const theme = useTheme();
  const address = useMemo(() => {
    const robot = host.robot.address;
    const page = new URL(robot.startsWith('https://') ? robot : `http://${robot}`);
    return resolveAddress(config.address, { href: page.href, origin: page.origin, protocol: page.protocol, hostname: page.hostname });
  }, [config.address]);
  if (!config.address.trim()) {
    return <Message text="No address: set one in edit mode" />;
  }
  if (address.kind === 'invalid') {
    return <Message text={address.reason} error />;
  }
  return (
    <View style={styles.card}>
      <Icon of={GlobeIcon} size={22} color={theme.textMuted} />
      <Words mono size={12} tone="muted" lines={2} style={styles.address}>
        {shortAddress(address.url)}
      </Words>
      <Button icon={ExternalLinkIcon} label="Open" title={`Open ${shortAddress(address.url)}`} onPress={() => host.openUrl(address.url)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 10 },
  address: { textAlign: 'center' },
});

export const webPageWidget = defineWidget<WebPageConfig>({ ...webPage, component: WebPageWidget });
