import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

export const HYDROTWIN_AUTH_COOKIE_NAME = 'hydrotwin_access';

export interface ApiGuardOptions {
  routeKey: string;
  maxRequests: number;
  /** Route-wide cap independent of client IP / x-forwarded-for headers */
  globalMaxRequests?: number;
  windowMs: number;
  /** Skip API access key check (used by the login/verification endpoint itself) */
  skipAuth?: boolean;
}

export type JsonBodyResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

const rateLimitBuckets = new Map<string, number[]>();
const globalRateLimitBuckets = new Map<string, number[]>();
const MAX_TRACKED_BUCKETS = 2000;

export function resetRateLimitBucketsForTests(): void {
  rateLimitBuckets.clear();
  globalRateLimitBuckets.clear();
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

export function timingSafeMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

/** Derive a domain-separated session token from the server access key so the raw key is never stored in cookies */
export function createAccessCookieToken(requiredKey: string): string {
  return crypto
    .createHmac('sha256', requiredKey)
    .update('hydrotwin-api-session-v1', 'utf8')
    .digest('hex');
}

export function getRequiredApiAccessKey(): string | null {
  const raw = process.env.HYDROTWIN_API_ACCESS_KEY?.trim();
  return raw ? raw : null;
}

export function isRequestAuthenticated(req: NextRequest): boolean {
  const requiredKey = getRequiredApiAccessKey();
  if (!requiredKey) return true;

  const headerKey = req.headers.get('x-hydrotwin-api-key')?.trim();
  const authHeader = req.headers.get('authorization')?.trim();
  const bearerKey =
    authHeader && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const candidateKey = headerKey || bearerKey;
  if (candidateKey && timingSafeMatch(candidateKey, requiredKey)) {
    return true;
  }

  const cookieToken = req.cookies.get(HYDROTWIN_AUTH_COOKIE_NAME)?.value?.trim();
  if (cookieToken) {
    const expectedToken = createAccessCookieToken(requiredKey);
    if (timingSafeMatch(cookieToken, expectedToken)) {
      return true;
    }
  }

  return false;
}

export function isSecureRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto) return forwardedProto === 'https';
  return req.nextUrl.protocol === 'https:';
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

function pruneStaleBuckets(
  store: Map<string, number[]>,
  now: number,
  maxWindowMs: number
): void {
  if (store.size <= MAX_TRACKED_BUCKETS) return;
  for (const [key, timestamps] of store.entries()) {
    const recent = timestamps.filter((ts) => now - ts < maxWindowMs);
    if (recent.length === 0) {
      store.delete(key);
    } else {
      store.set(key, recent);
    }
  }
}

function rateLimitExceededResponse(
  active: number[],
  now: number,
  windowMs: number,
  message: string
): NextResponse {
  const oldest = active[0] ?? now;
  const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSec) },
    }
  );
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

  if (!options.skipAuth && !isRequestAuthenticated(req)) {
    return NextResponse.json(
      { error: 'Unauthorized.', authRequired: true },
      { status: 401 }
    );
  }

  const now = Date.now();
  pruneStaleBuckets(rateLimitBuckets, now, options.windowMs);
  pruneStaleBuckets(globalRateLimitBuckets, now, options.windowMs);

  // 1. Global route-wide limit (cannot be bypassed by spoofing x-forwarded-for)
  const globalMax = options.globalMaxRequests ?? Math.max(options.maxRequests * 4, 60);
  const globalExisting = globalRateLimitBuckets.get(options.routeKey) ?? [];
  const globalActive = globalExisting.filter((ts) => now - ts < options.windowMs);
  if (globalActive.length >= globalMax) {
    globalRateLimitBuckets.set(options.routeKey, globalActive);
    return rateLimitExceededResponse(
      globalActive,
      now,
      options.windowMs,
      'Endpoint rate limit exceeded. Please try again later.'
    );
  }

  // 2. Per-client sliding window limit
  const bucketKey = `${options.routeKey}:${getClientIdentifier(req)}`;
  const existing = rateLimitBuckets.get(bucketKey) ?? [];
  const active = existing.filter((ts) => now - ts < options.windowMs);
  if (active.length >= options.maxRequests) {
    rateLimitBuckets.set(bucketKey, active);
    return rateLimitExceededResponse(
      active,
      now,
      options.windowMs,
      'Rate limit exceeded. Please try again later.'
    );
  }

  globalActive.push(now);
  globalRateLimitBuckets.set(options.routeKey, globalActive);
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
