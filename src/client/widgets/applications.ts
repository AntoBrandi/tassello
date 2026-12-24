// The application manager but for its drawing: its properties, the services,
// started, stopped and restarted, and their output

import { useEffect, useState } from 'react';

import type { ServiceInfo, ServiceVerb, ServicesUpdate } from '../../shared/protocol.ts';
import { LOCAL_ROBOT } from '../../shared/robots.ts';
import { AppsIcon } from '../icons.tsx';
import { notify } from '../notifications.tsx';
import { useConnection } from '../target.tsx';
import type { WidgetBase } from './types.ts';

export interface ApplicationsConfig {
  services: string;
  confirmStop: boolean;
}

// Kept in the page, the latest
const OUTPUT_LIMIT = 16_000;

const VERBS: Record<ServiceVerb, string> = { start: 'Starting…', stop: 'Stopping…', restart: 'Restarting…' };

function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) {
    return `${s} s`;
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)} min`;
  }
  if (s < 86400) {
    return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  }
  return `${Math.floor(s / 86400)} d`;
}

export type ServiceTone = 'on' | 'busy' | 'failed' | 'off';

// Its state, in words, and its colour
function describe(service: ServiceInfo, now: number): { text: string; tone: ServiceTone } {
  const since = service.since ? ` · ${duration(now - service.since)}` : '';
  if (service.load === 'not-found') {
    return { text: 'Not installed', tone: 'off' };
  }
  switch (service.active) {
    case 'active':
      return service.sub === 'running'
        ? { text: `Running${since}`, tone: 'on' }
        : { text: `Active (${service.sub})${since}`, tone: 'on' };
    case 'activating':
      return { text: 'Starting…', tone: 'busy' };
    case 'deactivating':
      return { text: 'Stopping…', tone: 'busy' };
    case 'reloading':
      return { text: 'Reloading…', tone: 'busy' };
    case 'failed':
      return { text: `Failed (${service.result})${since}`, tone: 'failed' };
    default:
      return { text: 'Stopped', tone: 'off' };
  }
}

// "myrobot-laser.service" -> "laser", for the name "myrobot"
function shortName(unit: string, pattern: string): string {
  const name = unit.replace(/\.service$/, '');
  const prefix = pattern.trim().replace(/[*?[].*$/, '').replace(/\.service$/, '');
  const short = prefix && name.startsWith(prefix) ? name.slice(prefix.length).replace(/^[-_.]+/, '') : '';
  return short || name;
}

// The end of what it wrote, as it writes
export function useServiceOutput({ unit, scope }: ServiceInfo): string {
  const connection = useConnection();
  const [text, setText] = useState('');
  useEffect(() => {
    setText('');
    return connection.subscribeLogs({ unit, scope }, ({ text: chunk, reset }) =>
      setText((shown) => (reset ? chunk : shown + chunk).slice(-OUTPUT_LIMIT)),
    );
  }, [connection, unit, scope]);
  return text;
}

export interface ShownService {
  id: string;
  service: ServiceInfo;
  name: string;
  tags: string[];
  state: { text: string; tone: ServiceTone };
  running: boolean;
  // Being started, stopped or restarted
  busy: boolean;
}

// problem: why there are none
export function useApplications(
  config: ApplicationsConfig,
  confirm: (question: { title: string; message: string; confirmLabel: string; danger: boolean }) => Promise<boolean>,
): {
  services: ShownService[];
  problem: { text: string; error: boolean } | null;
  act: (service: ServiceInfo, verb: ServiceVerb) => Promise<void>;
} {
  const connection = useConnection();
  const [update, setUpdate] = useState<ServicesUpdate | null>(null);
  // Units with a start, stop or restart under way, and which
  const [pending, setPending] = useState<Record<string, ServiceVerb>>({});
  const [, setTick] = useState(0);

  const pattern = config.services.trim();
  useEffect(() => {
    setUpdate(null);
    if (!pattern) {
      return;
    }
    return connection.subscribeServices({ pattern }, setUpdate);
  }, [connection, pattern]);

  // Ticks the durations
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const key = (service: ServiceInfo) => `${service.scope} ${service.unit}`;

  const act = async (service: ServiceInfo, verb: ServiceVerb) => {
    const name = shortName(service.unit, pattern);
    if (verb !== 'start' && config.confirmStop) {
      const confirmed = await confirm({
        title: `${verb === 'stop' ? 'Stop' : 'Restart'} ${name}?`,
        message: service.self
          ? connection.target.robot === LOCAL_ROBOT
            ? 'This is the dashboard itself: the page loses its server until it is running again.'
            : 'This is the robot’s Tassello: its widgets here lose it until it is running again.'
          : `${service.unit}: ${service.description}`,
        confirmLabel: verb === 'stop' ? 'Stop' : 'Restart',
        danger: true,
      });
      if (!confirmed) {
        return;
      }
    }
    setPending((current) => ({ ...current, [key(service)]: verb }));
    const error = await connection.serviceAction(service.unit, service.scope, verb);
    setPending(({ [key(service)]: _, ...rest }) => rest);
    if (error) {
      notify(`Could not ${verb} ${name}: ${error}`, 'error');
    }
  };

  const services = update?.services ?? [];
  const scopes = new Set(services.map((service) => service.scope));
  const now = connection.serverNow();
  return {
    services: services.map((service) => {
      const id = key(service);
      const verb = pending[id];
      return {
        id,
        service,
        name: shortName(service.unit, pattern),
        tags: [
          service.self ? 'this dashboard' : '',
          service.enabled === 'enabled' ? 'at boot' : '',
          scopes.size > 1 ? service.scope : '',
        ].filter(Boolean),
        state: verb ? { text: VERBS[verb], tone: 'busy' } : describe(service, now),
        running: ['active', 'activating', 'reloading'].includes(service.active),
        busy: !!verb,
      };
    }),
    problem: !pattern
      ? { text: 'No services: set their name in edit mode', error: false }
      : !update
        ? { text: 'Listing the services…', error: false }
        : services.length === 0
          ? { text: update.error ?? `No service matches “${pattern}”`, error: !!update.error }
          : null,
    act,
  };
}

export const applications: WidgetBase<ApplicationsConfig> = {
  type: 'applications',
  name: 'Application Manager',
  description: 'The robot’s systemd services: their state, start and stop them, see their output.',
  icon: AppsIcon,
  defaultSize: { w: 6, h: 6 },
  minSize: { w: 4, h: 2 },
  roomy: true,
  properties: [
    {
      key: 'services',
      label: 'Services',
      kind: 'string',
      default: '',
      placeholder: 'myrobot',
      help: 'The start of their names (myrobot: myrobot*.service), or a glob (myrobot-nav*)',
    },
    {
      key: 'confirmStop',
      label: 'Ask before stopping',
      kind: 'boolean',
      default: true,
      help: 'And before restarting',
    },
  ],
};
