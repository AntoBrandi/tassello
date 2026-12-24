// The Web Page widget but for its drawing: its properties

import { GlobeIcon } from '../../icons.tsx';
import type { WidgetBase } from '../types.ts';

export interface WebPageConfig {
  address: string;
  zoom: number;
  addressBar: boolean;
}

export const webPage: WidgetBase<WebPageConfig> = {
  type: 'web-page',
  name: 'Web Page',
  description: 'Another web page in the panel: a server’s interface, e.g. the router’s, a camera’s, Grafana or Foxglove.',
  icon: GlobeIcon,
  defaultSize: { w: 8, h: 6 },
  minSize: { w: 2, h: 2 },
  properties: [
    {
      key: 'address',
      label: 'Address',
      kind: 'string',
      default: '',
      placeholder: 'http://192.168.1.20/  or  :8081/',
      help:
        'http(s)://…, or :<port>/… for a server of the robot: on the host this dashboard was opened by, so that ' +
        'it works from any network. Sites that refuse to be shown inside other pages open in a new tab',
    },
    {
      key: 'zoom',
      label: 'Zoom (%)',
      kind: 'number',
      default: 100,
      min: 25,
      max: 200,
      step: 5,
      help: 'Under 100 fits more of a page made for a large screen',
    },
    {
      key: 'addressBar',
      label: 'Address bar',
      kind: 'boolean',
      default: true,
      help: 'The address, with buttons to reload the page and to open it in a new tab',
    },
  ],
};
