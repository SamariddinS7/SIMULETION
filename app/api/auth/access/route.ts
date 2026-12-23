import { NextRequest, NextResponse } from 'next/server';
import {
  HYDROTWIN_AUTH_COOKIE_NAME,
  createAccessCookieToken,
  getRequiredApiAccessKey,
  guardApiRequest,
  isRequestAuthenticated,
  isSecureRequest,
  readJsonBodyWithLimit,
  timingSafeMatch,
} from '@/lib/apiGuard';

const ACCESS_COOKIE_MAX_AGE_S = 60 * 60 * 24 * 7;

export async function GET(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'auth-access-get',
    maxRequests: 30,
    globalMaxRequests: 120,
    windowMs: 60_000,
    skipAuth: true,
  });
  if (guardRes) return guardRes;

  const required = Boolean(getRequiredApiAccessKey());
  const authenticated = isRequestAuthenticated(req);
  return NextResponse.json({ required, authenticated });
}

export async function POST(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'auth-access-post',
    maxRequests: 10,
    globalMaxRequests: 40,
    windowMs: 60_000,
    skipAuth: true,
  });
  if (guardRes) return guardRes;

  const bodyRes = await readJsonBodyWithLimit<{ code?: unknown }>(req, 2048);
  if (!bodyRes.ok) return bodyRes.response;

  const requiredKey = getRequiredApiAccessKey();
  if (!requiredKey) {
    return NextResponse.json({ ok: true, required: false, authenticated: true });
  }

  const rawCode = bodyRes.data.code;
  if (typeof rawCode !== 'string') {
    return NextResponse.json({ error: 'Access code must be a string.' }, { status: 400 });
  }

  const candidate = rawCode.trim();
  if (!candidate || candidate.length > 256) {
    return NextResponse.json({ error: 'Invalid access code.' }, { status: 400 });
  }

  if (!timingSafeMatch(candidate, requiredKey)) {
    return NextResponse.json({ error: 'Invalid access code.' }, { status: 401 });
  }

  const token = createAccessCookieToken(requiredKey);
  const res = NextResponse.json({ ok: true, required: true, authenticated: true });
  res.cookies.set(HYDROTWIN_AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: ACCESS_COOKIE_MAX_AGE_S,
  });
  return res;
}

export async function DELETE(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'auth-access-delete',
    maxRequests: 20,
    globalMaxRequests: 80,
    windowMs: 60_000,
    skipAuth: true,
  });
  if (guardRes) return guardRes;

  const res = NextResponse.json({ ok: true, authenticated: !getRequiredApiAccessKey() });
  res.cookies.set(HYDROTWIN_AUTH_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: 0,
  });
  return res;
}
