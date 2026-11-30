import { test } from 'node:test';
import assert from 'node:assert/strict';
import { temporalConnectionSettings } from '../../src/platform/connection/index';

test('TLS connection configuration refuses incomplete identities and silent plaintext fallback', () => {
  assert.equal(temporalConnectionSettings({}).tls, undefined);
  assert.throws(
    () => temporalConnectionSettings({ TEMPORAL_TLS_CLIENT_CERT_FILE: 'a.crt' }),
    /together/,
  );
  assert.throws(
    () =>
      temporalConnectionSettings({ TEMPORAL_TLS_ENABLED: 'false', TEMPORAL_TLS_CA_FILE: 'ca.crt' }),
    /disabled/,
  );
  assert.throws(() => temporalConnectionSettings({ TEMPORAL_TLS_ENABLED: 'yes' }), /true or false/);
  assert.throws(
    () => temporalConnectionSettings({ TEMPORAL_TLS_CA_FILE: '/missing/ca.crt' }),
    /Cannot read/,
  );
  assert.throws(() => temporalConnectionSettings({ TEMPORAL_NAMESPACE: ' ' }), /empty/);
});
