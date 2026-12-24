// What is filled in of a behavior tree's node: its name, the ports of its
// model, its other attributes, and those it may be given

import type { BtPortModel } from '../../../shared/bt_nodes.ts';
import type { Catalog, GraphNode } from './editor_model.ts';
import type { XmlNode } from './xml_document.ts';

// BT.CPP 4's scripts run before and after any node
const SCRIPT_ATTRIBUTES = ['_skipIf', '_successIf', '_failureIf', '_while', '_onSuccess', '_onFailure', '_onHalted', '_post'];
export const DIRECTIONS: Record<BtPortModel['direction'], string> = { input: 'in', output: 'out', inout: 'in/out' };

const ATTRIBUTE_NAME = /^[A-Za-z_:][-\w:.]*$/;

export interface NodeFields {
  name: { value: string; placeholder: string };
  // Of a subtree: which tree it is, those it may be, and whether its ports
  // are the tree's of the same names
  tree: { value: string; options: string[]; remap: { attribute: string; on: boolean; label: string } } | null;
  // Of its model
  ports: { model: BtPortModel; value: string; placeholder: string }[];
  others: { name: string; value: string }[];
  // Names of attributes it may be given
  suggestions: string[];
}

export function nodeFields(node: GraphNode, element: XmlNode, catalog: Catalog, format: 3 | 4): NodeFields {
  const { attributes } = element;
  const subtree = node.kind === 'subtree';
  const remap = format === 4 ? '_autoremap' : '__shared_blackboard';
  const ports = node.model?.model.ports ?? [];
  const id = attributes.ID ?? '';
  // Shown apart from the other attributes
  const special = new Set(['name', ...(subtree ? ['ID', remap] : []), ...ports.map((port) => port.name)]);
  return {
    name: { value: attributes.name ?? '', placeholder: subtree ? id : node.type },
    tree: subtree
      ? {
          value: id,
          options: catalog.trees.includes(id) ? catalog.trees : [id, ...catalog.trees],
          remap: {
            attribute: remap,
            on: attributes[remap] === 'true',
            label:
              format === 4
                ? 'Its ports those of this tree’s blackboard of the same names (_autoremap)'
                : 'Shares this tree’s blackboard (__shared_blackboard)',
          },
        }
      : null,
    ports: ports.map((model) => ({
      model,
      value: attributes[model.name] ?? '',
      placeholder: model.default !== null ? `${model.default} (default)` : model.direction === 'input' ? '' : `{${model.name}}`,
    })),
    others: Object.keys(node.ports)
      .filter((name) => !special.has(name))
      .map((name) => ({ name, value: attributes[name] ?? '' })),
    suggestions: [...ports.map((port) => port.name), ...(format === 4 ? SCRIPT_ATTRIBUTES : [])].filter((name) => !(name in node.ports)),
  };
}

// Why an attribute cannot have the name, null if it can
export function attributeProblem(name: string, { attributes }: XmlNode, fields: NodeFields): string | null {
  if (!ATTRIBUTE_NAME.test(name)) {
    return 'Not an attribute name';
  }
  return name in attributes || name === 'name' || (fields.tree && (name === 'ID' || name === fields.tree.remap.attribute)) ? 'It has it already' : null;
}

// Why a tree cannot have the ID, null if it can. others: the file's
export function treeIdProblem(id: string, others: readonly string[]): string | null {
  return !id ? 'A tree needs an ID' : others.includes(id) ? 'Another tree has it' : null;
}
