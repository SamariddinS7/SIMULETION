import { NextRequest, NextResponse } from 'next/server';
import { extractApiErrorMessage, getGeminiClient } from '@/lib/gemini';
import {
  cosineSimilarity,
  PROTOCOL_CORPUS,
} from '@/lib/knowledge/protocols';

let cachedCorpusEmbeddings: number[][] | null = null;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const imageBase64 =
      typeof body.imageBase64 === 'string' ? body.imageBase64 : null;
    const imageMimeType =
      typeof body.imageMimeType === 'string' ? body.imageMimeType : 'image/png';

    if (!query && !imageBase64) {
      return NextResponse.json(
        { error: 'Provide a text query or an image to match.' },
        { status: 400 }
      );
    }

    const ai = getGeminiClient();

    // Embed corpus once and cache in server memory
    if (!cachedCorpusEmbeddings) {
      const corpusTexts = PROTOCOL_CORPUS.map(
        (p) => `${p.title}. ${p.category}. ${p.summary} ${p.guidance}`
      );
      const corpusRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: corpusTexts,
      });
      cachedCorpusEmbeddings = (corpusRes.embeddings ?? []).map(
        (e) => e.values ?? []
      );
    }

    const queryParts: Array<
      string | { inlineData: { data: string; mimeType: string } }
    > = [];
    if (query) queryParts.push(query);
    if (imageBase64) {
      queryParts.push({
        inlineData: {
          data: imageBase64,
          mimeType: imageMimeType,
        },
      });
    }

    const queryRes = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: queryParts.length === 1 ? queryParts[0] : queryParts,
    });

    const queryVector = queryRes.embeddings?.[0]?.values ?? [];
    if (queryVector.length === 0) {
      return NextResponse.json(
        { error: 'Failed to generate query embedding.' },
        { status: 500 }
      );
    }

    const ranked = PROTOCOL_CORPUS.map((item, idx) => ({
      ...item,
      similarity: Number(
        cosineSimilarity(queryVector, cachedCorpusEmbeddings![idx] ?? []).toFixed(4)
      ),
    }))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 4);

    return NextResponse.json({
      model: 'gemini-embedding-2',
      matches: ranked,
    });
  } catch (err) {
    const { status, message } = extractApiErrorMessage(err);
    return NextResponse.json({ error: message }, { status });
  }
}
