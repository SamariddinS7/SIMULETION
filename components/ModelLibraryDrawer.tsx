'use client';

import React, { useState } from 'react';
import {
  X,
  FolderOpen,
  Upload,
  Plus,
  Trash2,
  Edit3,
  Check,
  MapPin,
  Eye,
  MessageSquare,
  Box,
  Compass,
  Scissors,
  ArrowLeftRight,
  Navigation,
  Loader2,
} from 'lucide-react';
import { validateGltfBinary } from '@/lib/models/gltfValidation';
import { getLibraryModelBinary } from '@/lib/models/libraryStorage';
import {
  LibraryModelMeta,
  PlacedModelInstance,
  WORLD_LOCATION_PRESETS,
  WorldLocationId,
} from '@/lib/models/placement';
import {
  SplitAxisMode,
  SplitModelResult,
  splitGltfModelIntoTwoParts,
} from '@/lib/three/modelSplitter';
import type { UiLanguage } from '@/lib/sim/types';

export interface SplitSavePayload {
  sourceModelId: string;
  parts: [
    {
      name: string;
      fileName: string;
      buffer: ArrayBuffer;
      role: 'drone' | 'tower';
    },
    {
      name: string;
      fileName: string;
      buffer: ArrayBuffer;
      role: 'drone' | 'tower';
    },
  ];
}

interface ModelLibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  models: LibraryModelMeta[];
  placedModels: PlacedModelInstance[];
  onUploadModel: (file: File, customName: string) => Promise<void>;
  onSaveSplitModels: (payload: SplitSavePayload) => Promise<void>;
  onRenameModel: (id: string, newName: string) => Promise<void>;
  onDeleteModel: (id: string) => Promise<void>;
  onPlaceModel: (
    model: LibraryModelMeta,
    locationId: Exclude<WorldLocationId, 'custom'>,
    scaleMultiplier: number,
    rotationDeg?: number
  ) => void;
  onRemovePlacedModel: (instanceId: string) => void;
  onFocusPlacedModel: (item: PlacedModelInstance) => void;
  onOpenAiChat: () => void;
  uiLang?: UiLanguage;
}

interface ActiveSplitState {
  model: LibraryModelMeta;
  axisMode: SplitAxisMode;
  splitRatio: number | null;
  analyzing: boolean;
  saving: boolean;
  error: string;
  result: SplitModelResult | null;
  swapped: boolean;
  droneName: string;
  towerName: string;
}

export default function ModelLibraryDrawer({
  open,
  onClose,
  models,
  placedModels,
  onUploadModel,
  onSaveSplitModels,
  onRenameModel,
  onDeleteModel,
  onPlaceModel,
  onRemovePlacedModel,
  onFocusPlacedModel,
  onOpenAiChat,
  uiLang = 'uz',
}: ModelLibraryDrawerProps) {
  const isUz = uiLang === 'uz';
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customName, setCustomName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [splitSuccessBanner, setSplitSuccessBanner] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const [placeLocationById, setPlaceLocationById] = useState<
    Record<string, Exclude<WorldLocationId, 'custom'>>
  >({});
  const [placeScaleById, setPlaceScaleById] = useState<Record<string, number>>({});
  const [placeRotationById, setPlaceRotationById] = useState<Record<string, number>>({});

  const [splitState, setSplitState] = useState<ActiveSplitState | null>(null);

  if (!open) return null;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const check = validateGltfBinary(buf, file.name);
      if (!check.valid) {
        setSelectedFile(null);
        setUploadError(check.reason);
        e.target.value = '';
        return;
      }
      setSelectedFile(file);
      setUploadError('');
      if (!customName.trim()) {
        setCustomName(file.name.replace(/\.(glb|gltf)$/i, ''));
      }
    } catch {
      setSelectedFile(null);
      setUploadError("Faylni o'qishda xatolik yuz berdi.");
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Avval .glb yoki .gltf fayl tanlang.');
      return;
    }
    const finalName =
      customName.trim() || selectedFile.name.replace(/\.(glb|gltf)$/i, '');
    setUploading(true);
    setUploadError('');
    try {
      await onUploadModel(selectedFile, finalName);
      setSelectedFile(null);
      setCustomName('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
    }
  };

  const handleSaveRename = async (id: string) => {
    if (!editingName.trim()) return;
    await onRenameModel(id, editingName.trim());
    setEditingId(null);
    setEditingName('');
  };

  const runModelSplitPreview = async (
    model: LibraryModelMeta,
    axisMode: SplitAxisMode,
    splitRatio: number | null
  ) => {
    const baseClean = model.name.trim() || 'hitem3d_new';
    setSplitSuccessBanner('');
    setSplitState((prev) => ({
      model,
      axisMode,
      splitRatio,
      analyzing: true,
      saving: false,
      error: '',
      result: prev?.model.id === model.id ? prev.result : null,
      swapped: prev?.model.id === model.id ? prev.swapped : false,
      droneName:
        prev?.model.id === model.id && prev.droneName
          ? prev.droneName
          : `${baseClean} — Dron`,
      towerName:
        prev?.model.id === model.id && prev.towerName
          ? prev.towerName
          : `${baseClean} — Aloqa minorasi`,
    }));

    try {
      const buffer = await getLibraryModelBinary(model.id);
      if (!buffer) {
        throw new Error('Model fayli IndexedDB xotirasida topilmadi.');
      }
      const result = await splitGltfModelIntoTwoParts(buffer, {
        axisMode,
        splitRatio,
        baseName: baseClean,
      });
      setSplitState((prev) =>
        prev && prev.model.id === model.id
          ? { ...prev, analyzing: false, result, error: '' }
          : prev
      );
    } catch (err) {
      setSplitState((prev) =>
        prev && prev.model.id === model.id
          ? {
              ...prev,
              analyzing: false,
              error: err instanceof Error ? err.message : String(err),
            }
          : prev
      );
    }
  };

  const handleConfirmSaveSplit = async () => {
    if (!splitState || !splitState.result) return;
    const { model, result, swapped, droneName, towerName } = splitState;
    const rawPartDrone = swapped ? result.parts[1] : result.parts[0];
    const rawPartTower = swapped ? result.parts[0] : result.parts[1];

    const finalDroneName = droneName.trim() || `${model.name} — Dron`;
    const finalTowerName = towerName.trim() || `${model.name} — Aloqa minorasi`;
    const slugBase = model.fileName.replace(/\.(glb|gltf)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_');

    setSplitState((prev) => (prev ? { ...prev, saving: true, error: '' } : prev));
    try {
      await onSaveSplitModels({
        sourceModelId: model.id,
        parts: [
          {
            name: finalDroneName,
            fileName: `${slugBase || 'model'}_dron.glb`,
            buffer: rawPartDrone.glbBuffer,
            role: 'drone',
          },
          {
            name: finalTowerName,
            fileName: `${slugBase || 'model'}_aloqa_minorasi.glb`,
            buffer: rawPartTower.glbBuffer,
            role: 'tower',
          },
        ],
      });
      setSplitState(null);
      setSplitSuccessBanner(
        `Ajratildi va saqlandi: "${finalDroneName}" va "${finalTowerName}". Endi ularni alohida o'rnatishingiz mumkin.`
      );
    } catch (err) {
      setSplitState((prev) =>
        prev
          ? {
              ...prev,
              saving: false,
              error: err instanceof Error ? err.message : String(err),
            }
          : prev
      );
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <aside
      aria-label={isUz ? '3D Modellar Kutubxonasi' : '3D Model Library'}
      className="fixed top-14 right-0 bottom-0 z-30 w-full max-w-[480px] bg-[#0B0E17] border-l border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#07090E] shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
            <FolderOpen className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              {isUz ? '3D Modellar Kutubxonasi' : '3D Model Library'}
            </h2>
            <p className="text-[11px] text-slate-400">
              {isUz
                ? '.GLB / .GLTF yuklang, 2 qismga ajrating va sahnaga joylashtiring'
                : 'Upload .GLB / .GLTF, split into 2 parts, and place in the scene'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isUz ? 'Kutubxonani yopish' : 'Close library'}
          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs text-slate-200">
        <form
          onSubmit={handleUploadSubmit}
          className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              {isUz ? 'Yangi 3D Model Yuklash' : 'Upload New 3D Model'}
            </span>
            <span className="text-[10px] font-mono text-slate-400">.GLB / .GLTF</span>
          </div>

          <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-700 bg-[#07090E] hover:border-cyan-500 cursor-pointer transition-colors">
            <span className="truncate text-slate-300">
              {selectedFile
                ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                : isUz
                  ? 'Kompyuterdan .glb yoki .gltf fayl tanlang'
                  : 'Select a .glb or .gltf file from your device'}
            </span>
            <span className="px-2 py-1 rounded bg-slate-800 text-cyan-300 text-[11px] font-medium shrink-0">
              {isUz ? 'Tanlash' : 'Browse'}
            </span>
            <input
              data-testid="library-file-input"
              type="file"
              accept=".glb,.gltf"
              onChange={handleFilePick}
              className="sr-only"
            />
          </label>

          <div className="space-y-1">
            <label
              htmlFor="library-model-name"
              className="block text-[11px] font-medium text-slate-300"
            >
              {isUz
                ? 'Model nomi (AI chatga shu nom bilan buyruq berasiz)'
                : 'Model name (used for AI chat placement commands)'}
            </label>
            <input
              id="library-model-name"
              data-testid="library-model-name-input"
              type="text"
              placeholder={
                isUz
                  ? "Masalan: hitem3d_new, Yangi To'g'on, Qutqaruv Minora"
                  : 'e.g. hitem3d_new, New Dam, Rescue Tower'
              }
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-[#07090E] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {uploadError && (
            <div className="p-2 rounded-lg border border-rose-500/40 bg-rose-950/30 text-[11px] text-rose-200">
              {uploadError}
            </div>
          )}

          <button
            type="submit"
            data-testid="library-save-btn"
            disabled={uploading || !selectedFile}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {uploading
                ? isUz
                  ? 'Saqlanmoqda...'
                  : 'Saving...'
                : isUz
                  ? 'Kutubxonaga Saqlash'
                  : 'Save to Library'}
            </span>
          </button>
        </form>

        {splitSuccessBanner && (
          <div
            data-testid="split-success-banner"
            className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 text-[11px] text-emerald-200 flex items-start justify-between gap-2"
          >
            <span>{splitSuccessBanner}</span>
            <button
              type="button"
              onClick={() => setSplitSuccessBanner('')}
              aria-label="Xabarni yopish"
              className="text-emerald-300 hover:text-emerald-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenAiChat}
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-cyan-950/35 border border-cyan-500/40 hover:border-cyan-400 text-left transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-4 h-4 text-cyan-400 shrink-0" />
            <div>
              <div className="font-semibold text-cyan-200">
                {isUz ? 'AI Chat orqali joylashtirish' : 'Place via AI Chat'}
              </div>
              <div className="text-[11px] text-slate-400">
                {isUz
                  ? 'Masalan: "Yangi To\'g\'on ni to\'g\'on o\'rniga o\'rnat"'
                  : 'e.g. "Replace the dam with New Dam"'}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-medium text-cyan-300 shrink-0">
            {isUz ? 'Ochish →' : 'Open →'}
          </span>
        </button>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              {isUz ? 'Saqlangan Modellar' : 'Saved Models'} ({models.length})
            </h3>
            <span className="text-[10px] font-mono text-slate-500">
              {isUz ? 'Brauzerda doimiy saqlanadi' : 'Persisted in browser'}
            </span>
          </div>

          {models.length === 0 ? (
            <div className="p-4 rounded-xl border border-slate-800 bg-[#07090E] text-center text-slate-400 space-y-1">
              <Box className="w-6 h-6 text-slate-600 mx-auto" />
              <div className="font-medium text-slate-300">
                {isUz ? "Kutubxona hozircha bo'sh" : 'Library is empty'}
              </div>
              <div className="text-[11px]">
                {isUz
                  ? 'Yuqoridan .glb yoki .gltf model yuklab, unga nom bering.'
                  : 'Upload a .glb or .gltf model above and give it a name.'}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="library-models-list">
              {models.map((m) => {
                const defaultLoc: Exclude<WorldLocationId, 'custom'> = /aloqa|minora|tower|mast/i.test(
                  m.name
                )
                  ? 'comm_tower'
                  : /dron|uav/i.test(m.name)
                    ? 'drone'
                    : 'rescue_station';
                const selectedLoc = placeLocationById[m.id] ?? defaultLoc;
                const selectedScale = placeScaleById[m.id] ?? 1;
                const selectedRot = placeRotationById[m.id] ?? 0;
                const isActiveAsUsv = placedModels.some(
                  (p) => p.replaceUsv && p.modelId === m.id
                );
                const isActiveAsDrone = placedModels.some(
                  (p) => p.replaceDrone && p.modelId === m.id
                );
                const isEditing = editingId === m.id;
                const isSplittingThis = splitState?.model.id === m.id;

                return (
                  <div
                    key={m.id}
                    data-testid={`library-model-card-${m.id}`}
                    className="p-3 rounded-xl border border-slate-800 bg-[#07090E] space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="flex-1 px-2 py-1 text-xs rounded bg-slate-900 border border-cyan-500 text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveRename(m.id)}
                            aria-label="Nomni saqlash"
                            className="p-1.5 rounded bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">
                            {m.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {m.fileName} · {formatBytes(m.sizeBytes)}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`split-model-btn-${m.id}`}
                          onClick={() => {
                            if (isSplittingThis) {
                              setSplitState(null);
                            } else {
                              runModelSplitPreview(m, 'auto', null);
                            }
                          }}
                          title="Modelni 2 ta alohida 3D obyektga ajratish (Dron va Aloqa minorasi)"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium border transition-colors ${
                            isSplittingThis
                              ? 'border-cyan-400 bg-cyan-950/50 text-cyan-200'
                              : 'border-slate-700 bg-slate-900 text-cyan-300 hover:border-cyan-500 hover:bg-slate-800'
                          }`}
                        >
                          <Scissors className="w-3 h-3" />
                          <span>{isUz ? '2 qismga ajratish' : 'Split 2 Parts'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(m.id);
                            setEditingName(m.name);
                          }}
                          aria-label={`${m.name} nomini o'zgartirish`}
                          className="p-1.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteModel(m.id)}
                          aria-label={`${m.name} ni o'chirish`}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isSplittingThis && splitState && (
                      <div
                        data-testid={`split-panel-${m.id}`}
                        className="p-3 rounded-lg border border-cyan-500/40 bg-slate-900/90 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-cyan-200 flex items-center gap-1.5 text-[11px]">
                            <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                            Modelni 2 qismga ajratish (Dron &amp; Aloqa minorasi)
                          </span>
                          <button
                            type="button"
                            onClick={() => setSplitState(null)}
                            aria-label="Ajratish oynasini yopish"
                            className="p-0.5 text-slate-400 hover:text-slate-100"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          <span className="text-slate-400">Ajratish usuli:</span>
                          {(
                            [
                              ['auto', 'Avto'],
                              ['x', "X o'qi"],
                              ['y', "Y o'qi"],
                              ['z', "Z o'qi"],
                            ] as const
                          ).map(([modeId, label]) => (
                            <button
                              key={modeId}
                              type="button"
                              disabled={splitState.analyzing || splitState.saving}
                              onClick={() =>
                                runModelSplitPreview(
                                  m,
                                  modeId,
                                  modeId === 'auto' ? null : (splitState.splitRatio ?? 0.5)
                                )
                              }
                              className={`px-2 py-0.5 rounded border transition-colors ${
                                splitState.axisMode === modeId
                                  ? 'border-cyan-400 bg-cyan-950/60 text-cyan-200'
                                  : 'border-slate-700 bg-[#07090E] text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        {splitState.axisMode !== 'auto' && (
                          <div className="flex items-center gap-2 text-[10px] font-mono text-slate-300">
                            <span>Kesim chizig&apos;i:</span>
                            <input
                              type="range"
                              min="0.2"
                              max="0.8"
                              step="0.05"
                              value={splitState.splitRatio ?? 0.5}
                              onChange={(e) =>
                                runModelSplitPreview(
                                  m,
                                  splitState.axisMode,
                                  parseFloat(e.target.value)
                                )
                              }
                              className="flex-1 accent-cyan-400 h-1 bg-slate-800 rounded cursor-pointer"
                            />
                            <span className="text-cyan-300 w-9 text-right">
                              {Math.round((splitState.splitRatio ?? 0.5) * 100)}%
                            </span>
                          </div>
                        )}

                        {splitState.analyzing && (
                          <div className="flex items-center gap-2 py-2 text-[11px] text-cyan-300">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>3D geometriya tahlil qilinmoqda va ajratilmoqda...</span>
                          </div>
                        )}

                        {splitState.error && (
                          <div className="p-2 rounded border border-rose-500/40 bg-rose-950/40 text-[11px] text-rose-200">
                            {splitState.error}
                          </div>
                        )}

                        {splitState.result && !splitState.analyzing && (() => {
                          const partDrone = splitState.swapped
                            ? splitState.result.parts[1]
                            : splitState.result.parts[0];
                          const partTower = splitState.swapped
                            ? splitState.result.parts[0]
                            : splitState.result.parts[1];

                          return (
                            <div className="space-y-2.5">
                              <div className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
                                <span>
                                  {splitState.result.strategyUsed === 'connected_components'
                                    ? `Komponentlar: ${splitState.result.componentCount} ta`
                                    : `Fazoviy bo'shliq (${splitState.result.axisUsed.toUpperCase()} o'qi)`}
                                </span>
                                <span>Jami: {splitState.result.totalTriangles.toLocaleString()} tri</span>
                              </div>

                              <div className="grid grid-cols-1 gap-2">
                                <div className="p-2 rounded bg-[#07090E] border border-cyan-500/30 space-y-1">
                                  <div className="flex items-center justify-between text-[10px] font-mono">
                                    <span className="text-cyan-300 font-semibold">
                                      1-qism: Dron
                                    </span>
                                    <span className="text-slate-400">
                                      {partDrone.summary.triangleCount.toLocaleString()} tri ·{' '}
                                      {formatBytes(partDrone.glbBuffer.byteLength)}
                                    </span>
                                  </div>
                                  <input
                                    type="text"
                                    aria-label="1-qism Dron nomi"
                                    value={splitState.droneName}
                                    onChange={(e) =>
                                      setSplitState((prev) =>
                                        prev ? { ...prev, droneName: e.target.value } : prev
                                      )
                                    }
                                    className="w-full px-2 py-1 text-xs rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-500"
                                  />
                                </div>

                                <div className="p-2 rounded bg-[#07090E] border border-amber-500/30 space-y-1">
                                  <div className="flex items-center justify-between text-[10px] font-mono">
                                    <span className="text-amber-300 font-semibold">
                                      2-qism: Aloqa minorasi
                                    </span>
                                    <span className="text-slate-400">
                                      {partTower.summary.triangleCount.toLocaleString()} tri ·{' '}
                                      {formatBytes(partTower.glbBuffer.byteLength)}
                                    </span>
                                  </div>
                                  <input
                                    type="text"
                                    aria-label="2-qism Aloqa minorasi nomi"
                                    value={splitState.towerName}
                                    onChange={(e) =>
                                      setSplitState((prev) =>
                                        prev ? { ...prev, towerName: e.target.value } : prev
                                      )
                                    }
                                    className="w-full px-2 py-1 text-xs rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none focus:border-amber-500"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={splitState.saving}
                                  onClick={() =>
                                    setSplitState((prev) =>
                                      prev ? { ...prev, swapped: !prev.swapped } : prev
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100 hover:border-slate-500 text-[11px] font-medium transition-colors"
                                >
                                  <ArrowLeftRight className="w-3 h-3" />
                                  <span>Almashtirish</span>
                                </button>
                                <button
                                  type="button"
                                  data-testid={`confirm-split-save-btn-${m.id}`}
                                  disabled={splitState.saving}
                                  onClick={handleConfirmSaveSplit}
                                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[11px] disabled:opacity-50 transition-colors"
                                >
                                  {splitState.saving ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {splitState.saving
                                      ? 'Saqlanmoqda...'
                                      : '2 ta modelni kutubxonaga saqlash'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2 pt-2 border-t border-slate-800/80">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`${m.name} joylashuvi`}
                          value={selectedLoc}
                          onChange={(e) =>
                            setPlaceLocationById((prev) => ({
                              ...prev,
                              [m.id]: e.target.value as Exclude<WorldLocationId, 'custom'>,
                            }))
                          }
                          className="flex-1 px-2.5 py-1.5 text-[11px] rounded-lg bg-slate-900 border border-slate-700 text-slate-200 focus:outline-none focus:border-cyan-500"
                        >
                          {WORLD_LOCATION_PRESETS.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.labelUz}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          data-testid={`place-model-btn-${m.id}`}
                          onClick={() =>
                            onPlaceModel(m, selectedLoc, selectedScale, selectedRot)
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-slate-700 font-medium text-[11px] transition-colors shrink-0"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>{isUz ? "O'rnatish" : 'Place'}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                        <span>{isUz ? 'Masshtab:' : 'Scale:'}</span>
                        <input
                          type="range"
                          min="0.3"
                          max="3.0"
                          step="0.1"
                          value={selectedScale}
                          onChange={(e) =>
                            setPlaceScaleById((prev) => ({
                              ...prev,
                              [m.id]: parseFloat(e.target.value),
                            }))
                          }
                          className="flex-1 accent-cyan-400 h-1 bg-slate-800 rounded cursor-pointer"
                        />
                        <span className="text-cyan-300 w-8 text-right">
                          {selectedScale.toFixed(1)}x
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                          <span>{isUz ? 'Burilish:' : 'Rotate:'}</span>
                          {[0, 90, 180, 270].map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              onClick={() =>
                                setPlaceRotationById((prev) => ({ ...prev, [m.id]: deg }))
                              }
                              className={`px-1.5 py-0.5 rounded border transition-colors ${
                                selectedRot === deg
                                  ? 'border-cyan-500 bg-cyan-950/50 text-cyan-200'
                                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid={`use-as-drone-btn-${m.id}`}
                            onClick={() =>
                              onPlaceModel(m, 'drone', selectedScale, selectedRot)
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors shrink-0 ${
                              isActiveAsDrone
                                ? 'border-cyan-400 bg-cyan-950/50 text-cyan-200'
                                : 'border-cyan-500/40 bg-cyan-950/20 text-cyan-300 hover:bg-cyan-500 hover:text-slate-950'
                            }`}
                          >
                            <Navigation className="w-3 h-3" />
                            <span>
                              {isActiveAsDrone
                                ? isUz
                                  ? 'Faol Dron'
                                  : 'Active Drone'
                                : isUz
                                  ? 'Dron sifatida'
                                  : 'Use as Drone'}
                            </span>
                          </button>

                          <button
                            type="button"
                            data-testid={`use-as-usv-btn-${m.id}`}
                            onClick={() => onPlaceModel(m, 'usv', selectedScale, selectedRot)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors shrink-0 ${
                              isActiveAsUsv
                                ? 'border-orange-400 bg-orange-950/50 text-orange-200'
                                : 'border-orange-500/40 bg-orange-950/20 text-orange-300 hover:bg-orange-500 hover:text-slate-950'
                            }`}
                          >
                            <Compass className="w-3 h-3" />
                            <span>
                              {isActiveAsUsv
                                ? isUz
                                  ? 'Faol USV'
                                  : 'Active USV'
                                : isUz
                                  ? 'USV sifatida'
                                  : 'Use as USV'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {placedModels.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <h3 className="text-xs font-semibold text-slate-200">
              {isUz ? "Sahnaga O'rnatilgan Modellar" : 'Placed Scene Models'} ({placedModels.length})
            </h3>
            <div className="space-y-2" data-testid="placed-models-list">
              {placedModels.map((item) => (
                <div
                  key={item.instanceId}
                  className="p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-950/15 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-cyan-200 truncate">
                      {item.modelName}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      {item.locationLabel}
                      {!item.replaceUsv && !item.replaceDrone
                        ? ` · (${Math.round(item.x)}m, ${Math.round(item.z)}m)`
                        : ''}
                      {item.replaceDam
                        ? isUz
                          ? " · To'g'on o'rnida"
                          : ' · Replacing Dam'
                        : ''}
                      {item.replaceUsv
                        ? isUz
                          ? " · Avtonom USV o'rnida"
                          : ' · Replacing USV'
                        : ''}
                      {item.replaceDrone
                        ? isUz
                          ? " · Avtonom SAR droni o'rnida"
                          : ' · Replacing Drone'
                        : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onFocusPlacedModel(item)}
                      aria-label={`${item.modelName} ga kamerani yo'naltirish`}
                      className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemovePlacedModel(item.instanceId)}
                      aria-label={`${item.modelName} ni sahnadan olib tashlash`}
                      className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/60 text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
