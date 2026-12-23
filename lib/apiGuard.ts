import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

export interface ApiGuardOptions {
  routeKey: string;
  maxRequests: number;
  windowMs: number;
}

export type JsonBodyResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

const rateLimitBuckets = new Map<string, number[]>();
const MAX_TRACKED_BUCKETS = 2000;

export function resetRateLimitBucketsForTests(): void {
  rateLimitBuckets.clear();
}

function getClientIdentifier(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'local';
}

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function isOriginAllowed(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const hostHeader = req.headers.get('host')?.trim();
  const expectedHost = forwardedHost || hostHeader;
  if (expectedHost && originUrl.host === expectedHost) {
    return true;
  }

  const appUrlRaw = process.env.APP_URL?.trim();
  if (appUrlRaw) {
    try {
      const appUrl = new URL(appUrlRaw);
      if (originUrl.origin === appUrl.origin) return true;
    } catch {
      // Ignore malformed APP_URL
    }
  }

  if (
    process.env.NODE_ENV !== 'production' &&
    (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1')
  ) {
    return true;
  }

  return false;
}

function pruneStaleBuckets(now: number, maxWindowMs: number): void {
  if (rateLimitBuckets.size <= MAX_TRACKED_BUCKETS) return;
  for (const [key, timestamps] of rateLimitBuckets.entries()) {
    const recent = timestamps.filter((ts) => now - ts < maxWindowMs);
    if (recent.length === 0) {
      rateLimitBuckets.delete(key);
    } else {
      rateLimitBuckets.set(key, recent);
    }
  }
}

export function guardApiRequest(
  req: NextRequest,
  options: ApiGuardOptions
): NextResponse | null {
  if (!isOriginAllowed(req)) {
    return NextResponse.json(
      { error: 'Forbidden origin.' },
      { status: 403 }
    );
  }

  const requiredKey = process.env.HYDROTWIN_API_ACCESS_KEY?.trim();
  if (requiredKey) {
    const headerKey = req.headers.get('x-hydrotwin-api-key')?.trim();
    const authHeader = req.headers.get('authorization')?.trim();
    const bearerKey =
      authHeader && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const candidate = headerKey || bearerKey;
    if (!candidate || !timingSafeMatch(candidate, requiredKey)) {
      return NextResponse.json(
        { error: 'Unauthorized.' },
        { status: 401 }
      );
    }
  }

  const now = Date.now();
  pruneStaleBuckets(now, options.windowMs);

  const bucketKey = `${options.routeKey}:${getClientIdentifier(req)}`;
  const existing = rateLimitBuckets.get(bucketKey) ?? [];
  const active = existing.filter((ts) => now - ts < options.windowMs);

  if (active.length >= options.maxRequests) {
    const oldest = active[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((options.windowMs - (now - oldest)) / 1000));
    rateLimitBuckets.set(bucketKey, active);
    return NextResponse.json(
      { error: 'Rate limit exceeded. Please try again later.' },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSec) },
      }
    );
  }

  active.push(now);
  rateLimitBuckets.set(bucketKey, active);
  return null;
}

export async function readJsonBodyWithLimit<T = Record<string, unknown>>(
  req: NextRequest,
  maxBytes: number
): Promise<JsonBodyResult<T>> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Request payload is too large.' },
          { status: 413 }
        ),
      };
    }
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unable to read request body.' },
        { status: 400 }
      ),
    };
  }

  if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Request payload is too large.' },
        { status: 413 }
      ),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid JSON body.' },
        { status: 400 }
      ),
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Request body must be a JSON object.' },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: parsed as T };
}
