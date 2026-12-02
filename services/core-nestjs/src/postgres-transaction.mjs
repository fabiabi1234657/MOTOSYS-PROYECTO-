export async function inTransaction(pool, run) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export const OUTBOX_BATCH_SIZE = 20;

export async function drainOutbox(processNext, shouldStop) {
  for (let processed = 0; processed < OUTBOX_BATCH_SIZE && !shouldStop(); processed++) {
    if (!await processNext()) {
      return;
    }
  }
}
