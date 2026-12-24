// What a menu offers: a page's (ContextMenu), or a phone's (mobile/src/fields.tsx)

export interface MenuItem {
  label: string;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
  // A line above it
  separated?: boolean;
  keys?: string;
  // Only when the toolbar has no room for it
  narrow?: boolean;
}
