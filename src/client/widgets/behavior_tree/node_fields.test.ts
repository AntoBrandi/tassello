import assert from 'node:assert/strict';
import { test } from 'node:test';

import { behaviorTrees, buildCatalog, treeGraph } from './editor_model.ts';
import { attributeProblem, nodeFields, treeIdProblem } from './node_fields.ts';
import { isNode, parseDocument } from './xml_document.ts';

function fieldsOf(xml: string, format: 3 | 4 = 4) {
  const doc = parseDocument(`<root BTCPP_format="${format}"><BehaviorTree ID="Main">${xml}</BehaviorTree>
    <BehaviorTree ID="Recover"><Spin/></BehaviorTree>
    <TreeNodesModel><Action ID="Follow">
      <input_port name="path">The path</input_port><input_port name="speed" default="0.5"/><output_port name="error"/>
    </Action></TreeNodesModel></root>`);
  const catalog = buildCatalog(doc, [], []);
  const [main] = behaviorTrees(doc);
  const element = main.node.children.find(isNode)!;
  const graph = treeGraph(main.node, catalog);
  return { element, fields: nodeFields(graph.nodes[1], element, catalog, format) };
}

test('a node has its name, its model’s ports and its other attributes', () => {
  const { element, fields } = fieldsOf('<Follow path="{path}" extra="1" _skipIf="a"/>');
  assert.deepEqual(fields.name, { value: '', placeholder: 'Follow' });
  assert.equal(fields.tree, null);
  assert.deepEqual(
    fields.ports.map(({ model, value, placeholder }) => [model.name, value, placeholder]),
    [['path', '{path}', ''], ['speed', '', '0.5 (default)'], ['error', '', '{error}']],
  );
  assert.deepEqual(fields.others, [{ name: 'extra', value: '1' }, { name: '_skipIf', value: 'a' }]);
  assert.ok(fields.suggestions.includes('speed') && fields.suggestions.includes('_while'));
  assert.ok(!fields.suggestions.includes('path') && !fields.suggestions.includes('_skipIf'));
  assert.equal(attributeProblem('extra', element, fields), 'It has it already');
  assert.equal(attributeProblem('name', element, fields), 'It has it already');
  assert.equal(attributeProblem('2nd', element, fields), 'Not an attribute name');
  assert.equal(attributeProblem('ID', element, fields), null);
});

test('a subtree has its tree, also one that is not there, and its remapping', () => {
  const { element, fields } = fieldsOf('<SubTree ID="Gone" _autoremap="true" goal="{goal}"/>');
  assert.deepEqual([fields.tree?.value, fields.tree?.options], ['Gone', ['Gone', 'Main', 'Recover']]);
  assert.deepEqual([fields.tree?.remap.attribute, fields.tree?.remap.on], ['_autoremap', true]);
  assert.deepEqual(fields.others, [{ name: 'goal', value: '{goal}' }]);
  assert.equal(attributeProblem('_autoremap', element, fields), 'It has it already');
  const { fields: old } = fieldsOf('<SubTree ID="Recover"/>', 3);
  assert.deepEqual([old.tree?.remap.attribute, old.tree?.remap.on, old.suggestions], ['__shared_blackboard', false, []]);
});

test('a tree’s ID is its own', () => {
  assert.equal(treeIdProblem('', []), 'A tree needs an ID');
  assert.equal(treeIdProblem('Main', ['Main']), 'Another tree has it');
  assert.equal(treeIdProblem('Other', ['Main']), null);
});
