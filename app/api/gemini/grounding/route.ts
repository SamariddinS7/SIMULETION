import { NextRequest, NextResponse } from 'next/server';
import { extractApiErrorMessage, getGeminiClient } from '@/lib/gemini';
import { guardApiRequest, readJsonBodyWithLimit } from '@/lib/apiGuard';

export async function POST(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'gemini-grounding',
    maxRequests: 30,
    globalMaxRequests: 120,
    windowMs: 60_000,
  });
  if (guardRes) return guardRes;

  const bodyRes = await readJsonBodyWithLimit<Record<string, unknown>>(req, 64 * 1024);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const body = bodyRes.data;
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const mode = body.mode === 'maps' ? 'maps' : 'search';
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : 39.6542;
    const lng = typeof body.lng === 'number' && Number.isFinite(body.lng) ? body.lng : 66.9597;

    if (!query) {
      return NextResponse.json(
        { error: 'Query text is required.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();

    if (mode === 'maps') {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: query,
        config: {
          tools: [{ googleMaps: {} }],
          toolConfig: {
            retrievalConfig: {
              latLng: { latitude: lat, longitude: lng },
            },
          },
        },
      });

      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const links = chunks
        .filter((c) => c.maps?.uri)
        .map((c) => ({
          title: c.maps?.title || 'Google Maps Place',
          uri: c.maps?.uri || '',
          kind: 'maps' as const,
        }));

      return NextResponse.json({
        model: 'gemini-4-hydrogen',
        mode: 'maps',
        text: response.text ?? '',
        links,
      });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: query,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const links = chunks
      .filter((c) => c.web?.uri)
      .map((c) => ({
        title: c.web?.title || c.web?.uri || 'Web Source',
        uri: c.web?.uri || '',
        kind: 'web' as const,
      }));

    return NextResponse.json({
      model: 'gemini-4-hydrogen',
      mode: 'search',
      text: response.text ?? '',
      links,
    });
  } catch (err) {
    console.error('[Gemini Grounding Error]', err);
    const { status, message } = extractApiErrorMessage(err);
    const sanitizedStatus = status >= 400 && status < 600 ? status : 500;
    return NextResponse.json(
      { error: sanitizedStatus === 500 ? 'Ichki server xatoligi yuz berdi.' : message },
      { status: sanitizedStatus }
    );
  }
}
