/**
 * Trend Intelligence — admin guard (fail-closed, constant-time).
 *
 * The trend layer runs invisibly for users; its manual HTTP endpoints and console
 * are operator-only. Authorization is delegated to the shared, constant-time
 * admin check: a valid admin bearer token AND the key configured — with no key
 * set, access is DENIED (never user-triggerable).
 */
import type { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';

export function isAdmin(req: NextRequest): boolean {
  return requireAdmin(req);
}
