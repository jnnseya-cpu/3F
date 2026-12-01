/**
 * Cloudflare Turnstile — server-side verification.
 *
 * Posture:
 *  - NOT configured (no TURNSTILE_SECRET_KEY): verification is skipped and the
 *    request proceeds. This keeps the platform fully working pre-launch and in
 *    dev, where the human-gate (Sentinel + proof-of-work) is already in force.
 *  - Configured: verification is MANDATORY. A missing or invalid token is
 *    rejected (fail-closed). This is the launch posture once you create the
 *    Turnstile keys.
 *
 * The secret key is server-only (never shipped to the client). The widget's
 * site key is public and exposed via NEXT_PUBLIC_TURNSTILE_SITE_KEY.
 *
 * Verification is the authoritative server check; the client widget is only a
 * UX affordance (CLAUDE.md: the frontend displays, the server decides).
 */

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function turnstileConfigured(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY);
}

export interface TurnstileResult {
  ok: boolean;
  /** 'skipped' when not configured; otherwise a Cloudflare reason or 'ok'. */
  reason: string;
}

/**
 * Verify a Turnstile token. Pass the token from the client (header
 * `cf-turnstile-response` or a body field) and the caller IP.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  ip?: string,
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: true, reason: 'skipped' };

  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'missing-token' };
  }

  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token);
  if (ip) form.set('remoteip', ip);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, reason: `verify-http-${res.status}` };
    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (data.success) return { ok: true, reason: 'ok' };
    return { ok: false, reason: (data['error-codes'] || ['invalid']).join(',') };
  } catch {
    // Verification endpoint unreachable while Turnstile IS configured: fail
    // CLOSED. A configured bot-wall that silently lets everyone through is
    // worse than a brief hard failure on the protected endpoints.
    return { ok: false, reason: 'verify-unreachable' };
  }
}

/** Reads the Turnstile token from a request (header first, then common body fields). */
export function readTurnstileToken(headers: Headers, body: unknown): string | null {
  const h = headers.get('cf-turnstile-response') || headers.get('x-turnstile-token');
  if (h) return h;
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    const t = b.turnstileToken ?? b['cf-turnstile-response'] ?? b.turnstile;
    if (typeof t === 'string') return t;
  }
  return null;
}
