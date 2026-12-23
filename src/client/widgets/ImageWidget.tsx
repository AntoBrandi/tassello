// A static image: a file of the robot (a path, or picked by browsing it), a
// package's (package://), or one uploaded from a page. Reloaded every few
// seconds if asked, for images the robot rewrites.

import { useEffect, useState } from 'react';

import { image, useImage, type ImageConfig } from './image.ts';
import { defineWidget, type WidgetProps } from './types.ts';

function ImageWidget({ config }: WidgetProps<ImageConfig>) {
  const { url, version, problem } = useImage(config);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);

  if (!url || problem) {
    return <div className={`widget-message${problem?.error ? ' error' : ''}`}>{problem?.text}</div>;
  }
  // The server revalidates: an unchanged image is not downloaded again
  const src = version ? `${url}${url.includes('?') ? '&' : '?'}v=${version}` : url;
  return (
    <div className="image-viewer">
      <img
        src={src}
        alt={config.image}
        style={{ objectFit: config.fit }}
        className={failed ? 'failed' : undefined}
        onLoad={() => setFailed(false)}
        onError={() => setFailed(true)}
      />
      {failed && <div className="widget-message error image-viewer-error">Cannot load {config.image}</div>}
    </div>
  );
}

export const imageWidget = defineWidget<ImageConfig>({ ...image, component: ImageWidget });
