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
  const branches = (location?.oneOf ?? [location]).map((branch) => resolveReference(authoritySchema, authoritySchema, branch, `${label}.location`));
  assert.ok(branches.some((branch) => branch?.additionalProperties === false && branch?.required?.includes('line') && branch?.required?.includes('column') && branch?.required?.includes('nodeType') && branch?.required?.includes('primitive')),
    `${label}.provenance.location lacks the closed observed contract`);
  assert.ok(branches.some((branch) => branch?.additionalProperties === false && Object.keys(branch?.properties ?? {}).sort().join(',') === 'jsonPointer,line'),
    `${label}.provenance.location lacks the supported legacy declaration form`);
}

test('Phase 17 changes schema recursively closes embedded authority provenance locations', () => {
  const schema = read(join(root, 'spec/schemas/changes.v1.schema.json'));
  const authoritySchema = read(join(root, 'spec/schemas/authority.v1.schema.json'));
  const change = schema.properties?.changes?.items;
  assertClosedAuthority(schema, authoritySchema, change?.properties?.authority, 'changes[].authority');
  assertClosedAuthority(schema, authoritySchema, change?.properties?.before, 'changes[].before');
});
