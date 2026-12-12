import { createHmac, timingSafeEqual } from 'crypto';

/**
 * One-click unsubscribe tokens — HMAC(email) so a link can't be forged.
 * The secret comes from NEWSLETTER_SECRET (or JWT_SECRET / HUMAN_GATE_SECRET).
 * No hardcoded fallback: without a configured secret, tokens cannot be issued
 * or verified (fail-closed) rather than falling back to a source-visible key
 * that would let anyone forge unsubscribe links for arbitrary members.
 */
function secret(): string | null {
  return process.env.NEWSLETTER_SECRET || process.env.JWT_SECRET || process.env.HUMAN_GATE_SECRET || null;
}

export function unsubscribeToken(email: string): string {
  const key = secret();
  if (!key) return '';
  return createHmac('sha256', key).update(email.toLowerCase()).digest('hex').slice(0, 32);
}

export function verifyUnsubscribe(email: string, token: string): boolean {
  if (!email || !token) return false;
  const expected = unsubscribeToken(email);
  if (!expected) return false; // no secret configured ⇒ cannot verify
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
