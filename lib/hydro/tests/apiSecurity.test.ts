import { describe, it, expect } from 'bun:test';
import { NextRequest } from 'next/server';
import { readJsonBodyWithLimit, guardApiRequest, resetRateLimitBucketsForTests } from '@/lib/apiGuard';
import { POST as chatPost } from '@/app/api/gemini/chat/route';

describe('API Security and Input Validation', () => {
  it('rejects non-json string bodies with 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/gemini/chat', {
      method: 'POST',
      body: 'notjson',
      headers: { 'content-type': 'text/plain' },
    });
    const result = await readJsonBodyWithLimit(req, 1024);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
    }
  });

  it('rejects null JSON bodies with 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/gemini/chat', {
      method: 'POST',
      body: 'null',
      headers: { 'content-type': 'application/json' },
    });
    const result = await readJsonBodyWithLimit(req, 1024);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
    }
  });

  it('chat route rejects null elements in history or libraryModels with 400', async () => {
    resetRateLimitBucketsForTests();
    const req1 = new NextRequest('http://localhost:3000/api/gemini/chat', {
      method: 'POST',
      body: JSON.stringify({ message: 'hello', history: [null] }),
      headers: { 'content-type': 'application/json' },
    });
    const res1 = await chatPost(req1);
    expect(res1.status).toBe(400);

    const req2 = new NextRequest('http://localhost:3000/api/gemini/chat', {
      method: 'POST',
      body: JSON.stringify({ message: 'hello', libraryModels: [null] }),
      headers: { 'content-type': 'application/json' },
    });
    const res2 = await chatPost(req2);
    expect(res2.status).toBe(400);
  });

  it('verifies access code via httpOnly SameSite=Strict cookie and rejects tampered cookies', async () => {
    const {
      POST: accessPost,
      GET: accessGet,
      DELETE: accessDelete,
    } = await import('@/app/api/auth/access/route');
    const { HYDROTWIN_AUTH_COOKIE_NAME } = await import('@/lib/apiGuard');

    const prevKey = process.env.HYDROTWIN_API_ACCESS_KEY;
    process.env.HYDROTWIN_API_ACCESS_KEY = 'secret-hydro-test-code-2026';
    resetRateLimitBucketsForTests();

    try {
      // Unauthenticated request blocked with 401
      const unauthReq = new NextRequest('http://localhost:3000/api/gemini/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      });
      const unauthRes = guardApiRequest(unauthReq, {
        routeKey: 'test-cookie-auth',
        maxRequests: 10,
        globalMaxRequests: 20,
        windowMs: 60_000,
      });
      expect(unauthRes?.status).toBe(401);

      // GET status reports required=true, authenticated=false
      const statusBefore = await accessGet(
        new NextRequest('http://localhost:3000/api/auth/access', { method: 'GET' })
      );
      expect(await statusBefore.json()).toEqual({ required: true, authenticated: false });

      // Wrong code returns 401 without setting cookie
      const badLoginRes = await accessPost(
        new NextRequest('http://localhost:3000/api/auth/access', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'wrong-code' }),
        })
      );
      expect(badLoginRes.status).toBe(401);
      expect(badLoginRes.cookies.get(HYDROTWIN_AUTH_COOKIE_NAME)).toBeUndefined();

      // Correct code returns 200 and sets httpOnly, SameSite=Strict cookie without exposing raw key
      const goodLoginRes = await accessPost(
        new NextRequest('http://localhost:3000/api/auth/access', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: 'secret-hydro-test-code-2026' }),
        })
      );
      expect(goodLoginRes.status).toBe(200);
      const setCookieHeader = goodLoginRes.headers.get('set-cookie') ?? '';
      expect(setCookieHeader.toLowerCase()).toContain('httponly');
      expect(setCookieHeader.toLowerCase()).toContain('samesite=strict');
      const issuedCookie = goodLoginRes.cookies.get(HYDROTWIN_AUTH_COOKIE_NAME);
      expect(issuedCookie?.value).toBeTruthy();
      expect(issuedCookie?.value).not.toBe('secret-hydro-test-code-2026');

      // Cookie accepted by guardApiRequest
      const authReq = new NextRequest('http://localhost:3000/api/gemini/chat', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${HYDROTWIN_AUTH_COOKIE_NAME}=${issuedCookie!.value}`,
        },
      });
      expect(
        guardApiRequest(authReq, {
          routeKey: 'test-cookie-auth',
          maxRequests: 10,
          globalMaxRequests: 20,
          windowMs: 60_000,
        })
      ).toBeNull();

      // GET status reports authenticated=true with valid cookie
      const statusAfter = await accessGet(
        new NextRequest('http://localhost:3000/api/auth/access', {
          method: 'GET',
          headers: {
            cookie: `${HYDROTWIN_AUTH_COOKIE_NAME}=${issuedCookie!.value}`,
          },
        })
      );
      expect(await statusAfter.json()).toEqual({ required: true, authenticated: true });

      // Tampered cookie rejected with 401
      const tamperedReq = new NextRequest('http://localhost:3000/api/gemini/chat', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${HYDROTWIN_AUTH_COOKIE_NAME}=${issuedCookie!.value}x`,
        },
      });
      expect(
        guardApiRequest(tamperedReq, {
          routeKey: 'test-cookie-auth',
          maxRequests: 10,
          globalMaxRequests: 20,
          windowMs: 60_000,
        })?.status
      ).toBe(401);

      // DELETE clears cookie
      const logoutRes = await accessDelete(
        new NextRequest('http://localhost:3000/api/auth/access', { method: 'DELETE' })
      );
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.cookies.get(HYDROTWIN_AUTH_COOKIE_NAME)?.value).toBe('');
    } finally {
      if (prevKey === undefined) {
        delete process.env.HYDROTWIN_API_ACCESS_KEY;
      } else {
        process.env.HYDROTWIN_API_ACCESS_KEY = prevKey;
      }
      resetRateLimitBucketsForTests();
    }
  });

  it('rate limits access code verification endpoint against brute force', async () => {
    const { POST: accessPost } = await import('@/app/api/auth/access/route');
    const prevKey = process.env.HYDROTWIN_API_ACCESS_KEY;
    process.env.HYDROTWIN_API_ACCESS_KEY = 'secret-hydro-test-code-2026';
    resetRateLimitBucketsForTests();

    try {
      let lastStatus = 0;
      for (let i = 0; i < 11; i++) {
        const res = await accessPost(
          new NextRequest('http://localhost:3000/api/auth/access', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '203.0.113.10',
            },
            body: JSON.stringify({ code: 'bad' }),
          })
        );
        lastStatus = res.status;
      }
      expect(lastStatus).toBe(429);
    } finally {
      if (prevKey === undefined) {
        delete process.env.HYDROTWIN_API_ACCESS_KEY;
      } else {
        process.env.HYDROTWIN_API_ACCESS_KEY = prevKey;
      }
      resetRateLimitBucketsForTests();
    }
  });

  it('enforces IP-independent global rate limit even when x-forwarded-for is spoofed', () => {
    resetRateLimitBucketsForTests();
    const opts = {
      routeKey: 'test-global-cap',
      maxRequests: 5,
      globalMaxRequests: 7,
      windowMs: 60_000,
    };

    for (let i = 0; i < 7; i++) {
      const req = new NextRequest('http://localhost:3000/api/gemini/chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': `198.51.100.${i + 1}` },
      });
      expect(guardApiRequest(req, opts)).toBeNull();
    }

    // Spoofed new IP and fake reserved key prefix must still be blocked by global limit
    const spoofedNewIp = new NextRequest('http://localhost:3000/api/gemini/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.250' },
    });
    const blockedRes = guardApiRequest(spoofedNewIp, opts);
    expect(blockedRes?.status).toBe(429);
    expect(blockedRes?.headers.get('Retry-After')).toBeTruthy();

    const reservedPrefixReq = new NextRequest('http://localhost:3000/api/gemini/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': '__global__:test-global-cap' },
    });
    expect(guardApiRequest(reservedPrefixReq, opts)?.status).toBe(429);
  });
});

