import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL || 'postgres://hust_power:hust_power@localhost:5432/hust_power',
});

/**
 * Execute a parameterized SQL query against the shared pool.
 */
export async function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Run a callback inside a PostgreSQL transaction with automatic commit/rollback.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
