import assert from 'node:assert/strict';
import { test } from 'node:test';

import { behaviorTrees, buildCatalog } from './editor_model.ts';
import { groupItems, paletteItems, pickerKinds, portsText } from './palette.ts';
import { parseDocument } from './xml_document.ts';

const DOC = parseDocument(`<root BTCPP_format="4">
  <BehaviorTree ID="Main"><Sequence><Spin/><Mine speed="1"><Wait/></Mine><SubTree ID="Recover"/></Sequence></BehaviorTree>
  <BehaviorTree ID="Recover"><Sequence><Spin/></Sequence></BehaviorTree>
</root>`);
const CATALOG = buildCatalog(
  DOC,
  [
    {
      name: 'Nav2',
      file: '/nav2.xml',
      models: [
        { id: 'Round', kind: 'control', ports: [], description: 'One after the other' },
        { id: 'Limiter', kind: 'decorator', ports: [], description: '' },
        {
          id: 'Wait',
          kind: 'action',
          ports: [
            { name: 'duration', direction: 'input', type: 'double', default: '1.0', description: '' },
            { name: 'error', direction: 'output', type: '', default: null, description: '' },
          ],
          description: 'Waits before the next',
        },
      ],
    },
  ],
  [{ id: 'Dock', file: '/trees/dock.xml' }],
);
const ITEMS = paletteItems(CATALOG, behaviorTrees(DOC), 'Main');
// But BT.CPP's own
const ids = (groups: ReturnType<typeof groupItems>) =>
  groups.flatMap(({ title, items }) => {
    const others = items.filter(({ library }) => library !== 'BT.CPP').map(({ model }) => model.id);
    return others.length > 0 ? [`${title}: ${others.join(' ')}`] : [];
  });

test('the palette has the libraries’ nodes, the other trees and the nodes used that none knows', () => {
  assert.deepEqual(ids(groupItems(ITEMS, '')), ['Controls: Round', 'Decorators: Limiter Mine', 'Actions: Spin Wait', 'Subtrees: Dock Recover']);
  const library = (id: string) => ITEMS.find(({ model }) => model.id === id)!.library;
  assert.deepEqual(['Sequence', 'Spin', 'Recover', 'Dock'].map(library), ['BT.CPP', 'Used here', 'This file', 'dock.xml']);
});

test('a search takes every word, and puts first the names that start with it', () => {
  assert.deepEqual(ids(groupItems(ITEMS, 'WAITS next')), ['Actions: Wait']);
  assert.deepEqual(groupItems(ITEMS, 'nothing such'), []);
  assert.deepEqual(ids(groupItems(ITEMS, 'used here')), ['Decorators: Mine', 'Actions: Spin']);
  assert.deepEqual(ids(groupItems(ITEMS, '', pickerKinds('wrap', 'action'))), ['Decorators: Limiter Mine', 'Controls: Round']);
  assert.equal(groupItems(ITEMS, 'fallback')[0].items[0].model.id, 'Fallback');
});

test('a node is replaced with one that takes as many children', () => {
  assert.deepEqual(pickerKinds('replace', 'control'), ['control']);
  assert.deepEqual(pickerKinds('replace', 'condition'), ['action', 'condition']);
});

test('ports in words', () => {
  assert.equal(portsText(CATALOG.byId.get('Wait')!.model), 'Ports: duration = 1.0, → error');
  assert.equal(portsText(CATALOG.byId.get('Round')!.model), '');
});
