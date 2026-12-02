import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drainOutbox, inTransaction } from '../src/postgres-transaction.mjs';

test('failed rollback discards the connection and preserves the original error', async () => {
  const original = new Error('original');
  const discard = [];
  const pool = { connect: async () => ({
    async query(sql) { if (sql === 'ROLLBACK') { throw new Error('rollback'); } },
    release: value => discard.push(value),
  }) };
  await assert.rejects(inTransaction(pool, async () => { throw original; }), error => error === original);
  assert.deepEqual(discard, [true]);
});

test('outbox stops at twenty committed items, when empty, or at shutdown', async () => {
  let calls = 0;
  const next = async () => { calls++; return true; };
  await drainOutbox(next, () => false);
  assert.equal(calls, 20);
  await drainOutbox(next, () => calls >= 22);
  assert.equal(calls, 22);
  await drainOutbox(async () => { calls++; return false; }, () => false);
  assert.equal(calls, 23);
});
