import type { NextRequest } from 'next/server';

export function isSameOriginRequest(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin &&
      parsed.protocol === req.nextUrl.protocol &&
      parsed.host === req.headers.get('host');
  } catch {
    return false;
  }
}
