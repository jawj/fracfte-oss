import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postgres from 'postgres';
import { TEST_DATABASE_URL } from './helpers';

/**
 * Runs once before the whole suite: ensures a dedicated test database exists and
 * the schema is applied. Uses a separate DB (default `fracfte_test`) so tests can
 * truncate freely without touching the dev database.
 *
 * Requires the docker-compose Postgres to be running.
 */
export default async function setup() {
  const dbName = new URL(TEST_DATABASE_URL).pathname.slice(1);
  const adminUrl = new URL(TEST_DATABASE_URL);
  adminUrl.pathname = '/postgres';

  const admin = postgres(adminUrl.toString(), { max: 1, fetch_types: false, onnotice: () => {} });
  const exists = await admin`select 1 from pg_database where datname = ${dbName}`;
  if (exists.length === 0) await admin.unsafe(`create database "${dbName}"`);
  await admin.end();

  const schema = readFileSync(resolve(__dirname, '..', 'schema.sql'), 'utf8');
  const db = postgres(TEST_DATABASE_URL, { max: 1, fetch_types: false, onnotice: () => {} });
  await db.unsafe(schema); // DDL is `create table if not exists`, so this is idempotent
  await db.end();
}
