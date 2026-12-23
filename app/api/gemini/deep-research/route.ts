import { NextRequest, NextResponse } from 'next/server';
import { extractApiErrorMessage, getGeminiClient } from '@/lib/gemini';
import { guardApiRequest, readJsonBodyWithLimit } from '@/lib/apiGuard';

function extractStepsSummary(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
    summary?: Array<{ type?: string; text?: string }>;
    arguments?: unknown;
  }>;
}) {
  let fullOutput = '';
  const thoughts: string[] = [];
  let searchCount = 0;

  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const item of step.content ?? []) {
        if (item.type === 'text' && item.text) {
          fullOutput += item.text;
        }
      }
    } else if (step.type === 'thought') {
      const txt = (step.summary ?? []).map((s) => s.text ?? '').join('').trim();
      if (txt) thoughts.push(txt);
    } else if (step.type === 'google_search_call') {
      searchCount += 1;
    }
  }

  return { fullOutput, thoughts, searchCount };
}

export async function POST(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'gemini-deep-research-post',
    maxRequests: 10,
    globalMaxRequests: 40,
    windowMs: 60_000,
  });
  if (guardRes) return guardRes;

  const bodyRes = await readJsonBodyWithLimit<Record<string, unknown>>(req, 64 * 1024);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const body = bodyRes.data;
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) {
      return NextResponse.json(
        { error: 'Research query is required.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      input: query,
      agent: 'deep-research-preview-04-2026',
      background: true,
      agent_config: {
        type: 'deep-research',
        thinking_summaries: 'auto',
      },
    });

    return NextResponse.json({
      interactionId: interaction.id,
      status: interaction.status,
    });
  } catch (err) {
    console.error('[Gemini Deep-Research POST Error]', err);
    const { status, message } = extractApiErrorMessage(err);
    const sanitizedStatus = status >= 400 && status < 600 ? status : 500;
    return NextResponse.json(
      { error: sanitizedStatus === 500 ? 'Ichki server xatoligi yuz berdi.' : message },
      { status: sanitizedStatus }
    );
  }
}

export async function GET(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'gemini-deep-research-get',
    maxRequests: 30,
    globalMaxRequests: 120,
    windowMs: 60_000,
  });
  if (guardRes) return guardRes;

  try {
    const id = req.nextUrl.searchParams.get('id');
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      return NextResponse.json(
        { error: 'Missing interaction id.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();
    const result = await ai.interactions.get(id.trim());
    const extracted = extractStepsSummary(
      result as unknown as Parameters<typeof extractStepsSummary>[0]
    );

    return NextResponse.json({
      interactionId: result.id,
      status: result.status,
      text: extracted.fullOutput,
      thoughts: extracted.thoughts,
      searchCount: extracted.searchCount,
    });
  } catch (err) {
    console.error('[Gemini Deep-Research GET Error]', err);
    const { status, message } = extractApiErrorMessage(err);
    const sanitizedStatus = status >= 400 && status < 600 ? status : 500;
    return NextResponse.json(
      { error: sanitizedStatus === 500 ? 'Ichki server xatoligi yuz berdi.' : message },
      { status: sanitizedStatus }
    );
  }
}
