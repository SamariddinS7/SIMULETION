'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  findHighestMacroPeak,
  getCoastalIslands,
  getMountainLakeInfo,
  getRiverConfluencePoint,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  sampleHydrologyWaterAt,
} from '@/lib/sim/hydrology';
import { generateWorldInfrastructure } from '@/lib/sim/worldInfrastructure';
import { InteractionToolId, ScenarioDefinition, UiLanguage, Vec2 } from '@/lib/sim/types';

export type MapScaleMode = 'macro' | 'sar';

interface BasinHeightmapMapProps {
  scenario: ScenarioDefinition;
  dronePos: { x: number; z: number };
  usvPos: { x: number; z: number };
  humanPos: { x: number; z: number; present: boolean };
  estimatedPos: Vec2 | null;
  uncertaintyRadiusM: number | null;
  usvPath: Vec2[];
  footprintCorners: Vec2[];
  compact?: boolean;
  initialMode?: MapScaleMode;
  onSelectWorldPoint?: (x: number, z: number) => void;
  interactionTool?: InteractionToolId;
  onWaterInteract?: (x: number, z: number, tool: InteractionToolId) => void;
  uiLang?: UiLanguage;
  queuedSurvivors?: Array<{ id: string; x: number; z: number; label?: string }>;
}

const RGB_ABYSS: [number, number, number] = [9, 38, 66];
const RGB_SHELF: [number, number, number] = [23, 102, 122];
const RGB_SAND: [number, number, number] = [190, 174, 132];
const RGB_MEADOW: [number, number, number] = [69, 104, 68];
const RGB_FOREST: [number, number, number] = [52, 78, 52];
const RGB_ROCK: [number, number, number] = [112, 118, 128];
const RGB_GRANITE: [number, number, number] = [148, 154, 164];
const RGB_SNOW: [number, number, number] = [242, 248, 255];

function lerpColor(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

// tangrams/heightmapper-inspired hypsometric elevation ramp + Lambertian hillshade
function hypsometricColor(y: number, shade: number, isCoast: boolean, isContour: boolean): [number, number, number] {
  let rgb: [number, number, number];
  if (y < -12) {
    rgb = lerpColor(RGB_ABYSS, RGB_SHELF, (y + 38) / 26);
  } else if (y < 0) {
    rgb = lerpColor(RGB_SHELF, [38, 134, 146], (y + 12) / 12);
  } else if (y < 4.5) {
    rgb = lerpColor(RGB_SAND, RGB_MEADOW, y / 4.5);
  } else if (y < 260) {
    rgb = lerpColor(RGB_MEADOW, RGB_FOREST, (y - 4.5) / 255.5);
  } else if (y < 1450) {
    rgb = lerpColor(RGB_FOREST, RGB_ROCK, (y - 260) / 1190);
  } else if (y < 2500) {
    rgb = lerpColor(RGB_ROCK, RGB_GRANITE, (y - 1450) / 1050);
  } else {
    rgb = lerpColor(RGB_GRANITE, RGB_SNOW, Math.min(1, (y - 2500) / 850));
  }

  // Subtle hillshade relief contrast
  const light = y < 0 ? 0.88 + shade * 0.14 : 0.62 + shade * 0.56;
  let r = rgb[0] * light;
  let g = rgb[1] * light;
  let b = rgb[2] * light;

  if (isCoast) {
    r = r * 0.45 + 140 * 0.55;
    g = g * 0.45 + 225 * 0.55;
    b = b * 0.45 + 245 * 0.55;
  } else if (isContour) {
    r *= 0.86;
    g *= 0.87;
    b *= 0.90;
  }

  return [
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b))),
  ];
}

export default function BasinHeightmapMap({
  scenario,
  dronePos,
  usvPos,
  humanPos,
  estimatedPos,
  uncertaintyRadiusM,
  usvPath,
  footprintCorners,
  compact = false,
  initialMode = 'macro',
  onSelectWorldPoint,
  interactionTool = 'view',
  onWaterInteract,
  uiLang = 'uz',
  queuedSurvivors = [],
}: BasinHeightmapMapProps) {
  const [mode, setMode] = useState<MapScaleMode>(initialMode);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isUz = uiLang === 'uz';

  const bounds = useMemo(() => {
    if (mode === 'macro') return scenario.macroBounds;
    const focusX = humanPos.present ? (usvPos.x + humanPos.x) * 0.5 : usvPos.x;
    const focusZ = humanPos.present ? (usvPos.z + humanPos.z) * 0.5 : usvPos.z;
    if (Math.abs(focusX) <= 65 && Math.abs(focusZ) <= 45) {
      return { minX: -65, maxX: 65, minZ: -45, maxZ: 45 };
    }
    const spanX = humanPos.present
      ? Math.max(140, Math.abs(humanPos.x - usvPos.x) * 1.45 + 120)
      : 220;
    const spanZ = Math.max(100, (spanX * 9) / 13);
    return {
      minX: focusX - spanX * 0.5,
      maxX: focusX + spanX * 0.5,
      minZ: focusZ - spanZ * 0.5,
      maxZ: focusZ + spanZ * 0.5,
    };
  }, [mode, scenario.macroBounds, usvPos.x, usvPos.z, humanPos.x, humanPos.z, humanPos.present]);

  const peak = useMemo(() => findHighestMacroPeak(scenario), [scenario]);
  const lakeInfo = useMemo(() => getMountainLakeInfo(scenario), [scenario]);
  const confluence = useMemo(() => getRiverConfluencePoint(scenario), [scenario]);
  const islands = useMemo(() => getCoastalIslands(scenario.id), [scenario.id]);
  const infraPlan = useMemo(() => generateWorldInfrastructure(scenario), [scenario]);

  const widthPx = compact ? 220 : 380;
  const heightPx = compact ? 132 : 228;

  // Rasterize tangrams/heightmapper shaded relief + elevation contour lines when scenario/scale changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rw = compact ? 180 : 280;
    const rh = compact ? 108 : 168;
    canvas.width = rw;
    canvas.height = rh;

    const img = ctx.createImageData(rw, rh);
    const spanX = bounds.maxX - bounds.minX;
    const spanZ = bounds.maxZ - bounds.minZ;
    const heights = new Float32Array(rw * rh);

    for (let py = 0; py < rh; py++) {
      const z = bounds.minZ + (py / (rh - 1)) * spanZ;
      for (let px = 0; px < rw; px++) {
        const x = bounds.minX + (px / (rw - 1)) * spanX;
        heights[py * rw + px] = macroTerrainHeightAt(x, z, scenario);
      }
    }

    const dxStep = spanX / rw;
    const dzStep = spanZ / rh;
    const contourInterval = mode === 'macro' ? 450 : 1.5;

    for (let py = 0; py < rh; py++) {
      for (let px = 0; px < rw; px++) {
        const idx = py * rw + px;
        const h = heights[idx];
        const hR = heights[py * rw + Math.min(rw - 1, px + 1)];
        const hL = heights[py * rw + Math.max(0, px - 1)];
        const hD = heights[Math.min(rh - 1, py + 1) * rw + px];
        const hU = heights[Math.max(0, py - 1) * rw + px];

        const gx = (hR - hL) / (2 * dxStep);
        const gz = (hD - hU) / (2 * dzStep);
        const invLen = 1 / Math.sqrt(gx * gx + gz * gz + 1);
        const nx = -gx * invLen;
        const ny = invLen;
        const nz = -gz * invLen;

        // Sun direction aligned with 3D scene (+X, +Y, -Z)
        const shade = Math.max(0, nx * 0.56 + ny * 0.65 - nz * 0.51);

        const bin = Math.floor(h / contourInterval);
        const binR = Math.floor(hR / contourInterval);
        const binD = Math.floor(hD / contourInterval);
        const isContour = bin !== binR || bin !== binD;

        const above0 = h >= 0;
        const isCoast =
          above0 !== (hR >= 0) ||
          above0 !== (hD >= 0);

        // Highlight flowing river channel, glacial lake, & snowmelt tributaries across basin
        const wx = bounds.minX + (px / (rw - 1)) * spanX;
        const wz = bounds.minZ + (py / (rh - 1)) * spanZ;
        const cz = macroRiverCenterZ(wx, scenario.id);
        const halfW = macroRiverHalfWidth(wx, scenario);
        const hydro = mode === 'macro' ? sampleHydrologyWaterAt(wx, wz, scenario) : null;
        const inSarRiver = mode === 'sar' && Math.abs(wz - cz) <= halfW && h <= 0.1;

        let rgb: [number, number, number];
        if (hydro?.kind === 'lake') {
          rgb = [30, 175, 212];
        } else if (hydro?.kind === 'tributary') {
          rgb = [65, 205, 235];
        } else if (hydro?.kind === 'river' || inSarRiver) {
          rgb = [25, 145, 190];
        } else if (hydro?.kind === 'pond') {
          rgb = [36, 182, 175];
        } else {
          rgb = hypsometricColor(h, shade, isCoast && h > -2.5, isContour && h > 10);
        }
        const [r, g, b] = rgb;

        const p = idx * 4;
        img.data[p] = r;
        img.data[p + 1] = g;
        img.data[p + 2] = b;
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [bounds, compact, mode, scenario]);

  const toSvgX = (wx: number) =>
    ((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * widthPx;
  const toSvgY = (wz: number) =>
    ((wz - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * heightPx;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const wx = bounds.minX + u * (bounds.maxX - bounds.minX);
    const wz = bounds.minZ + v * (bounds.maxZ - bounds.minZ);
    if (interactionTool !== 'view' && onWaterInteract) {
      onWaterInteract(wx, wz, interactionTool);
      return;
    }
    if (onSelectWorldPoint) {
      onSelectWorldPoint(wx, wz);
    }
  };

  const clampSvgX = (wx: number) => Math.max(4, Math.min(widthPx - 4, toSvgX(wx)));
  const clampSvgY = (wz: number) => Math.max(4, Math.min(heightPx - 4, toSvgY(wz)));

  return (
    <div className="space-y-1.5">
      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1 bg-[#07090E] p-0.5 rounded border border-slate-800">
            <button
              type="button"
              onClick={() => setMode('macro')}
              className={`px-2 py-0.5 rounded font-medium transition-colors ${
                mode === 'macro'
                  ? 'bg-slate-800 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Hudud ({((scenario.macroBounds.maxX - scenario.macroBounds.minX) / 1000).toFixed(0)}×{((scenario.macroBounds.maxZ - scenario.macroBounds.minZ) / 1000).toFixed(1)} km)
            </button>
            <button
              type="button"
              onClick={() => setMode('sar')}
              className={`px-2 py-0.5 rounded font-medium transition-colors ${
                mode === 'sar'
                  ? 'bg-slate-800 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              SAR Sektor
            </button>
          </div>
          <span className="font-mono text-slate-400 tabular-nums">
            {mode === 'macro'
              ? `Max: ${Math.round(peak.y)} m · Sea: -38 m`
              : `${Math.round(bounds.maxX - bounds.minX)} × ${Math.round(bounds.maxZ - bounds.minZ)} m Sektor`}
          </span>
        </div>
      )}

      <div className="relative rounded-lg border border-slate-800 bg-[#07090E] overflow-hidden">
        <canvas
          ref={canvasRef}
          className="w-full h-auto block"
          style={{ aspectRatio: `${widthPx} / ${heightPx}` }}
        />
        <svg
          viewBox={`0 0 ${widthPx} ${heightPx}`}
          onClick={handleSvgClick}
          className={`absolute inset-0 w-full h-full ${
            onSelectWorldPoint ? 'cursor-crosshair' : ''
          }`}
          role="img"
          aria-label="Topographic mountain-to-ocean area heightmap"
        >
          {/* Foothill Twin-Bank Town, Road Corridors & Coastal Resort Zones in macro mode */}
          {mode === 'macro' && (
            <g>
              <rect
                x={toSvgX(infraPlan.townBounds.north.minX)}
                y={toSvgY(infraPlan.townBounds.north.minZ)}
                width={Math.max(4, toSvgX(infraPlan.townBounds.north.maxX) - toSvgX(infraPlan.townBounds.north.minX))}
                height={Math.max(4, toSvgY(infraPlan.townBounds.north.maxZ) - toSvgY(infraPlan.townBounds.north.minZ))}
                fill="rgba(251,191,36,0.16)"
                stroke="#fbbf24"
                strokeWidth="0.7"
                rx="1.5"
              />
              <rect
                x={toSvgX(infraPlan.townBounds.south.minX)}
                y={toSvgY(infraPlan.townBounds.south.minZ)}
                width={Math.max(4, toSvgX(infraPlan.townBounds.south.maxX) - toSvgX(infraPlan.townBounds.south.minX))}
                height={Math.max(4, toSvgY(infraPlan.townBounds.south.maxZ) - toSvgY(infraPlan.townBounds.south.minZ))}
                fill="rgba(251,191,36,0.16)"
                stroke="#fbbf24"
                strokeWidth="0.7"
                rx="1.5"
              />
              {infraPlan.roads.map((road) => (
                <polyline
                  key={road.id}
                  points={road.points
                    .filter((_, idx) => idx % 2 === 0 || idx === road.points.length - 1)
                    .map((p) => `${toSvgX(p.x).toFixed(1)},${toSvgY(p.z).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke={road.isBridge ? '#f59e0b' : 'rgba(226,232,240,0.5)'}
                  strokeWidth={road.isBridge ? 1.4 : 0.7}
                />
              ))}
              {!compact &&
                infraPlan.intersections
                  .filter((inter) => inter.hasTrafficSignal)
                  .map((inter) => (
                    <circle
                      key={inter.id}
                      cx={toSvgX(inter.x)}
                      cy={toSvgY(inter.z)}
                      r={1.1}
                      fill="#fbbf24"
                      fillOpacity={0.75}
                    />
                  ))}
              {infraPlan.evacuationShelters.map((sh) => (
                <g key={sh.id}>
                  <circle
                    cx={toSvgX(sh.x)}
                    cy={toSvgY(sh.z)}
                    r={compact ? 2.1 : 3.2}
                    fill="rgba(16,185,129,0.28)"
                    stroke="#10b981"
                    strokeWidth={0.9}
                  />
                  {!compact && (
                    <circle
                      cx={toSvgX(sh.x)}
                      cy={toSvgY(sh.z)}
                      r={1.1}
                      fill="#34d399"
                    />
                  )}
                </g>
              ))}
              {!compact && (
                <>
                  <text
                    x={toSvgX(infraPlan.coastAnchors.foothillNorthCenter.x)}
                    y={toSvgY(infraPlan.coastAnchors.foothillNorthCenter.z) - 6}
                    textAnchor="middle"
                    fill="#fde68a"
                    stroke="#020617"
                    strokeWidth="1.9"
                    paintOrder="stroke"
                    fontSize="7.5"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    Shahar
                  </text>
                  <text
                    x={toSvgX(infraPlan.coastAnchors.northBeach.x) - 4}
                    y={toSvgY(infraPlan.coastAnchors.northBeach.z)}
                    textAnchor="end"
                    fill="#fdba74"
                    stroke="#020617"
                    strokeWidth="1.9"
                    paintOrder="stroke"
                    fontSize="7.5"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    Kurort
                  </text>
                  <text
                    x={toSvgX(infraPlan.coastAnchors.southBeach.x) - 4}
                    y={toSvgY(infraPlan.coastAnchors.southBeach.z)}
                    textAnchor="end"
                    fill="#fdba74"
                    stroke="#020617"
                    strokeWidth="1.9"
                    paintOrder="stroke"
                    fontSize="7.5"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    Kurort
                  </text>
                </>
              )}
              <rect
                x={toSvgX(-60)}
                y={toSvgY(-48)}
                width={Math.max(4, toSvgX(60) - toSvgX(-60))}
                height={Math.max(4, toSvgY(48) - toSvgY(-48))}
                fill="rgba(34,211,238,0.12)"
                stroke="#22d3ee"
                strokeWidth={compact ? 1 : 1.2}
              />
            </g>
          )}

          {/* Highest >=4000m alpine summit marker in macro mode */}
          {mode === 'macro' && (
            <g>
              <polygon
                points={`${toSvgX(peak.x)},${toSvgY(peak.z) - 5} ${toSvgX(peak.x) - 4},${toSvgY(peak.z) + 3} ${toSvgX(peak.x) + 4},${toSvgY(peak.z) + 3}`}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth="0.9"
              />
              {!compact && (
                <text
                  x={Math.min(widthPx - 58, toSvgX(peak.x) + 8)}
                  y={Math.max(12, toSvgY(peak.z) + 3)}
                  fill="#f8fafc"
                  stroke="#020617"
                  strokeWidth="2.2"
                  paintOrder="stroke"
                  fontSize="9"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  {Math.round(peak.y)}m
                </text>
              )}
            </g>
          )}

          {/* Alpine Glacial Lake & River-Ocean Confluence markers in macro mode */}
          {mode === 'macro' && (
            <g>
              <circle
                cx={toSvgX(lakeInfo.centerX)}
                cy={toSvgY(lakeInfo.centerZ)}
                r={compact ? 3.2 : 4.5}
                fill="none"
                stroke="#67e8f9"
                strokeWidth="1"
              />
              {!compact && (
                <text
                  x={toSvgX(lakeInfo.centerX) + 7}
                  y={toSvgY(lakeInfo.centerZ) - 4}
                  fill="#a5f3fc"
                  stroke="#020617"
                  strokeWidth="2.0"
                  paintOrder="stroke"
                  fontSize="8.5"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  Ko&apos;l
                </text>
              )}

              {/* Highlighted River-Ocean Confluence Zone (Daryo-Dengiz Qo'shilishi) */}
              <circle
                cx={toSvgX(confluence.coastX)}
                cy={toSvgY(confluence.z)}
                r={compact ? 5 : 8}
                fill="rgba(56,189,248,0.18)"
                stroke="#38bdf8"
                strokeWidth={compact ? 1 : 1.4}
                strokeDasharray="2.5 2"
              />
              <circle
                cx={toSvgX(confluence.coastX)}
                cy={toSvgY(confluence.z)}
                r={compact ? 1.8 : 2.4}
                fill="#fbbf24"
              />
              {!compact && (
                <text
                  x={toSvgX(confluence.coastX) - 6}
                  y={toSvgY(confluence.z) - 11}
                  textAnchor="middle"
                  fill="#fde68a"
                  stroke="#020617"
                  strokeWidth="2.1"
                  paintOrder="stroke"
                  fontSize="8.5"
                  fontFamily="monospace"
                  fontWeight="700"
                >
                  Qo&apos;shilish
                </text>
              )}
            </g>
          )}

          {/* Offshore islands & Ocean region labels in macro mode */}
          {mode === 'macro' && !compact && (
            <>
              {islands.map((isl) => (
                <g key={isl.id}>
                  <circle
                    cx={toSvgX(isl.x)}
                    cy={toSvgY(isl.z)}
                    r="2.4"
                    fill="#86efac"
                    stroke="#020617"
                    strokeWidth="0.9"
                  />
                  <text
                    x={toSvgX(isl.x) + 5}
                    y={toSvgY(isl.z) + 3}
                    fill="#bbf7d0"
                    stroke="#020617"
                    strokeWidth="2.0"
                    paintOrder="stroke"
                    fontSize="8"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {isl.id === 'main_orol' ? 'Orol' : 'Qoya'}
                  </text>
                </g>
              ))}
              <text
                x={widthPx - 8}
                y={heightPx - 8}
                textAnchor="end"
                fill="#7dd3fc"
                stroke="#020617"
                strokeWidth="2.0"
                paintOrder="stroke"
                fontSize="9"
                fontFamily="monospace"
                fontWeight="600"
              >
                OKEAN (-38m)
              </text>
            </>
          )}

          {/* Obstacles & FOV / Path in SAR mode */}
          {mode === 'sar' && (
            <>
              {scenario.obstacles.map((obs) => (
                <circle
                  key={obs.id}
                  cx={toSvgX(obs.x)}
                  cy={toSvgY(obs.z)}
                  r={Math.max(3.5, (obs.radius / 130) * widthPx)}
                  fill="#475569"
                  stroke="#cbd5e1"
                  strokeWidth="0.9"
                />
              ))}
              {footprintCorners.length === 4 && (
                <polygon
                  points={footprintCorners
                    .map((p) => `${toSvgX(p.x).toFixed(1)},${toSvgY(p.z).toFixed(1)}`)
                    .join(' ')}
                  fill="rgba(6,182,212,0.12)"
                  stroke="#06b6d4"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
              )}
              {usvPath.length >= 2 && (
                <polyline
                  points={usvPath
                    .map((p) => `${toSvgX(p.x).toFixed(1)},${toSvgY(p.z).toFixed(1)}`)
                    .join(' ')}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="1.5"
                  strokeDasharray="4 2"
                />
              )}
              {estimatedPos && uncertaintyRadiusM && (
                <circle
                  cx={toSvgX(estimatedPos.x)}
                  cy={toSvgY(estimatedPos.z)}
                  r={Math.max(4, (uncertaintyRadiusM / 130) * widthPx)}
                  fill="rgba(245,158,11,0.16)"
                  stroke="#f59e0b"
                  strokeWidth="1.2"
                />
              )}
            </>
          )}

          {/* Queued Survivors */}
          {queuedSurvivors.map((qs, idx) => {
            const cx = clampSvgX(qs.x);
            const cy = clampSvgY(qs.z);
            return (
              <g key={qs.id}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={compact ? 2.6 : 4.2}
                  fill="#f59e0b"
                  stroke="#451a03"
                  strokeWidth="0.9"
                />
                {!compact && (
                  <text
                    x={cx}
                    y={cy - 6}
                    textAnchor="middle"
                    fontSize="7"
                    fill="#fde68a"
                    fontFamily="monospace"
                  >
                    Q{idx + 1}
                  </text>
                )}
              </g>
            );
          })}

          {/* Survivor */}
          {humanPos.present && (
            <circle
              cx={clampSvgX(humanPos.x)}
              cy={clampSvgY(humanPos.z)}
              r={compact ? 2.4 : 3.2}
              fill="#34d399"
              stroke="#022c22"
              strokeWidth="0.9"
            />
          )}

          {/* USV */}
          <rect
            x={clampSvgX(usvPos.x) - (compact ? 2.5 : 3.5)}
            y={clampSvgY(usvPos.z) - (compact ? 2.5 : 3.5)}
            width={compact ? 5 : 7}
            height={compact ? 5 : 7}
            rx="1"
            fill="#f97316"
            stroke="#fff7ed"
            strokeWidth="0.9"
          />

          {/* Drone */}
          <circle
            cx={clampSvgX(dronePos.x)}
            cy={clampSvgY(dronePos.z)}
            r={compact ? 2.6 : 3.6}
            fill="#22d3ee"
            stroke="#ecfeff"
            strokeWidth="0.9"
          />
        </svg>
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>▲ {isUz ? "Cho'qqi" : 'Peak'} ({Math.round(peak.y)}m)</span>
            <span>{isUz ? 'Cyan: Dron / SAR' : 'Cyan: Drone / SAR'}</span>
            <span>{isUz ? 'Orange: Kema' : 'Orange: USV'}</span>
            <span>{isUz ? 'Green: Nishon' : 'Green: Target'}</span>
          </div>
          {interactionTool !== 'view' && onWaterInteract ? (
            <span className="text-amber-300 font-medium">
              {interactionTool === 'hazard'
                ? isUz
                  ? "Suvga bosib to'siq qo'ying"
                  : 'Click water to drop hazard'
                : isUz
                  ? "Suvga bosib odamni ko'chiring"
                  : 'Click water to move survivor'}
            </span>
          ) : onSelectWorldPoint ? (
            <span className="text-cyan-400">
              {isUz ? 'Xaritaga bosing — 3D kamera uchadi' : 'Click map to fly 3D camera'}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
