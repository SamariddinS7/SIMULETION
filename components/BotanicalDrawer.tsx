'use client';

import React, { useMemo, useState } from 'react';
import {
  X,
  Trees,
  Search,
  Wind,
  Sun,
  Waves,
  Mountain,
  Layers,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  Compass,
} from 'lucide-react';
import { BOTANICAL_SPECIES_CATALOG } from '@/lib/sim/botanicalCatalog';
import { generateBasinVegetationPlan } from '@/lib/sim/vegetation';
import { ScenarioDefinition, UiLanguage } from '@/lib/sim/types';

interface BotanicalDrawerProps {
  open: boolean;
  onClose: () => void;
  windSpeedMps: number;
  scenario: ScenarioDefinition;
  uiLang?: UiLanguage;
}

const GITHUB_TECH_REPOS = [
  {
    name: 'Poly-Haven/polyhavenassets',
    url: 'https://github.com/Poly-Haven/polyhavenassets.git',
    role: 'PBR Teksturalar & Tuproq Stratigrafiyasi',
    desc: 'O, A, B, C tuproq qatlamlari, po\'stloq, tosh va PBR relef normal xaritalari',
    tag: 'PBR / Material',
  },
  {
    name: 'jrouwe/JoltPhysics',
    url: 'https://github.com/jrouwe/JoltPhysics.git',
    role: '6-DOF Gidrodinamika & FSI Fizikasi',
    desc: 'Arximed suzuvchanlik kuchi, oqim qarshiligi, ko\'tarish kuchi va USV to\'qnashuv dinamikasi',
    tag: 'Fizika / FSI',
  },
  {
    name: 'yuukiLike/bamboo-old-house',
    url: 'https://github.com/yuukiLike/bamboo-old-house.git',
    role: 'Bambuk O\'rmonlari Ekotizimi',
    desc: 'Bo\'g\'inli bambuk poyalari, egiluvchan novdalar va qirg\'oq bo\'yi voha guruhlari',
    tag: 'Bambuk / Flora',
  },
  {
    name: 'Samukashvili/LUMEN-PS',
    url: 'https://github.com/Samukashvili/LUMEN-PS.git',
    role: 'Barg Xlorofill Nur O\'tkazuvchanligi (SSS)',
    desc: 'Quyosh nurining bargdan o\'tib yonishi (subsurface scattering) va shamol tebranish fizikasi',
    tag: 'Optika / SSS',
  },
  {
    name: 'leoawen/fluffytree-threejs',
    url: 'https://github.com/leoawen/fluffytree-threejs.git',
    role: 'Yumshoq Tojli Volumetrik Daraxtlar',
    desc: 'Sferalashtirilgan tashqi normallar, quyoshli toj nuri va ichki ambient okklyuziya',
    tag: 'FluffyTree / Toj',
  },
  {
    name: 'dgreenheck/ez-tree',
    url: 'https://github.com/dgreenheck/ez-tree.git',
    role: 'Protsedural Shoxlanish & Daraxt Skeleti',
    desc: 'Botanika qonuniyatlariga ko\'ra gnarled tanalar, torayish va shoxlarning egilishi',
    tag: 'Protsedural Shox',
  },
  {
    name: 'martinRenou/threejs-water & evanw/webgl-water',
    url: 'https://github.com/martinRenou/threejs-water.git',
    role: '2D GPU To\'lqin PDE & Sinishi',
    desc: 'Daryo oqimi adveksiyasi, USV kema izi (wake) va suv tubi kaustikasi',
    tag: 'Suv To\'lqini',
  },
  {
    name: 'VictorZakharov/threejs-nanites',
    url: 'https://github.com/VictorZakharov/threejs-nanites.git',
    role: '3-Bosqichli Nanites LOD Klasterizatsiyasi',
    desc: '13x8.8 km watershed bo\'ylab 100 baravar oshirilgan o\'simliklarni GPU orqali striming qilish',
    tag: 'Nanites LOD',
  },
];

const ZONE_FILTERS = [
  { id: 'all', label: 'Barchasi (80)' },
  { id: 'tropical', label: 'Tropik (0-300m)' },
  { id: 'subtropical', label: 'Subtropik (50-900m)' },
  { id: 'temperate', label: 'Mo\'tadil (150-1300m)' },
  { id: 'boreal', label: 'Boreal Ignabarg (500-2200m)' },
  { id: 'subalpine', label: 'Subalp (800-3000m)' },
  { id: 'alpine', label: 'Alp & Tundra (1500-4300m)' },
  { id: 'riparian', label: "Daryo Bo'yi & Hovuz Qamishzori" },
  { id: 'coastal', label: "Sohil & Orol" },
];

export default function BotanicalDrawer({
  open,
  onClose,
  windSpeedMps,
  scenario,
  uiLang = 'uz',
}: BotanicalDrawerProps) {
  const isUz = uiLang === 'uz';
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedZone, setSelectedZone] = useState('all');
  const [activeTab, setActiveTab] = useState<'catalog' | 'tech_stack' | 'physics'>('catalog');

  const vegSummary = useMemo(() => {
    if (!open) return null;
    const plan = generateBasinVegetationPlan(scenario);
    return {
      distinctSpeciesCount: plan.distinctSpeciesCount,
      treesAndShrubsTotal: plan.treesAndShrubsTotal,
      groundFloraTotal: plan.groundFloraTotal,
      climateBreakdown: plan.climateBreakdown,
      countsBySpeciesId: plan.countsBySpeciesId,
    };
  }, [open, scenario]);

  const filteredSpecies = useMemo(() => {
    return BOTANICAL_SPECIES_CATALOG.filter((s) => {
      const matchZone =
        selectedZone === 'all' ||
        s.climateZone === selectedZone ||
        (selectedZone === 'riparian' && s.canopyStyle === 'bamboo_culm');
      const matchSearch =
        searchTerm.trim() === '' ||
        s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.scientificName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.climateZone.toLowerCase().includes(searchTerm.toLowerCase());
      return matchZone && matchSearch;
    });
  }, [selectedZone, searchTerm]);

  if (!open) return null;

  return (
    <aside
      aria-label={isUz ? 'Botanika va Fizik Ekotizim' : 'Botanical & Physics Ecosystem'}
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[480px] bg-[#0A0D14]/98 border-l border-slate-800 text-slate-100 flex flex-col shadow-2xl animate-in slide-in-from-right duration-200"
    >
      {/* Header */}
      <header className="p-4 border-b border-slate-800/80 flex items-center justify-between shrink-0 bg-[#07090E]/80">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Trees className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <span>{isUz ? 'Botanika & Fizika Ekotizimi' : 'Botanical & Physics Ecosystem'}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">
                {isUz ? '80 Tur' : '80 Spp'}
              </span>
            </h2>
            <p className="text-[11px] text-slate-400">
              {isUz
                ? '13×8.8 km watershed · Havo bosimi, iqlim zonalari va barg fizikasi'
                : '13×8.8 km watershed · Barometric pressure, climate zones & leaf optics'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isUz ? 'Yopish' : 'Close'}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Tabs */}
      <div className="flex border-b border-slate-800 text-xs shrink-0 bg-[#07090E]">
        <button
          type="button"
          onClick={() => setActiveTab('catalog')}
          className={`flex-1 py-2.5 text-center font-medium transition-colors border-b-2 ${
            activeTab === 'catalog'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-950/20'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {isUz ? '80 Botanik Turlar' : '80 Species'} ({filteredSpecies.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tech_stack')}
          className={`flex-1 py-2.5 text-center font-medium transition-colors border-b-2 ${
            activeTab === 'tech_stack'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-950/20'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {isUz ? 'GitHub Repolar (8+)' : 'GitHub Stack (8+)'}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('physics')}
          className={`flex-1 py-2.5 text-center font-medium transition-colors border-b-2 ${
            activeTab === 'physics'
              ? 'border-emerald-400 text-emerald-300 bg-emerald-950/20'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {isUz ? 'Fizik Aloqa & Nur' : 'Physics & Optics'}
        </button>
      </div>

      {/* Tab 1: 80 Botanical Species Catalog */}
      {activeTab === 'catalog' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Search & Zone Filter */}
          <div className="p-3 border-b border-slate-800/80 space-y-2 bg-[#07090E]/60 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={
                  isUz
                    ? 'Daraxt nomi yoki lotincha nomini qidiring (masalan, Quercus, Bamboo)...'
                    : 'Search species or Latin name (e.g. Quercus, Bamboo)...'
                }
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-900/90 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 text-[11px]">
              {ZONE_FILTERS.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setSelectedZone(z.id)}
                  className={`px-2 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    selectedZone === z.id
                      ? 'bg-emerald-500 text-slate-950 font-medium'
                      : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {z.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live 3D Ecosystem Telemetry Banner */}
          {vegSummary && (
            <div className="px-3 pt-2.5 pb-1 shrink-0">
              <div className="p-2.5 rounded-lg bg-emerald-950/25 border border-emerald-500/30 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between font-medium text-emerald-200">
                  <span>{isUz ? '3D Simulyatsiyada Faol Turlar:' : 'Active Species in 3D Scene:'}</span>
                  <span className="font-mono text-emerald-300 font-semibold">
                    {vegSummary.distinctSpeciesCount} / {BOTANICAL_SPECIES_CATALOG.length}{' '}
                    {isUz ? 'tur' : 'spp'} ·{' '}
                    {(vegSummary.treesAndShrubsTotal + vegSummary.groundFloraTotal).toLocaleString()}{' '}
                    {isUz ? 'dona' : 'total'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono text-slate-300">
                  <div className="px-1.5 py-1 rounded bg-slate-900/70 border border-slate-800">
                    {isUz ? 'Tropik' : 'Tropical'}: <strong className="text-amber-300">{(vegSummary.climateBreakdown.tropical + vegSummary.climateBreakdown.subtropical + vegSummary.climateBreakdown.coastal).toLocaleString()}</strong>
                  </div>
                  <div className="px-1.5 py-1 rounded bg-slate-900/70 border border-slate-800">
                    {isUz ? "Mo'tadil" : 'Temp'}: <strong className="text-emerald-300">{(vegSummary.climateBreakdown.temperate + vegSummary.climateBreakdown.riparian).toLocaleString()}</strong>
                  </div>
                  <div className="px-1.5 py-1 rounded bg-slate-900/70 border border-slate-800">
                    {isUz ? 'Sovuq' : 'Boreal'}: <strong className="text-cyan-300">{(vegSummary.climateBreakdown.boreal + vegSummary.climateBreakdown.subalpine).toLocaleString()}</strong>
                  </div>
                  <div className="px-1.5 py-1 rounded bg-slate-900/70 border border-slate-800">
                    {isUz ? 'Alp' : 'Alpine'}: <strong className="text-sky-200">{vegSummary.climateBreakdown.alpine.toLocaleString()}</strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Species List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
            {filteredSpecies.map((s) => {
              // Barometric formula: P = P0 * exp(-M*g*h / (R*T0))
              const avgElevation = (s.minElevationM + s.maxElevationM) * 0.5;
              const pressureHpa = Math.round(1013.25 * Math.exp(-avgElevation / 8400));
              const tempC = (22 - (avgElevation / 1000) * 6.5).toFixed(1);
              const liveCount = vegSummary ? vegSummary.countsBySpeciesId[s.id] ?? 0 : 0;

              return (
                <div
                  key={s.id}
                  className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80 hover:border-emerald-500/40 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-mono bg-emerald-950 text-emerald-400 border border-emerald-500/30">
                        {s.id + 1}
                      </span>
                      <div>
                        <div className="font-medium text-slate-200">{s.name}</div>
                        <div className="text-[11px] text-slate-400 italic">
                          {s.scientificName}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {liveCount > 0 && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          {liveCount.toLocaleString()} ta
                        </span>
                      )}
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {s.climateZone}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800/60 text-[11px]">
                    <div>
                      <span className="text-slate-500">{isUz ? 'Balandlik:' : 'Elev:'}</span>{' '}
                      <span className="text-slate-200 font-mono">
                        {s.minElevationM}-{s.maxElevationM}m
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isUz ? 'Bosim:' : 'Press:'}</span>{' '}
                      <span className="text-cyan-300 font-mono">{pressureHpa} hPa</span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isUz ? 'Harorat:' : 'Temp:'}</span>{' '}
                      <span className="text-amber-300 font-mono">~{tempC}°C</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>
                      {isUz ? 'Toj Uslubi:' : 'Canopy:'}{' '}
                      <strong className="text-slate-300 font-normal">
                        {s.canopyStyle.replace('_', ' ')}
                      </strong>
                    </span>
                    <span>
                      {isUz ? 'Maksimal Nishablik:' : 'Max Slope:'}{' '}
                      <strong className="text-slate-300 font-mono">
                        {Math.round(s.maxSlope * 100)}%
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: GitHub Tech Stack Integration */}
      {activeTab === 'tech_stack' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-emerald-200 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>
                {isUz
                  ? 'Barcha GitHub Repolari 100% Integratsiyalashgan'
                  : 'All Integrated Open-Source Geometry & Physics Modules'}
              </span>
            </div>
            <p className="text-[11px] text-emerald-300/80">
              {isUz
                ? 'Ushbu simulyatsiya foydalanuvchi taqdim etgan barcha ochiq manbali algoritmlar va fizik qonuniyatlar asosida ishlaydi.'
                : 'Built using procedural branching, subsurface scattering foliage, Nanites LOD instancing, and 6-DOF hydrodynamic forces.'}
            </p>
          </div>

          <div className="space-y-2.5">
            {GITHUB_TECH_REPOS.map((repo) => (
              <div
                key={repo.name}
                className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-slate-700 transition-colors space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <span>{repo.role}</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono">
                    {repo.tag}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">{repo.desc}</div>
                <div className="pt-1 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                  <span className="truncate">{repo.name}</span>
                  <a
                    href={repo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                  >
                    <span>Repo</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Physics & Environmental Cause-and-Effect Matrix */}
      {activeTab === 'physics' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Sunlight & LUMEN-PS */}
          <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-amber-300 font-semibold">
              <Sun className="w-4 h-4 text-amber-400" />
              <span>Samukashvili/LUMEN-PS: Quyosh Nuri & Barg Fizikasi</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Daraxt barglari va o&apos;tlar orqali quyosh nuri o&apos;tganda xlorofill qatlami
              nur to&apos;lqin uzunligini yutib, oldinga yoyilish (forward scattering) hosil qiladi.
              Kamera quyosh tomon qaraganda barglar tabiiy oltin-yashil shaffoflik bilan porlaydi.
            </p>
            <div className="p-2 rounded bg-black/40 text-[11px] font-mono text-emerald-300 border border-slate-800/80">
              diffuseColor.rgb += diffuseColor.rgb * sssGlow * pow(backLight, 2.7);
            </div>
          </div>

          {/* Wind & Fluid-Structure Interaction */}
          <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-cyan-300 font-semibold">
              <Wind className="w-4 h-4 text-cyan-400" />
              <span>Shamol & Daraxt Tebranishi ({windSpeedMps.toFixed(1)} m/s)</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Shamol kuchiga qarab asosiy tana sekin elastik garmonik tebranadi, nozik novdalar va
              barglar esa yuqori chastotali mikro-flutter tebranish hosil qiladi.
            </p>
          </div>

          {/* Soil Stratification */}
          <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-amber-400 font-semibold">
              <Layers className="w-4 h-4 text-amber-500" />
              <span>Poly Haven: Tuproq Qatlamlari Stratigrafiyasi</span>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#2E2419] shrink-0 border border-amber-900" />
                <span>
                  <strong>O-Gorizont (Gumus):</strong> Organik chirindi, 0-15 sm boy qora tuproq
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#57452E] shrink-0 border border-amber-900" />
                <span>
                  <strong>A-Gorizont (Mineral Loam):</strong> Qumloq va loy aralash unumdor qatlam
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#7A5B37] shrink-0 border border-amber-900" />
                <span>
                  <strong>B-Gorizont (Gilli shag&apos;al):</strong> Temir oksidlari va qattiq shag&apos;al
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-[#66635E] shrink-0 border border-slate-700" />
                <span>
                  <strong>C-Gorizont (Tog&apos; jinsi):</strong> Qadimgi granit va qattiq tog&apos; negizi
                </span>
              </div>
            </div>
          </div>

          {/* Jolt Hydrodynamics */}
          <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-blue-300 font-semibold">
              <Waves className="w-4 h-4 text-blue-400" />
              <span>JoltPhysics Gidrodinamika & USV Suzuvchanligi</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              USV qutqaruvchi kemasi va suvda oqayotgan yog&apos;ochlar to&apos;liq 6-DOF
              Arximed kuchi, oqim sudrash kuchi (drag) va gidrodinamik ko&apos;tarish momenti bilan
              to&apos;lqin ustida muvozanat saqlaydi.
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
