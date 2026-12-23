import { FunctionDeclaration, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { extractApiErrorMessage, getGeminiClient } from '@/lib/gemini';
import { guardApiRequest, readJsonBodyWithLimit } from '@/lib/apiGuard';
import {
  AiPlacementAction,
  LibraryModelMeta,
  PlacedModelInstance,
  WORLD_LOCATION_PRESETS,
  findLibraryModelByName,
  resolveWorldPlacement,
} from '@/lib/models/placement';
import { SCENARIOS } from '@/lib/sim/scenarios';
import { ScenarioId } from '@/lib/sim/types';

interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

const placeLibraryModelDeclaration: FunctionDeclaration = {
  name: 'place_library_model',
  description:
    'Places a 3D model from the user Kutubxona (3D Model Library) into the Three.js scene at a named world landmark or custom (x, z) coordinates.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      modelName: {
        type: Type.STRING,
        description:
          'Exact or closest name (or fileName) of the saved 3D model from the library.',
      },
      locationName: {
        type: Type.STRING,
        description:
          'Target landmark ID or phrase: "usv" (avtonom USV kemasi o\'rniga), "dam" (to\'g\'on o\'rni), "lake_shore" (muzlik ko\'li qirg\'og\'i), "lake" (ko\'l markazi), "rescue_station" (qutqaruv stansiyasi), "river_sar" (daryo markazi), "river_bank_north", "river_bank_south", "confluence" (daryo-dengiz qo\'shilishi/sohil), "downstream_valley" (quyi vodiy), "upstream_gorge" (yuqori dara), "mountain_peak" (tog\' cho\'qqisi), or "custom".',
      },
      x: {
        type: Type.NUMBER,
        description: 'Optional custom world X coordinate in meters (used when locationName is "custom").',
      },
      z: {
        type: Type.NUMBER,
        description: 'Optional custom world Z coordinate in meters (used when locationName is "custom").',
      },
      scaleMultiplier: {
        type: Type.NUMBER,
        description: 'Optional relative scale multiplier (default 1.0, range 0.2 to 5.0).',
      },
      rotationDeg: {
        type: Type.NUMBER,
        description: 'Optional Y-axis rotation in degrees (0 to 360).',
      },
      replaceDam: {
        type: Type.BOOLEAN,
        description:
          'Set true if placing the model as a replacement for the default concrete dam at the dam site.',
      },
      replaceUsv: {
        type: Type.BOOLEAN,
        description:
          'Set true if replacing the default autonomous USV rescue boat with this custom 3D model so it inherits all USV physics, wake, cameras, and navigation.',
      },
      replaceDrone: {
        type: Type.BOOLEAN,
        description:
          'Set true if replacing the default autonomous SAR drone with this custom 3D drone model so it flies the aerial search mission.',
      },
    },
    required: ['modelName', 'locationName'],
  },
};

const removePlacedModelDeclaration: FunctionDeclaration = {
  name: 'remove_placed_model',
  description: 'Removes a placed 3D library model (or all placed models) from the 3D scene.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      modelName: {
        type: Type.STRING,
        description: 'Name of the model to remove from the scene.',
      },
      removeAll: {
        type: Type.BOOLEAN,
        description: 'True to remove all placed library models from the scene.',
      },
    },
  },
};

const focusCameraDeclaration: FunctionDeclaration = {
  name: 'focus_camera',
  description: 'Moves the 3D viewport camera to inspect a specific landmark or coordinate.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      locationName: {
        type: Type.STRING,
        description: 'Landmark ID or phrase to look at (e.g. dam, lake_shore, confluence, rescue_station).',
      },
      x: {
        type: Type.NUMBER,
        description: 'Optional explicit world X coordinate.',
      },
      z: {
        type: Type.NUMBER,
        description: 'Optional explicit world Z coordinate.',
      },
    },
    required: ['locationName'],
  },
};

export async function POST(req: NextRequest) {
  const guardRes = guardApiRequest(req, {
    routeKey: 'gemini-chat',
    maxRequests: 25,
    globalMaxRequests: 100,
    windowMs: 60_000,
  });
  if (guardRes) return guardRes;

  const bodyRes = await readJsonBodyWithLimit<Record<string, unknown>>(req, 64 * 1024);
  if (!bodyRes.ok) return bodyRes.response;

  try {
    const body = bodyRes.data;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message) {
      return NextResponse.json({ error: 'Xabar matni bo‘sh.' }, { status: 400 });
    }

    if (body.history !== undefined && !Array.isArray(body.history)) {
      return NextResponse.json({ error: 'Invalid history payload.' }, { status: 400 });
    }
    const rawHistory = (body.history as unknown[]) ?? [];
    const history: ChatHistoryMessage[] = [];
    for (const h of rawHistory) {
      if (!h || typeof h !== 'object' || Array.isArray(h)) {
        return NextResponse.json({ error: 'Invalid history item format.' }, { status: 400 });
      }
      const item = h as Record<string, unknown>;
      if (item.role !== 'user' && item.role !== 'assistant') {
        return NextResponse.json({ error: 'Invalid history item role.' }, { status: 400 });
      }
      if (typeof item.text !== 'string') {
        return NextResponse.json({ error: 'Invalid history item text.' }, { status: 400 });
      }
      history.push({ role: item.role, text: item.text });
    }

    if (body.libraryModels !== undefined && !Array.isArray(body.libraryModels)) {
      return NextResponse.json({ error: 'Invalid libraryModels payload.' }, { status: 400 });
    }
    const rawLibraryModels = (body.libraryModels as unknown[]) ?? [];
    const libraryModels: LibraryModelMeta[] = [];
    for (const m of rawLibraryModels) {
      if (!m || typeof m !== 'object' || Array.isArray(m)) {
        return NextResponse.json({ error: 'Invalid library model format.' }, { status: 400 });
      }
      libraryModels.push(m as LibraryModelMeta);
    }

    if (body.placedModels !== undefined && !Array.isArray(body.placedModels)) {
      return NextResponse.json({ error: 'Invalid placedModels payload.' }, { status: 400 });
    }
    const rawPlacedModels = (body.placedModels as unknown[]) ?? [];
    const placedModels: PlacedModelInstance[] = [];
    for (const p of rawPlacedModels) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        return NextResponse.json({ error: 'Invalid placed model format.' }, { status: 400 });
      }
      placedModels.push(p as PlacedModelInstance);
    }

    const scenarioId: ScenarioId =
      typeof body.scenarioId === 'string' && Object.hasOwn(SCENARIOS, body.scenarioId)
        ? (body.scenarioId as ScenarioId)
        : 'river_flood';

    const scenario = SCENARIOS[scenarioId];
    const ai = getGeminiClient();

    const modelCatalogText =
      libraryModels.length > 0
        ? libraryModels
            .map(
              (m, idx) =>
                `${idx + 1}. Name: "${m.name}" (File: ${m.fileName}, ID: ${m.id}, ${(m.sizeBytes / 1024).toFixed(1)} KB)`
            )
            .join('\n')
        : 'Hozircha kutubxonada saqlangan 3D model yo‘q.';

    const placedCatalogText =
      placedModels.length > 0
        ? placedModels
            .map(
              (p) =>
                `- "${p.modelName}" @ ${p.locationLabel} (x=${Math.round(p.x)}, y=${Math.round(p.y)}, z=${Math.round(p.z)}, scale=${p.scaleMultiplier}x)`
            )
            .join('\n')
        : 'Sahnaga hozircha qo‘shimcha kutubxona modeli o‘rnatilmagan.';

    const landmarkText = WORLD_LOCATION_PRESETS.map(
      (loc) => `- ${loc.id}: ${loc.labelUz} (${loc.description})`
    ).join('\n');

    const systemInstruction =
      `You are the HydroTwin SAR 3D Scene AI Assistant speaking Uzbek (or matching the user's language). ` +
      `Your primary job is to help the user place, manage, and inspect custom 3D (.glb/.gltf) models from their "Kutubxona" (3D Model Library) into the Three.js terrain scene.\n\n` +
      `CURRENT KUTUBXONA MODELS:\n${modelCatalogText}\n\n` +
      `CURRENTLY PLACED MODELS IN SCENE:\n${placedCatalogText}\n\n` +
      `AVAILABLE LANDMARK LOCATIONS:\n${landmarkText}\n\n` +
      `RULES:\n` +
      `1. Whenever the user asks to place, install, move, or swap a model by its name (e.g. "Yangi to'g'on modelini to'g'on o'rniga o'rnat", "hitem3d modelini USV bilan almashtir"), ALWAYS call \`place_library_model\` with the matching modelName from CURRENT KUTUBXONA MODELS and the appropriate locationName.\n` +
      `2. If they ask to replace the autonomous rescue boat / USV (e.g. "USV bilan almashtir", "USV sifatida ishlat", "kema o'rniga"), set locationName: "usv" and replaceUsv: true. If they ask to replace the SAR drone (e.g. "dron o'rniga", "dron sifatida"), set locationName: "drone" and replaceDrone: true. If they ask to replace the dam ("to'g'on o'rniga"), set replaceDam: true.\n` +
      `3. If the requested model name does not exist in Kutubxona, politely inform the user in Uzbek which models ARE currently saved in Kutubxona (or tell them to upload it in the Kutubxona tab first). Do NOT hallucinate a tool call for a nonexistent model.\n` +
      `4. When removing a model, call \`remove_placed_model\`.\n` +
      `5. Keep responses concise, helpful, and in clear Uzbek.`;

    const contents = [
      ...history.slice(-8).map((h) => ({
        role: h.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: h.text }],
      })),
      { role: 'user' as const, parts: [{ text: message }] },
    ];

    const actions: AiPlacementAction[] = [];

    const callChatModel = async (reqContents: typeof contents | Array<Record<string, unknown>>) => {
      const toolCfg = {
        systemInstruction,
        tools: [
          {
            functionDeclarations: [
              placeLibraryModelDeclaration,
              removePlacedModelDeclaration,
              focusCameraDeclaration,
            ],
          },
        ],
      };
      try {
        return await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: reqContents as never,
          config: toolCfg,
        });
      } catch (err) {
        const { status, message: errMsg } = extractApiErrorMessage(err);
        if (status === 503 || /503|UNAVAILABLE|high demand/i.test(errMsg)) {
          return await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: reqContents as never,
            config: toolCfg,
          });
        }
        throw err;
      }
    };

    let response = await callChatModel(contents);

    for (let round = 0; round < 2; round++) {
      const calls = response.functionCalls;
      if (!calls || calls.length === 0) break;

      const modelParts = response.candidates?.[0]?.content?.parts ?? [];
      const responseParts: Array<{
        functionResponse: { name: string; response: Record<string, unknown> };
      }> = [];

      for (const call of calls) {
        const args = (call.args ?? {}) as Record<string, unknown>;
        if (call.name === 'place_library_model') {
          const requestedModel = typeof args.modelName === 'string' ? args.modelName : '';
          const matched = findLibraryModelByName(libraryModels, requestedModel);
          if (!matched) {
            responseParts.push({
              functionResponse: {
                name: 'place_library_model',
                response: {
                  ok: false,
                  error: `Model "${requestedModel}" Kutubxonada topilmadi.`,
                  availableModels: libraryModels.map((m) => m.name),
                },
              },
            });
            continue;
          }

          const locationName =
            typeof args.locationName === 'string' ? args.locationName : 'rescue_station';
          const customX = typeof args.x === 'number' ? args.x : undefined;
          const customZ = typeof args.z === 'number' ? args.z : undefined;
          const resolved = resolveWorldPlacement(locationName, scenario, {
            x: customX,
            z: customZ,
          });

          const scaleMultiplier =
            typeof args.scaleMultiplier === 'number' && Number.isFinite(args.scaleMultiplier)
              ? Math.max(0.15, Math.min(8, args.scaleMultiplier))
              : 1;
          const rotationDeg =
            typeof args.rotationDeg === 'number' && Number.isFinite(args.rotationDeg)
              ? args.rotationDeg
              : 0;
          const replaceDam =
            typeof args.replaceDam === 'boolean'
              ? args.replaceDam
              : resolved.defaultReplaceDam;
          const replaceUsv =
            typeof args.replaceUsv === 'boolean'
              ? args.replaceUsv
              : resolved.defaultReplaceUsv;
          const replaceDrone =
            typeof args.replaceDrone === 'boolean'
              ? args.replaceDrone
              : Boolean(resolved.defaultReplaceDrone);

          const instance: PlacedModelInstance = {
            instanceId: `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            modelId: matched.id,
            modelName: matched.name,
            locationId: replaceUsv ? 'usv' : replaceDrone ? 'drone' : resolved.locationId,
            locationLabel: replaceUsv
              ? "Avtonom USV kemasi o'rnida"
              : replaceDrone
                ? "Avtonom SAR droni o'rnida"
                : resolved.locationLabel,
            x: resolved.x,
            y: resolved.y,
            z: resolved.z,
            targetSizeM: replaceUsv ? 3.9 : replaceDrone ? 2.8 : resolved.defaultTargetSizeM,
            scaleMultiplier,
            rotationDeg,
            replaceDam: replaceUsv || replaceDrone ? false : replaceDam,
            replaceUsv,
            replaceDrone: replaceUsv ? false : replaceDrone,
            placedAt: Date.now(),
          };

          actions.push({ type: 'place_model', instance });
          actions.push({
            type: 'focus_camera',
            x: resolved.x,
            z: resolved.z,
            label: instance.locationLabel,
          });

          responseParts.push({
            functionResponse: {
              name: 'place_library_model',
              response: {
                ok: true,
                placedModel: matched.name,
                locationLabel: instance.locationLabel,
                x: Math.round(resolved.x),
                y: Number(resolved.y.toFixed(1)),
                z: Math.round(resolved.z),
                replaceDam: instance.replaceDam,
                replaceUsv,
                replaceDrone: instance.replaceDrone,
              },
            },
          });
        } else if (call.name === 'remove_placed_model') {
          const removeAll = args.removeAll === true;
          const requestedModel = typeof args.modelName === 'string' ? args.modelName : '';
          actions.push({
            type: 'remove_model',
            modelName: requestedModel || undefined,
            removeAll,
          });
          responseParts.push({
            functionResponse: {
              name: 'remove_placed_model',
              response: { ok: true, removed: removeAll ? 'all' : requestedModel },
            },
          });
        } else if (call.name === 'focus_camera') {
          const locationName =
            typeof args.locationName === 'string' ? args.locationName : 'rescue_station';
          const resolved = resolveWorldPlacement(locationName, scenario, {
            x: typeof args.x === 'number' ? args.x : undefined,
            z: typeof args.z === 'number' ? args.z : undefined,
          });
          actions.push({
            type: 'focus_camera',
            x: resolved.x,
            z: resolved.z,
            label: resolved.locationLabel,
          });
          responseParts.push({
            functionResponse: {
              name: 'focus_camera',
              response: {
                ok: true,
                locationLabel: resolved.locationLabel,
                x: Math.round(resolved.x),
                z: Math.round(resolved.z),
              },
            },
          });
        }
      }

      response = await callChatModel([
        ...contents,
        { role: 'model', parts: modelParts },
        { role: 'user', parts: responseParts },
      ]);
    }

    return NextResponse.json({
      reply: response.text ?? '',
      actions,
    });
  } catch (err) {
    console.error('[Gemini Chat Error]', err);
    const { status, message } = extractApiErrorMessage(err);
    const sanitizedStatus = status >= 400 && status < 600 ? status : 500;
    return NextResponse.json(
      { error: sanitizedStatus === 500 ? 'Ichki server xatoligi yuz berdi.' : message },
      { status: sanitizedStatus }
    );
  }
}
