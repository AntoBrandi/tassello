// The nodes a behavior tree editor adds, by kind: BT.CPP's, Nav2's, the
// libraries', the file's own models and subtrees, and the nodes the file uses
// that none of them knows

import { guessKind, type BtNodeModel, type BtPortModel } from '../../../shared/bt_nodes.ts';
import type { BtNodeKind } from '../../../shared/protocol.ts';
import { nodeType, treeSource, type Catalog, type TreeEntry } from './editor_model.ts';
import { isNode, type XmlNode } from './xml_document.ts';

export interface PaletteItem {
  model: BtNodeModel;
  // Where it comes from
  library: string;
}

export interface PaletteGroup {
  kind: BtNodeKind;
  title: string;
  items: PaletteItem[];
}

const GROUPS: { kind: BtNodeKind; title: string }[] = [
  { kind: 'control', title: 'Controls' },
  { kind: 'decorator', title: 'Decorators' },
  { kind: 'action', title: 'Actions' },
  { kind: 'condition', title: 'Conditions' },
  { kind: 'subtree', title: 'Subtrees' },
];

// For the tree shown, which is no subtree of its own
export function paletteItems(catalog: Catalog, trees: TreeEntry[], shown: string | undefined): PaletteItem[] {
  const known: PaletteItem[] = [...catalog.byId.values()].map(({ model, library }) => ({ model, library }));
  const subtrees = catalog.trees
    .filter((id) => id !== shown)
    .map((id) => {
      const file = catalog.treeFiles.get(id);
      return {
        model: { id, kind: 'subtree' as const, ports: [], description: file ? `In ${file}` : 'A tree of this file' },
        library: treeSource(catalog, id),
      };
    });
  // Used in the file, known by no library
  const unknown = new Map<string, PaletteItem>();
  const visit = (node: XmlNode, depth: number) => {
    const type = nodeType(node);
    if (depth > 1 && type !== 'SubTree' && !catalog.byId.has(type) && !unknown.has(type)) {
      const children = node.children.filter(isNode).length;
      unknown.set(type, {
        model: { id: type, kind: guessKind(type, children), ports: [], description: 'Used in this file, in no library' },
        library: 'Used here',
      });
    }
    node.children.forEach((child) => isNode(child) && visit(child, depth + 1));
  };
  trees.forEach((entry) => visit(entry.node, 1));
  return [...known, ...subtrees, ...unknown.values()];
}

// Those with all the words searched, by kind; the names starting with what is
// searched first. kinds: these only, in their order
export function groupItems(items: readonly PaletteItem[], query: string, kinds?: readonly BtNodeKind[]): PaletteGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = ({ model, library }: PaletteItem) => {
    const text = `${model.id} ${library} ${model.description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const rank = ({ model }: PaletteItem) => (words.length > 0 && model.id.toLowerCase().startsWith(words[0]) ? 0 : 1);
  const groups = kinds ? kinds.map((kind) => GROUPS.find((group) => group.kind === kind)!) : GROUPS;
  return groups
    .map((group) => ({
      ...group,
      items: items
        .filter((item) => item.model.kind === group.kind && matches(item))
        .sort((a, b) => rank(a) - rank(b) || a.model.id.localeCompare(b.model.id)),
    }))
    .filter((group) => group.items.length > 0);
}

function portText({ name, direction, default: value }: BtPortModel): string {
  return `${direction === 'output' ? '→ ' : ''}${name}${value !== null ? ` = ${value}` : ''}`;
}

export function portsText({ ports }: BtNodeModel): string {
  return ports.length > 0 ? `Ports: ${ports.map(portText).join(', ')}` : '';
}

// Of the kinds a node may be wrapped in, or replaced with
export function pickerKinds(picker: 'wrap' | 'replace', kind: BtNodeKind | null): BtNodeKind[] {
  if (picker === 'wrap') {
    return ['decorator', 'control'];
  }
  return kind === 'control' || kind === 'decorator' ? [kind] : ['action', 'condition'];
}
