// A QR code, as phones' cameras read it: null for a text too long for one
// (see widgets/networking/qr.ts).

import { useMemo } from 'react';

import { qrPath } from './widgets/networking/qr.ts';

// Dark on white whatever the theme
export function QrCode({ text, label }: { text: string; label: string }) {
  const path = useMemo(() => qrPath(text), [text]);
  if (!path) {
    return null;
  }
  return (
    <svg className="qr-code" viewBox={`0 0 ${path.size} ${path.size}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}
