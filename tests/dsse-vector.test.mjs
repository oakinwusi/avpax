import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { dssePae } from '../dist/packages/release-core/src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));

test('published DSSE 1.0.2 PAE vector is executable', () => {
  const vectors = JSON.parse(readFileSync(join(root, 'spec/attestation/v1/vectors.json'), 'utf8'));
  for (const vector of vectors.vectors) {
    const body = Buffer.from(vector.serializedBody, 'utf8');
    assert.equal(body.toString('base64'), vector.payloadBase64);
    const actual = dssePae(vector.payloadType, body).toString('utf8');
    assert.equal(actual, vector.pae);

    const asUrlBase64 = value => Buffer.from(BigInt(value).toString(16).padStart(64, '0'), 'hex')
      .toString('base64').replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    const publicKey = createPublicKey({
      key: {
        kty: vector.publicKey.kty,
        crv: vector.publicKey.crv,
        x: asUrlBase64(vector.publicKey.xDecimal),
        y: asUrlBase64(vector.publicKey.yDecimal),
      },
      format: 'jwk',
    });
    const pae = Buffer.from(vector.pae, 'utf8');
    assert.equal(verify('sha256', pae, { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(vector.signatureBase64, 'base64')), true);
    assert.equal(verify('sha256', dssePae(vector.payloadType, Buffer.from(vector.negative.alteredPayload, 'utf8')), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(vector.signatureBase64, 'base64')), false);
    assert.equal(verify('sha256', pae, { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(vector.negative.alteredSignatureBase64, 'base64')), false);
  }
});
