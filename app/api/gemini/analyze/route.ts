import { ThinkingLevel } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { extractApiErrorMessage, getGeminiClient } from '@/lib/gemini';
import { guardApiRequest, readJsonBodyWithLimit } from '@/lib/apiGuard';

const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-3.5-flash-lite',
]);

export async function POST(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'gemini-analyze',
    maxRequests: 30,
    globalMaxRequests: 120,
    windowMs: 60_000,
  });
  if (guardRes) return guardRes;

  const bodyRes = await readJsonBodyWithLimit<Record<string, unknown>>(req, 64 * 1024);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const body = bodyRes.data;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const requestedModel =
      typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
        ? body.model
        : 'gemini-4-hydrogen';
    const telemetryContext =
      typeof body.telemetryContext === 'string' ? body.telemetryContext : '';

    if (!prompt) {
      return NextResponse.json(
        { error: 'Prompt is required.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();

    const fullPrompt = telemetryContext
      ? `LIVE DIGITAL TWIN TELEMETRY SNAPSHOT:\n${telemetryContext}\n\nOPERATOR QUESTION:\n${prompt}`
      : prompt;

    const systemInstruction =
      'You are a flood disaster-response systems engineer assisting an operator reviewing a Three.js simulation digital twin. ' +
      'Keep simulated metrics clearly distinct from real-world emergency claims. Be concise, quantitative, and cite uncertainty/limitations explicitly.';

    const config: {
      systemInstruction: string;
      thinkingConfig?: { thinkingLevel: ThinkingLevel };
    } = {
      systemInstruction,
    };

    if (requestedModel === 'gemini-4-carbon') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
    } else if (requestedModel === 'gemini-4-neon' || requestedModel === 'gemini-4-hydrogen') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.MEDIUM };
    }

    const response = await ai.models.generateContent({
      model: requestedModel,
      contents: fullPrompt,
      config,
    });

    return NextResponse.json({
      model: requestedModel,
      text: response.text ?? '',
    });
  } catch (err) {
    console.error('[Gemini Analyze Error]', err);
    const { status, message } = extractApiErrorMessage(err);
    const sanitizedStatus = status >= 400 && status < 600 ? status : 500;
    return NextResponse.json(
      { error: sanitizedStatus === 500 ? 'Ichki server xatoligi yuz berdi.' : message },
      { status: sanitizedStatus }
    );
  }
}
