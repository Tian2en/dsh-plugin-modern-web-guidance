'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildHint,
  parseFrontmatterDescription,
  stripFrontmatter,
} = require('../dsh/index.js');

test('reads a single-line description', () => {
  const source = '---\nname: demo\ndescription: A short line.\n---\n\n# Body\n';
  assert.equal(parseFrontmatterDescription(source), 'A short line.');
});

test('reads a folded block scalar', () => {
  const source = [
    '---',
    'name: demo',
    'description: >',
    '  First clause',
    '  continues here.',
    '',
    '  New paragraph.',
    '---',
    '# Body',
  ].join('\n');
  assert.equal(parseFrontmatterDescription(source), 'First clause continues here. New paragraph.');
});

test('reads a literal block with a chomping indicator', () => {
  const source = '---\ndescription: |-\n  line one\n  line two\n---\nbody';
  assert.equal(parseFrontmatterDescription(source), 'line one line two');
});

test('treats an indentation indicator as a block scalar, not a value', () => {
  const source = '---\ndescription: |2\n    indented text\n---\nbody';
  assert.equal(parseFrontmatterDescription(source), 'indented text');
});

test('strips quotes around an inline value', () => {
  assert.equal(parseFrontmatterDescription('---\ndescription: "quoted"\n---\n'), 'quoted');
});

test('tolerates a UTF-8 BOM and CRLF line endings', () => {
  const source = '\uFEFF---\r\nname: demo\r\ndescription: BOM safe.\r\n---\r\n\r\n# Body\r\n';
  assert.equal(parseFrontmatterDescription(source), 'BOM safe.');
  assert.equal(stripFrontmatter(source), '# Body');
});

test('returns null without a frontmatter block or description', () => {
  assert.equal(parseFrontmatterDescription('# Just a heading\n'), null);
  assert.equal(parseFrontmatterDescription('---\nname: demo\n---\nbody'), null);
  assert.equal(parseFrontmatterDescription(undefined), null);
  assert.equal(parseFrontmatterDescription(42), null);
});

test('the description block ends at the next top-level key', () => {
  const source = '---\ndescription: >\n  only this\ntitle: ignored\n---\nbody';
  assert.equal(parseFrontmatterDescription(source), 'only this');
});

test('stripFrontmatter removes delimiters and keeps the body', () => {
  const source = '---\nname: demo\ndescription: x\n---\n\n# Heading\n\nText\n';
  assert.equal(stripFrontmatter(source), '# Heading\n\nText');
});

test('stripFrontmatter keeps content it cannot parse', () => {
  const plain = '# Heading\n\nText\n';
  assert.equal(stripFrontmatter(plain), plain);
  // An empty body would otherwise register a skill with no content at all.
  const empty = '---\nname: demo\n---\n\n';
  assert.equal(stripFrontmatter(empty), empty);
  assert.equal(stripFrontmatter(undefined), undefined);
});

test('buildHint combines the two switches', () => {
  const both = buildHint({});
  assert.match(both, /^Modern web skill: load modern-web-guidance/);
  assert.match(both, /search references\/CATALOG\.md/);

  const short = buildHint({ enforceSearchFirst: false });
  assert.match(short, /^Modern web skill: load modern-web-guidance/);
  assert.doesNotMatch(short, /CATALOG\.md/);

  assert.equal(buildHint({ autoInjectOnWebProject: false }), '');
  // The clause switch cannot resurrect a disabled hint.
  assert.equal(buildHint({ autoInjectOnWebProject: false, enforceSearchFirst: false }), '');
  assert.equal(buildHint(undefined), both);
  assert.equal(buildHint('nonsense'), both);
});
