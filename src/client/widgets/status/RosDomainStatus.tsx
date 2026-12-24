// The ROS domain (ROS_DOMAIN_ID) the panel's widgets reach: the panel's own,
// or the server's (see src/server/domains.ts), as the widget's connection was
// told by the server.

import { NodesIcon } from '../../icons.tsx';
import { useConnection, useConnectionStatus } from '../../target.tsx';
import { defineStatusWidget, type StatusWidgetProps } from '../types.ts';
import { domainReading } from './model.ts';
import { StatusReadout } from './StatusReadout.tsx';
import { rosDomainStatus, type RosDomainStatusConfig } from './status_widgets.ts';

function RosDomainStatus({ config }: StatusWidgetProps<RosDomainStatusConfig>) {
  // The domain comes with the connection: it changes when it connects again
  const connection = useConnection();
  const status = useConnectionStatus();
  const reading = domainReading(status === 'open', connection.domainId, connection.serverDomainId, config.markOther);
  return (
    <StatusReadout
      icon={<NodesIcon width={16} height={16} />}
      value={reading.value}
      label={config.label.trim() || undefined}
      tone={reading.tone}
      title={reading.title}
      narrow="value"
    />
  );
}

export const rosDomainStatusWidget = defineStatusWidget<RosDomainStatusConfig>({ ...rosDomainStatus, component: RosDomainStatus });
