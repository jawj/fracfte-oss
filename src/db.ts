import postgres from 'postgres';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from './config';

/**
 * One postgres.js client per request, connecting directly to Postgres via
 * `DATABASE_URL` and exposed to handlers as `c.var.sql`. `fetch_types: false`
 * avoids extra round-trips on Workers. In production (`DB_SSL=true`) we use
 * `verify-full`, so postgres.js validates the server's TLS certificate and
 * hostname; locally (plain TCP, no TLS) SSL is off. The client is closed after
 * the response via `waitUntil`.
 */
export const withDb: MiddlewareHandler<AppEnv> = async (c, next) => {
  const sql = postgres(c.env.DATABASE_URL, {
    max: 5,
    fetch_types: false,
    ssl: c.env.DB_SSL === 'true' ? 'verify-full' : false,
  });
  c.set('sql', sql);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(sql.end({ timeout: 5 }));
  }
};
