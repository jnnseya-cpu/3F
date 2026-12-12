/**
 * Rate limiter for API routes.
 *
 * Two tiers:
 *  1. `rateLimit`  — synchronous, in-memory, per serverless instance. Zero deps,
 *     always available. Weak across instances but stops the common launch-day
 *     abuse (scripted hammering, cost blowups).
 *  2. `rateLimitShared` — async, SHARED across all instances via Firestore
 *     (Admin SDK, atomic transaction). Falls back to the in-memory limiter when
 *     no service account is configured (pre-launch / dev) OR if Firestore errors
 *     (fail-open on the shared tier so a store outage can't take the API down —
 *     the in-memory tier still caps abuse).
 */

import { adminDb } from '@/lib/firebaseAdmin';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Periodic cleanup so the map can't grow unbounded
const CLEANUP_INTERVAL = 5 * 60_000;
let lastCleanup = Date.now();

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;
  Array.from(buckets.entries()).forEach(([key, b]) => {
    if (b.resetAt < now) buckets.delete(key);
  });
}

/**
 * Returns true if the request is allowed, false if rate-limited.
 * @param key      identifier (usually IP + route)
 * @param limit    max requests per window
 * @param windowMs window length in ms
 */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  cleanup();
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * Shared, cross-instance rate limiter backed by Firestore (atomic transaction).
 * Uses a fixed-window counter keyed by `key` + window start. Returns true if
 * the request is allowed. Falls back to the in-memory limiter when the Admin
 * SDK is not configured, and fails open (while still applying the in-memory
 * cap) if Firestore throws, so the limiter can never hard-down the API.
 *
 * Firestore doc id must have no '/', so the raw key is sanitised.
 */
export async function rateLimitShared(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const db = adminDb();
  // Apply the local per-instance cap first (cheap, in-memory). If THIS instance
  // alone has already seen `limit` requests this window, deny immediately —
  // never touch Firestore. This keeps a flood from amplifying into a storm of
  // billable Firestore transactions (the local deny is strictly safe: the
  // global count is always ≥ this instance's count).
  const localOk = rateLimit(key, limit, windowMs);
  if (!localOk) return false;
  if (!db) return localOk;

  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const docId = `${key.replace(/[/#?]/g, '_')}@${windowStart}`;
  const ref = db.collection('rate_limits').doc(docId);

  try {
    const allowed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const count = (snap.exists ? (snap.data()?.count as number) : 0) || 0;
      if (count >= limit) return false;
      tx.set(
        ref,
        { count: count + 1, resetAt: windowStart + windowMs },
        { merge: true },
      );
      return true;
    });
    return allowed;
  } catch (e) {
    // Shared store unavailable — don't fail the request on it; the in-memory
    // cap above still bounds abuse per instance.
    console.error('rateLimitShared transaction failed, using local cap:', e);
    return localOk;
  }
}

export function clientIp(headers: Headers): string {
  return (
    headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    headers.get('x-real-ip') ||
    'unknown'
  );
}
