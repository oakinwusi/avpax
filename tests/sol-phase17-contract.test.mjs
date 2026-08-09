import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));

function resolveReference(schema, authoritySchema, node, label) {
  if (typeof node?.$ref !== 'string') return node;
  let source;
  let pointer;
  if (node.$ref.startsWith('#/')) {
    source = schema;
    pointer = node.$ref.slice(2);
  } else {
    const match = node.$ref.match(/authority\.v1\.schema\.json#\/(.+)$/);
    assert.ok(match, `${label} does not reference the canonical authority contract`);
    source = authoritySchema;
    pointer = match[1];
  }
  return pointer.split('/').reduce((value, key) => value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], source);
}

function assertClosedAuthority(schema, authoritySchema, node, label) {
  node = resolveReference(schema, authoritySchema, node, label);
  assert.equal(node?.additionalProperties, false, `${label} accepts unknown authority fields`);
  const provenance = node?.properties?.provenance;
  assert.equal(provenance?.additionalProperties, false, `${label}.provenance accepts unknown fields`);
  assert.ok(provenance?.required?.includes('location'), `${label}.provenance does not require location`);
  const location = provenance?.properties?.location;
  assert.equal(location?.additionalProperties, false, `${label}.provenance.location accepts unknown fields`);
  assert.deepEqual(Object.keys(location?.properties ?? {}).sort(), ['jsonPointer', 'line'],
    `${label}.provenance.location does not match the canonical location fields`);
  assert.equal(location.properties.line.type, 'integer');
  assert.equal(location.properties.line.minimum, 1);
  assert.equal(location.properties.jsonPointer.type, 'string');
}

test('Phase 17 changes schema recursively closes embedded authority provenance locations', () => {
  const schema = read(join(root, 'spec/schemas/changes.v1.schema.json'));
  const authoritySchema = read(join(root, 'spec/schemas/authority.v1.schema.json'));
  const change = schema.properties?.changes?.items;
  assertClosedAuthority(schema, authoritySchema, change?.properties?.authority, 'changes[].authority');
  assertClosedAuthority(schema, authoritySchema, change?.properties?.before, 'changes[].before');
});
