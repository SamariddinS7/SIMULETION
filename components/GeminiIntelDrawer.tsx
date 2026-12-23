'use client';

import React, { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import {
  X,
  Search,
  MapPin,
  BrainCircuit,
  Globe,
  ExternalLink,
  Upload,
  MessageSquare,
  Send,
  FolderOpen,
  Sparkles,
} from 'lucide-react';
import { computeMissionMetrics } from '@/lib/sim/engine';
import { SimulationState, UiLanguage } from '@/lib/sim/types';
import {
  AiPlacementAction,
  LibraryModelMeta,
  PlacedModelInstance,
} from '@/lib/models/placement';

interface GeminiIntelDrawerProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationState;
  libraryModels?: LibraryModelMeta[];
  placedModels?: PlacedModelInstance[];
  onApplyAiActions?: (actions: AiPlacementAction[]) => void;
  onOpenLibrary?: () => void;
  onAuthRequired?: () => void;
  defaultTab?: IntelTab;
  uiLang?: UiLanguage;
}

type IntelTab = 'chat' | 'analyze' | 'grounding' | 'embed' | 'research';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  appliedActions?: AiPlacementAction[];
}

interface EmbedMatch {
  id: string;
  title: string;
  category: string;
  summary: string;
  guidance: string;
  dossierSection: string;
  similarity: number;
}

interface GroundingLink {
  title: string;
  uri: string;
  kind: 'maps' | 'web';
}

export default function GeminiIntelDrawer({
  open,
  onClose,
  sim,
  libraryModels = [],
  placedModels = [],
  onApplyAiActions,
  onOpenLibrary,
  onAuthRequired,
  defaultTab = 'chat',
  uiLang = 'uz',
}: GeminiIntelDrawerProps) {
  const isUz = uiLang === 'uz';
  const [tab, setTab] = useState<IntelTab>(defaultTab);

  // Tab 0: AI Chat (3D Model Placement & Scene Commands)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Assalomu alaykum! Kutubxonangizdagi 3D modellarni nomi bo'yicha sahnaning istalgan joyiga o'rnatib beraman. Masalan: \"Yangi to'g'on modelini to'g'on o'rniga o'rnat\" yoki \"GES binosini ko'l qirg'og'iga joylashtir\".",
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');

  // Tab 1: Tactical Analyze
  const [analyzeModel, setAnalyzeModel] = useState<
    'gemini-4-hydrogen' | 'gemini-4-carbon' | 'gemini-4-neon' | 'gemini-3.5-flash-lite'
  >('gemini-4-hydrogen');
  const [analyzePrompt, setAnalyzePrompt] = useState(
    'Evaluate current USV obstacle clearance, target geolocation uncertainty, and recommend safe approach adjustments.'
  );
  const [analyzeLoading, setAnalyzeLoading] = useState(false);
  const [analyzeResult, setAnalyzeResult] = useState<string>('');
  const [analyzeError, setAnalyzeError] = useState<string>('');

  // Tab 2: Maps & Search Grounding
  const [groundingMode, setGroundingMode] = useState<'maps' | 'search'>('maps');
  const [groundingQuery, setGroundingQuery] = useState(
    'Emergency river rescue stations, hospitals, and river hydrography near Samarkand Zarafshan River'
  );
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingResult, setGroundingResult] = useState<string>('');
  const [groundingLinks, setGroundingLinks] = useState<GroundingLink[]>([]);
  const [groundingError, setGroundingError] = useState<string>('');

  // Tab 3: Semantic & Multimodal Search (gemini-embedding-2)
  const [embedQuery, setEmbedQuery] = useState(
    'What should the USV do if target coordinates expire or rangefinder is unavailable?'
  );
  const [embedImageB64, setEmbedImageB64] = useState<string | null>(null);
  const [embedImageMime, setEmbedImageMime] = useState<string>('image/png');
  const [embedImageName, setEmbedImageName] = useState<string>('');
  const [embedLoading, setEmbedLoading] = useState(false);
  const [embedMatches, setEmbedMatches] = useState<EmbedMatch[]>([]);
  const [embedError, setEmbedError] = useState<string>('');

  // Tab 4: Deep Research (deep-research-preview-04-2026)
  const [researchQuery, setResearchQuery] = useState(
    'Survey open-source river flood USV path planning algorithms and drone-to-USV water rescue target geolocation standards.'
  );
  const [researchId, setResearchId] = useState<string | null>(null);
  const [researchStatus, setResearchStatus] = useState<string>('');
  const [researchThoughts, setResearchThoughts] = useState<string[]>([]);
  const [researchText, setResearchText] = useState<string>('');
  const [researchError, setResearchError] = useState<string>('');
  const [researchSearches, setResearchSearches] = useState<number>(0);

  // Poll Deep Research interaction when active
  useEffect(() => {
    if (!researchId || researchStatus === 'completed' || researchStatus === 'failed') {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/gemini/deep-research?id=${encodeURIComponent(researchId)}`
        );
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 401) {
            onAuthRequired?.();
          }
          setResearchError(data.error || 'Polling failed');
          setResearchStatus('failed');
          return;
        }
        setResearchStatus(data.status || 'in_progress');
        if (Array.isArray(data.thoughts)) setResearchThoughts(data.thoughts);
        if (typeof data.text === 'string' && data.text) setResearchText(data.text);
        if (typeof data.searchCount === 'number') setResearchSearches(data.searchCount);
      } catch (e) {
        setResearchError(String(e));
        setResearchStatus('failed');
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [researchId, researchStatus, onAuthRequired]);

  useEffect(() => {
    if (!open || !onAuthRequired) return;
    let cancelled = false;
    fetch('/api/auth/access')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.required && !data?.authenticated) {
          onAuthRequired();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, onAuthRequired]);

  if (!open) return null;

  const buildTelemetrySummary = () => {
    const m = computeMissionMetrics(sim);
    return JSON.stringify({
      scenario: sim.scenario.name,
      region: sim.scenario.region,
      phase: sim.phase,
      elapsedS: m.elapsedS,
      dronePos: sim.drone.position,
      droneBatteryPct: sim.drone.batteryPct,
      usvMode: sim.usv.mode,
      usvSpeedMps: sim.usv.speedMps,
      minObstacleClearanceM: sim.usv.minObstacleClearanceM,
      humanState: sim.human.behaviourState,
      humanFatigue: sim.human.fatigue,
      trackId: sim.perception.trackId,
      behaviourLabel: sim.perception.behaviourLabel,
      uncertaintyRadiusM: sim.perception.uncertaintyRadiusM,
      meanGeolocationErrorM: m.meanGeolocationErrorM,
    });
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnalyzeLoading(true);
    setAnalyzeError('');
    try {
      const res = await fetch('/api/gemini/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: analyzeModel,
          prompt: analyzePrompt,
          telemetryContext: buildTelemetrySummary(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) onAuthRequired?.();
        setAnalyzeError(data.error || `Request failed (${res.status})`);
      } else {
        setAnalyzeResult(data.text || '');
      }
    } catch (err) {
      setAnalyzeError(String(err));
    } finally {
      setAnalyzeLoading(false);
    }
  };

  const handleGrounding = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroundingLoading(true);
    setGroundingError('');
    setGroundingLinks([]);
    try {
      const res = await fetch('/api/gemini/grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: groundingMode,
          query: groundingQuery,
          lat: sim.scenario.originGeo.lat,
          lng: sim.scenario.originGeo.lng,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) onAuthRequired?.();
        setGroundingError(data.error || `Grounding failed (${res.status})`);
      } else {
        setGroundingResult(data.text || '');
        setGroundingLinks(Array.isArray(data.links) ? data.links : []);
      }
    } catch (err) {
      setGroundingError(String(err));
    } finally {
      setGroundingLoading(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEmbedImageName(file.name);
    setEmbedImageMime(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setEmbedImageB64(base64);
    };
    reader.readAsDataURL(file);
  };

  const handleEmbedSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmbedLoading(true);
    setEmbedError('');
    try {
      const res = await fetch('/api/gemini/embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: embedQuery,
          imageBase64: embedImageB64,
          imageMimeType: embedImageMime,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) onAuthRequired?.();
        setEmbedError(data.error || `Embedding match failed (${res.status})`);
      } else {
        setEmbedMatches(Array.isArray(data.matches) ? data.matches : []);
      }
    } catch (err) {
      setEmbedError(String(err));
    } finally {
      setEmbedLoading(false);
    }
  };

  const handleStartResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setResearchError('');
    setResearchText('');
    setResearchThoughts([]);
    setResearchStatus('starting');
    try {
      const res = await fetch('/api/gemini/deep-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: researchQuery }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) onAuthRequired?.();
        setResearchError(data.error || `Deep Research failed (${res.status})`);
        setResearchStatus('failed');
      } else {
        setResearchId(data.interactionId);
        setResearchStatus(data.status || 'in_progress');
      }
    } catch (err) {
      setResearchError(String(err));
      setResearchStatus('failed');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatLoading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setChatError('');
    setChatLoading(true);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: chatMessages.map((m) => ({ role: m.role, text: m.text })),
          libraryModels,
          placedModels,
          scenarioId: sim.scenario.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) onAuthRequired?.();
        setChatError(data.error || `AI Chat xatosi (${res.status})`);
      } else {
        const actions: AiPlacementAction[] = Array.isArray(data.actions)
          ? data.actions
          : [];
        if (actions.length > 0 && onApplyAiActions) {
          onApplyAiActions(actions);
        }
        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text:
            data.reply ||
            (actions.length > 0
              ? 'Buyruq 3D sahnada bajarildi.'
              : 'Javob tayyor.'),
          appliedActions: actions,
        };
        setChatMessages((prev) => [...prev, assistantMsg]);
      }
    } catch (err) {
      setChatError(String(err));
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <aside
      aria-label="Gemini Intelligence and Hazard Grounding"
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[480px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {isUz ? 'AI va Geofazoviy Intellekt' : 'AI & Geospatial Intelligence'}
          </h2>
          <p className="text-xs text-slate-400">
            {isUz
              ? 'Xarita qidiruvi · Semantik moslik · Tahlil · Chuqur tadqiqot'
              : 'Grounding · Semantic Match · Reasoning · Deep Research'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isUz ? 'AI Intellekt panelini yopish' : 'Close AI Intelligence Drawer'}
          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Segmented Tool Tabs */}
      <div className="px-4 pt-3 pb-2 border-b border-slate-800 grid grid-cols-5 gap-1 bg-[#07090E]">
        <TabBtn
          active={tab === 'chat'}
          onClick={() => setTab('chat')}
          icon={<MessageSquare className="w-3.5 h-3.5" />}
          label={isUz ? 'AI Chat' : 'AI Chat'}
        />
        <TabBtn
          active={tab === 'analyze'}
          onClick={() => setTab('analyze')}
          icon={<BrainCircuit className="w-3.5 h-3.5" />}
          label={isUz ? 'Tahlil' : 'Analyze'}
        />
        <TabBtn
          active={tab === 'grounding'}
          onClick={() => setTab('grounding')}
          icon={<MapPin className="w-3.5 h-3.5" />}
          label={isUz ? 'Xarita' : 'Maps'}
        />
        <TabBtn
          active={tab === 'embed'}
          onClick={() => setTab('embed')}
          icon={<Search className="w-3.5 h-3.5" />}
          label={isUz ? 'Moslik' : 'Match'}
        />
        <TabBtn
          active={tab === 'research'}
          onClick={() => setTab('research')}
          icon={<Globe className="w-3.5 h-3.5" />}
          label={isUz ? 'Tadqiqot' : 'Research'}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* TAB 0: AI CHAT & 3D MODEL PLACEMENT */}
        {tab === 'chat' && (
          <div className="flex flex-col h-full min-h-[420px] space-y-3">
            <div className="p-2.5 rounded-lg border border-slate-800 bg-[#07090E] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  {isUz ? 'Kutubxona modellari' : 'Library models'} ({libraryModels.length})
                </span>
                {onOpenLibrary && (
                  <button
                    type="button"
                    onClick={onOpenLibrary}
                    className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-medium"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>{isUz ? "Kutubxonaga o'tish" : 'Open Library'}</span>
                  </button>
                )}
              </div>
              {libraryModels.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  {isUz
                    ? 'Hozircha model yuklanmagan. Kutubxonada .glb/.gltf fayl yuklab nom bering.'
                    : 'No models uploaded yet. Upload a .glb/.gltf file in Library and name it.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {libraryModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        const isVessel = /hitem3d|usv|ship|boat|kema|qayiq/i.test(
                          `${m.name} ${m.fileName}`
                        );
                        setChatInput(
                          isVessel
                            ? `"${m.name}" modelini USV bilan almashtir`
                            : `"${m.name}" modelini to'g'on o'rniga o'rnat`
                        );
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-cyan-200 transition-colors"
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              data-testid="ai-chat-messages"
              className="flex-1 overflow-y-auto space-y-2.5 pr-1 max-h-[420px]"
            >
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3 rounded-xl text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'ml-6 bg-cyan-950/40 border border-cyan-700/50 text-cyan-100'
                      : 'mr-4 bg-[#07090E] border border-slate-800 text-slate-200'
                  }`}
                >
                  <div className="prose prose-invert prose-xs max-w-none">
                    <Markdown>{msg.text}</Markdown>
                  </div>
                  {msg.appliedActions && msg.appliedActions.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-slate-800 space-y-1">
                      {msg.appliedActions.map((act, idx) => (
                        <div
                          key={idx}
                          className="text-[10px] font-mono text-emerald-300"
                        >
                          {act.type === 'place_model'
                            ? `✓ O'rnatildi: "${act.instance.modelName}" → ${act.instance.locationLabel}`
                            : act.type === 'remove_model'
                              ? `✓ Olib tashlandi: ${act.removeAll ? 'Barchasi' : act.modelName}`
                              : `✓ Kamera yo'naltirildi: ${act.label}`}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {chatLoading && (
                <div className="mr-4 p-3 rounded-xl bg-[#07090E] border border-slate-800 text-xs text-cyan-300 font-mono">
                  {isUz ? 'AI buyruqni bajarmoqda...' : 'Executing command...'}
                </div>
              )}
            </div>

            {chatError && <ErrorBox message={chatError} />}

            <form onSubmit={handleSendChat} className="flex items-end gap-2 pt-1">
              <textarea
                data-testid="ai-chat-input"
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChat(e);
                  }
                }}
                placeholder={
                  isUz
                    ? "Model nomi va joyini yozing (masalan: Yangi To'g'on ni ko'l qirg'og'iga joylashtir)..."
                    : 'Type model name and location (e.g. Place New Dam at the lake shore)...'
                }
                className="flex-1 p-2.5 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500 resize-none"
              />
              <button
                type="submit"
                data-testid="ai-chat-send-btn"
                disabled={chatLoading || !chatInput.trim()}
                aria-label={isUz ? 'Yuborish' : 'Send'}
                className="px-3.5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* TAB 1: ANALYZE */}
        {tab === 'analyze' && (
          <form onSubmit={handleAnalyze} className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="analyze-model-select"
                className="block text-xs font-medium text-slate-300"
              >
                {isUz ? 'Tahlil modeli' : 'Reasoning Model'}
              </label>
              <select
                id="analyze-model-select"
                value={analyzeModel}
                onChange={(e) =>
                  setAnalyzeModel(e.target.value as typeof analyzeModel)
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                <option value="gemini-4-hydrogen">
                  Gemini 4 Hydrogen (Free-Tier · General Reasoning)
                </option>
                <option value="gemini-3.5-flash-lite">
                  Gemini 3.5 Flash Lite (Fast Alert Triage)
                </option>
                <option value="gemini-4-carbon">
                  Gemini 4 Carbon (High Thinking · Paid Key)
                </option>
                <option value="gemini-4-neon">
                  Gemini 4 Neon (Complex Planning · Paid Key)
                </option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="analyze-prompt"
                className="block text-xs font-medium text-slate-300"
              >
                {isUz
                  ? "Taktik so'rov (telemetriya avtomatik biriktiriladi)"
                  : 'Tactical Query (Telemetry Attached Automatically)'}
              </label>
              <textarea
                id="analyze-prompt"
                rows={3}
                value={analyzePrompt}
                onChange={(e) => setAnalyzePrompt(e.target.value)}
                className="w-full p-2.5 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <button
              type="submit"
              disabled={analyzeLoading}
              className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition-colors"
            >
              {analyzeLoading
                ? isUz
                  ? 'Missiya tahlil qilinmoqda...'
                  : 'Analyzing Mission State...'
                : isUz
                  ? 'Missiya tahlilini boshlash'
                  : 'Run Mission Analysis'}
            </button>

            {analyzeError && <ErrorBox message={analyzeError} />}
            {analyzeResult && (
              <div className="p-3.5 rounded-lg border border-slate-800 bg-[#07090E] prose prose-invert prose-xs max-w-none text-xs leading-relaxed text-slate-200">
                <Markdown>{analyzeResult}</Markdown>
              </div>
            )}
          </form>
        )}

        {/* TAB 2: MAPS & SEARCH GROUNDING */}
        {tab === 'grounding' && (
          <form onSubmit={handleGrounding} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setGroundingMode('maps');
                  setGroundingQuery(
                    `Emergency river rescue stations, bridges, and hospitals near ${sim.scenario.region}`
                  );
                }}
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                  groundingMode === 'maps'
                    ? 'border-cyan-500 bg-cyan-950/30 text-cyan-200'
                    : 'border-slate-800 bg-[#07090E] text-slate-400'
                }`}
              >
                {isUz ? 'Google Maps asoslash' : 'Google Maps Grounding'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setGroundingMode('search');
                  setGroundingQuery(
                    `Recent flood hydrology and river basin discharge data for ${sim.scenario.region}`
                  );
                }}
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                  groundingMode === 'search'
                    ? 'border-cyan-500 bg-cyan-950/30 text-cyan-200'
                    : 'border-slate-800 bg-[#07090E] text-slate-400'
                }`}
              >
                {isUz ? 'Google Search asoslash' : 'Google Search Grounding'}
              </button>
            </div>

            <div className="text-[11px] font-mono text-slate-400">
              {isUz ? 'Tayanch nuqta' : 'Anchor'}: {sim.scenario.originGeo.lat.toFixed(4)},{' '}
              {sim.scenario.originGeo.lng.toFixed(4)} ({sim.scenario.region})
            </div>

            <textarea
              aria-label="Grounding Query"
              rows={3}
              value={groundingQuery}
              onChange={(e) => setGroundingQuery(e.target.value)}
              className="w-full p-2.5 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
            />

            <button
              type="submit"
              disabled={groundingLoading}
              className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition-colors"
            >
              {groundingLoading
                ? isUz
                  ? 'Manbalar qidirilmoqda...'
                  : 'Querying Grounded Sources...'
                : groundingMode === 'maps'
                  ? isUz
                    ? 'Google Maps obyektlarini topish'
                    : 'Query Google Maps Places'
                  : isUz
                    ? 'Google Search orqali qidirish'
                    : 'Query Google Search'}
            </button>

            {groundingError && <ErrorBox message={groundingError} />}
            {groundingResult && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-lg border border-slate-800 bg-[#07090E] prose prose-invert prose-xs max-w-none text-xs leading-relaxed text-slate-200">
                  <Markdown>{groundingResult}</Markdown>
                </div>
                {groundingLinks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-300">
                      {isUz ? 'Tasdiqlangan manbalar' : 'Grounded Sources'} ({groundingLinks.length})
                    </div>
                    {groundingLinks.map((lnk, idx) => (
                      <a
                        key={`${lnk.uri}-${idx}`}
                        href={lnk.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between p-2.5 rounded-lg border border-slate-800 bg-[#07090E] hover:border-cyan-500 text-xs text-cyan-300"
                      >
                        <span className="truncate pr-2">{lnk.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        )}

        {/* TAB 3: SEMANTIC & MULTIMODAL EMBEDDING MATCH */}
        {tab === 'embed' && (
          <form onSubmit={handleEmbedSearch} className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="embed-query"
                className="block text-xs font-medium text-slate-300"
              >
                {isUz
                  ? 'Semantik protokol va hujjat qidiruvi (gemini-embedding-2)'
                  : 'Semantic Protocol & Dossier Search (gemini-embedding-2)'}
              </label>
              <textarea
                id="embed-query"
                rows={2}
                value={embedQuery}
                onChange={(e) => setEmbedQuery(e.target.value)}
                className="w-full p-2.5 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <label className="flex items-center justify-between p-2.5 rounded-lg border border-dashed border-slate-700 bg-[#07090E] cursor-pointer hover:border-cyan-500 text-xs text-slate-300">
              <span className="flex items-center gap-2 truncate">
                <Upload className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                {embedImageName ||
                  (isUz
                    ? 'Ixtiyoriy: multimodal qidiruv uchun havo/suv rasmini biriktiring'
                    : 'Optional: Attach aerial/water image for multimodal match')}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="sr-only"
              />
            </label>

            <button
              type="submit"
              disabled={embedLoading}
              className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition-colors"
            >
              {embedLoading
                ? isUz
                  ? "O'xshashlik hisoblanmoqda..."
                  : 'Computing Cosine Similarity...'
                : isUz
                  ? 'Mos protokollarni saralash'
                  : 'Rank Matching Protocols'}
            </button>

            {embedError && <ErrorBox message={embedError} />}
            {embedMatches.length > 0 && (
              <div className="space-y-2">
                {embedMatches.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-lg border border-slate-800 bg-[#07090E] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-cyan-400">
                      <span>
                        {m.category} · {m.dossierSection}
                      </span>
                      <span>sim {m.similarity.toFixed(3)}</span>
                    </div>
                    <h4 className="text-xs font-semibold text-slate-100">
                      {m.title}
                    </h4>
                    <p className="text-[11px] text-slate-300">{m.summary}</p>
                    <p className="text-[11px] text-slate-400">{m.guidance}</p>
                  </div>
                ))}
              </div>
            )}
          </form>
        )}

        {/* TAB 4: DEEP RESEARCH */}
        {tab === 'research' && (
          <form onSubmit={handleStartResearch} className="space-y-3">
            <div className="p-3 rounded-lg border border-slate-800 bg-[#07090E] text-[11px] text-slate-300">
              {isUz ? (
                <>
                  Chuqur tadqiqot agenti (<span className="font-mono">deep-research-preview-04-2026</span>).
                  Sozlamalarda faol kalit talab qilinadi.
                </>
              ) : (
                <>
                  Uses Gemini Deep Research (<span className="font-mono">deep-research-preview-04-2026</span>).
                  Requires a billing-enabled key selected in Settings &gt; Secrets.
                </>
              )}
            </div>
            <textarea
              aria-label="Deep Research Prompt"
              rows={3}
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              className="w-full p-2.5 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={researchStatus === 'in_progress' || researchStatus === 'starting'}
              className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition-colors"
            >
              {researchStatus === 'in_progress' || researchStatus === 'starting'
                ? isUz
                  ? 'Fon tadqiqoti bajarilmoqda...'
                  : 'Running Background Research...'
                : isUz
                  ? 'Chuqur tadqiqotni boshlash'
                  : 'Launch Deep Research Agent'}
            </button>

            {researchStatus && (
              <div className="text-xs font-mono text-slate-400">
                {isUz ? 'Holat' : 'Status'}: {researchStatus} · {isUz ? 'Qidiruvlar' : 'Web Searches'}: {researchSearches}
              </div>
            )}
            {researchError && <ErrorBox message={researchError} />}
            {researchThoughts.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-300">
                  {isUz ? 'Agent jarayoni' : 'Agent Progress'}
                </div>
                {researchThoughts.slice(-3).map((th, i) => (
                  <div
                    key={i}
                    className="p-2 rounded border border-slate-800 bg-[#07090E] text-[11px] text-slate-400"
                  >
                    {th}
                  </div>
                ))}
              </div>
            )}
            {researchText && (
              <div className="p-3.5 rounded-lg border border-slate-800 bg-[#07090E] prose prose-invert prose-xs max-w-none text-xs leading-relaxed text-slate-200">
                <Markdown>{researchText}</Markdown>
              </div>
            )}
          </form>
        )}
      </div>
    </aside>
  );
}

function TabBtn({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
        active
          ? 'bg-slate-800 text-cyan-300'
          : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-950/20 text-xs text-rose-200">
      {message}
    </div>
  );
}
