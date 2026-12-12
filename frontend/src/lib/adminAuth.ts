import { createHash, timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';

/**
 * Admin bearer-token authorization — fail-closed and constant-time.
 *
 *  - No SENTINEL_ADMIN_KEY configured ⇒ DENY (never publicly accessible).
 *  - Comparison is constant-time (hash-then-timingSafeEqual) so the key can't
 *    be recovered by measuring response timing, and so differing lengths don't
 *    short-circuit.
 *
 * Every operator-only endpoint (Sentinel report, Trend console/API) routes its
 * authorization through this single function.
 */
/** Constant-time check that `Authorization` equals `Bearer <secret>`. */
export function bearerMatches(header: string | null, secret: string): boolean {
  // Hash both sides to fixed length first: timingSafeEqual throws on length
  // mismatch, and raw lengths would otherwise leak via early return.
  const a = createHash('sha256').update(header || '').digest();
  const b = createHash('sha256').update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

export function requireAdmin(req: NextRequest): boolean {
  const key = process.env.SENTINEL_ADMIN_KEY;
  if (!key) return false; // fail-closed: no key => no admin access, ever
  return bearerMatches(req.headers.get('authorization'), key);
}

/**
 * Cron authorization — fail-closed and constant-time. No CRON_SECRET set ⇒
 * the endpoint is not publicly triggerable (returns false). Used by the SEO
 * autopilot, newsletter send and trend-cycle cron routes.
 */
export function requireCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return bearerMatches(req.headers.get('authorization'), secret);
}
