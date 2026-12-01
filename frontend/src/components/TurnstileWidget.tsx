'use client';

import { useEffect, useRef } from 'react';
import { setTurnstileToken } from '@/lib/humanClient';

/**
 * Cloudflare Turnstile widget.
 *
 * Renders ONLY when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set. Until you create the
 * Turnstile keys it renders nothing and the platform behaves exactly as before
 * (the server also skips verification when the secret is absent). Once the keys
 * exist, it loads the Cloudflare script, renders the challenge, and publishes
 * the solved token so `humanFetch` attaches it to sensitive requests.
 *
 * The widget is a UX affordance only — the authoritative check is server-side
 * (`verifyTurnstile`). It's invisible/managed mode, so for real humans it's
 * typically a silent pass.
 */

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      remove: (id: string) => void;
    };
    onTurnstileLoad?: () => void;
  }
}

const SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit';

export default function TurnstileWidget() {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey || !ref.current) return;

    const render = () => {
      if (!window.turnstile || !ref.current || widgetId.current) return;
      widgetId.current = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        appearance: 'interaction-only',
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(null),
        'error-callback': () => setTurnstileToken(null),
      });
    };

    if (window.turnstile) {
      render();
    } else {
      window.onTurnstileLoad = render;
      if (!document.querySelector(`script[src="${SCRIPT_SRC}"]`)) {
        const s = document.createElement('script');
        s.src = SCRIPT_SRC;
        s.async = true;
        s.defer = true;
        document.head.appendChild(s);
      }
    }

    return () => {
      if (widgetId.current && window.turnstile) {
        try { window.turnstile.remove(widgetId.current); } catch { /* ignore */ }
        widgetId.current = null;
      }
      setTurnstileToken(null);
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return <div ref={ref} className="cf-turnstile" aria-hidden="true" />;
}
