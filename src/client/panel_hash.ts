// The panel shown, in the page's URL: #/<panel id>, or #/<panel id>@<robot>
// for its robot chosen when viewing (src/shared/robots.ts)

export function parseHash(hash: string): { panelId: string; robot: string | null } {
  const text = decodeURIComponent(hash.replace(/^#\/?/, ''));
  const at = text.lastIndexOf('@');
  return at < 0 ? { panelId: text, robot: null } : { panelId: text.slice(0, at), robot: text.slice(at + 1) || null };
}

export function panelHash(panelId: string, robot: string | null = null): string {
  return `#/${encodeURIComponent(panelId)}${robot ? `@${encodeURIComponent(robot)}` : ''}`;
}
