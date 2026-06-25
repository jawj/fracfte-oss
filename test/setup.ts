import { afterAll } from 'vitest';
import { sql } from './helpers';

// Close the shared seeding client after each test file so vitest can exit cleanly.
afterAll(async () => {
  await sql.end();
});
