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
});
