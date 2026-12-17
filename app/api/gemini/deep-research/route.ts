import { NextRequest, NextResponse } from 'next/server';
import { extractApiErrorMessage, getGeminiClient } from '@/lib/gemini';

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
  try {
    const body = await req.json();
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
    const { status, message } = extractApiErrorMessage(err);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json(
        { error: 'Missing interaction id.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();
    const result = await ai.interactions.get(id);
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
    const { status, message } = extractApiErrorMessage(err);
    return NextResponse.json({ error: message }, { status });
  }
}
