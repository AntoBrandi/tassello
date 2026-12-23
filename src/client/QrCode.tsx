// A QR code, as phones' cameras read it: null for a text too long for one
// (see widgets/networking/qr.ts).

import { useMemo } from 'react';

import { qrCode } from './widgets/networking/qr.ts';

// Dark on white whatever the theme, with the quiet zone readers need
export function QrCode({ text, label }: { text: string; label: string }) {
  const path = useMemo(() => {
    const modules = qrCode(text);
    if (!modules) {
      return null;
    }
    // A rectangle per run of dark modules of a row
    let d = '';
    modules.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) {
          continue;
        }
        let run = 1;
        while (x + run < row.length && row[x + run]) {
          run++;
        }
        d += `M${x + 4} ${y + 4}h${run}v1h-${run}z`;
        x += run - 1;
      }
    });
    return { d, size: modules.length + 8 };
  }, [text]);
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
