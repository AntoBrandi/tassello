import assert from 'node:assert/strict';
import { test } from 'node:test';

import { XmlParser } from './xml.ts';

const parse = (text: string) => new XmlParser().parseFromString(text);
const errorOf = (text: string) => parse(text).getElementsByTagName('parsererror')[0]?.textContent;

test('a robot’s description', () => {
  const document = parse(`<?xml version="1.0"?>
<!DOCTYPE robot [ <!ENTITY a "b>"> ]>
<!-- a <robot> -->
<robot name='arm "1"' xmlns:xacro="http://x">
  <material name="grey"><color rgba="0.5 0.5 0.5 1"/></material>
  <link name="a&amp;b"/>
  <link name = "c>d" >
    <visual><material name="grey" /></visual>
  </link>
  <joint name="j" type="fixed"><child link="c>d"/></joint>
</robot>
`);
  const robot = document.children[0];
  assert.equal(document.documentElement, robot);
  assert.equal(robot.getAttribute('name'), 'arm "1"');
  assert.deepEqual(robot.children.map(({ nodeName }) => nodeName), ['material', 'link', 'link', 'joint']);
  assert.deepEqual(robot.getElementsByTagName('link').map((link) => link.getAttribute('name')), ['a&b', 'c>d']);
  assert.equal(robot.children[0].getAttribute('none'), null);
  assert.equal(robot.querySelector('child[link="c>d"]')?.parentNode, robot.children[3]);
  assert.equal(robot.querySelector('child[link="a&b"]'), null);

  // As urdf.ts gives a material's colour to those that name it
  const [defined, named, ...others] = document.querySelectorAll('material[name]');
  assert.equal(others.length, 0);
  named.append(defined.children[0].cloneNode(true));
  assert.equal(named.children[0].getAttribute('rgba'), '0.5 0.5 0.5 1');
  assert.equal(named.children[0].parentNode, named);
  assert.equal(defined.children.length, 1);
});

test('a mesh’s numbers, and text as it is written', () => {
  const document = parse('<a><p>1 2\n3</p><b>x &lt; y &#65;&#x42; &none;<![CDATA[<&amp;>]]><i>z</i></b></a>');
  assert.deepEqual(document.getElementsByTagName('p')[0].textContent.trim().split(/\s+/).map(Number), [1, 2, 3]);
  assert.equal(document.getElementsByTagName('b')[0].textContent, 'x < y AB &none;<&amp;>z');
  assert.equal(document.querySelector('[id="a"]'), null);
  assert.throws(() => document.querySelector('a > b'), /do not look for/);
});

test('what is not XML says where', () => {
  assert.equal(errorOf('<a/>'), undefined);
  assert.equal(errorOf('<a>\n<b></a>'), 'line 2: </a> ends <b>');
  assert.equal(errorOf('<a>'), 'line 1: <a> is not ended');
  assert.equal(errorOf('</a>'), 'line 1: </a> ends nothing');
  assert.equal(errorOf('<a b=1/>'), 'line 1: <a> is not well written');
  assert.equal(errorOf('not found'), 'line 1: text outside of any element');
  assert.equal(errorOf('<a><!-- '), 'line 1: a comment without an end');
  assert.equal(errorOf(''), 'line 1: no element');
});

test('nested deep, and long', () => {
  const deep = parse(`${'<a>'.repeat(20000)}<b/>${'</a>'.repeat(20000)}`);
  assert.equal(deep.getElementsByTagName('b').length, 1);
  const long = parse(`<p>${'1.25 '.repeat(500000)}</p>`);
  assert.equal(long.documentElement?.textContent.length, 2500000);
});
