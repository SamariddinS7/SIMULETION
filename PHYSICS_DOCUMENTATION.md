# Physically Based 2D Shallow Water Hydrodynamic Simulation — Technical Documentation

## 1. Coordinate System & Strict SI Unit Standard

All hydrodynamic calculations, terrain bathymetry sampling, hydraulic structure discharges, fluid-structure interactions (FSI), and scientific telemetry exports in `lib/hydro/` operate in strict International System (SI) units matching the Three.js scene scale (`1 scene unit = 1 meter`, `Y-up`, right-handed coordinates):

- **Domain Bounds (`WaterGrid.ts`)**: `x ∈ [-230 m, +230 m]` (width `460 m`), `z ∈ [-360 m, +360 m]` (length `720 m`), downstream flow along `+Z`.
- **Dam Alignment (`CANYON_DAM_GEOMETRY`)**: Concrete gravity dam axis centered at `z ≈ 0 m`, dam crest elevation `80.0 m`, spillway crest `64.0 m` (3 radial bays × `14.0 m`), low-level sluice center elevation `18.0 m` (`8.2 m × 9.0 m`).
- **Elevation Relation**: Water surface elevation $\eta(x, z, t) = z_b(x, z) + h(x, z, t)$ where bed elevation $z_b$ is sampled directly from the terrain heightfield `getCanyonElevation(x, z)` and water depth $h \ge 0$.
- **SI Units**:
  - Distance / depth / head: $\text{m}$
  - Time: $\text{s}$
  - Mass: $\text{kg}$
  - Velocity: $\text{m/s}$
  - Acceleration: $\text{m/s}^2$
  - Pressure: $\text{Pa}$ ($\text{N/m}^2$, telemetry exported in $\text{kPa}$)
  - Density: $\text{kg/m}^3$
  - Dynamic / kinematic viscosity: $\text{Pa}\cdot\text{s}$ / $\text{m}^2/\text{s}$
  - Discharge: $\text{m}^3/\text{s}$ (unit discharge $hu, hv$ in $\text{m}^2/\text{s}$)

---

## 2. Centralized Physics Configuration & Temperature-Dependent Fluid Properties (`PhysicsConfig.ts`)

| Constant / Property | Value / Formula | Implementation |
| :--- | :--- | :--- |
| Gravitational acceleration $g$ | $9.81\;\text{m/s}^2$ | `SI_CONSTANTS.GRAVITY_MPS2` |
| Freshwater density $\rho(T)$ | Tanaka–Kell polynomial ($0\text{–}45\,^\circ\text{C}$): $\approx 998.21\;\text{kg/m}^3$ at $20\,^\circ\text{C}$ | `computeWaterDensityKgM3(tempC)` |
| Dynamic viscosity $\mu(T)$ | Vogel equation: $\mu(T) = 2.414 \times 10^{-5} \cdot 10^{247.8 / (T_K - 140)}$ ($\approx 1.002\times 10^{-3}\;\text{Pa}\cdot\text{s}$ at $20\,^\circ\text{C}$) | `computeDynamicViscosityPaS(tempC)` |
| Kinematic viscosity $\nu(T)$ | $\nu(T) = \mu(T) / \rho(T)$ ($\approx 1.004\times 10^{-6}\;\text{m}^2/\text{s}$ at $20\,^\circ\text{C}$) | `computeKinematicViscosityM2s(tempC)` |
| Air density $\rho_a$ | $1.204\;\text{kg/m}^3$ | `SI_CONSTANTS.AIR_DENSITY_20C_KG_M3` |
| Concrete mass density $\rho_c$ | $2400.0\;\text{kg/m}^3$ | `SI_CONSTANTS.CONCRETE_DENSITY_KG_M3` |

---

## 3. Governing 2D Shallow Water Equations (Saint–Venant System)

The primary fluid solver (`ShallowWaterSolver.ts`) integrates the conservative depth-averaged 2D Shallow Water Equations:

$$\frac{\partial \mathbf{U}}{\partial t} + \frac{\partial \mathbf{F}(\mathbf{U})}{\partial x} + \frac{\partial \mathbf{G}(\mathbf{U})}{\partial z} = \mathbf{S}_b + \mathbf{S}_f + \mathbf{S}_w + \mathbf{S}_c + \mathbf{S}_m$$

with conserved vector $\mathbf{U} = [h,\; hu,\; hv]^T$ and inviscid fluxes:

$$\mathbf{F}(\mathbf{U}) = \begin{bmatrix} hu \\ hu^2 + \frac{1}{2}gh^2 \\ huv \end{bmatrix}, \qquad \mathbf{G}(\mathbf{U}) = \begin{bmatrix} hv \\ huv \\ hv^2 + \frac{1}{2}gh^2 \end{bmatrix}$$

Source terms:
1. **Topographic Bed Slope ($\mathbf{S}_b$)**: $\mathbf{S}_b = [0,\; -gh\,\partial z_b/\partial x,\; -gh\,\partial z_b/\partial z]^T$.
2. **Turbulent Bed Friction ($\mathbf{S}_f$)**: Gauckler–Manning shear stress closure:
   $$S_{f,x} = -g n^2 \frac{u\sqrt{u^2+v^2}}{h^{1/3}}, \qquad S_{f,z} = -g n^2 \frac{v\sqrt{u^2+v^2}}{h^{1/3}}$$
   integrated **point-implicitly** via $q^{n+1} = q^* / \left(1 + \Delta t\, g n^2 |q^*| / h_{\text{eff}}^{7/3}\right)$ so ultra-shallow wetting/drying films remain unconditionally stable without sign reversal.
3. **Wind Surface Stress ($\mathbf{S}_w$)**: Kinematic stress $\boldsymbol{\tau}_w / \rho_w = (\rho_a / \rho_w) C_d(W_{10}) W_{10}\mathbf{W}_{10}$ using Garratt/Wu wind drag ($C_d = (0.75 + 0.067 W_{10})\times 10^{-3}$), smoothly attenuated for shallow water ($h < 0.25\;\text{m}$).
4. **Coriolis Acceleration ($\mathbf{S}_c$)**: Configurable $f = 2\Omega\sin\phi$ (default `0` at canyon basin scale).
5. **Volumetric Mass Sources ($\mathbf{S}_m$)**: Upstream tributary inflow ($Q_{\text{trib}}$), direct grid rainfall ($\text{mm/h}$), open-water surface evaporation ($\text{mm/day}$), and conservative forebay-to-tailrace hydraulic structure transfers.

---

## 4. Finite-Volume Discretization & Boundary Conditions

- **Well-Balanced Hydrostatic Reconstruction (Audusse et al., 2004)**: At each cell interface $i+\tfrac{1}{2}$, interface bed elevation $z^* = \max(z_{b,L}, z_{b,R})$ defines non-negative reconstructed depths $h^*_L = \max(0, \eta_L - z^*)$, $h^*_R = \max(0, \eta_R - z^*)$, paired with centered hydrostatic pressure jump compensation $\frac{1}{2}g(h_C^2 - (h^*_{C})^2)$. This preserves exact lake-at-rest equilibrium ($\partial_t \mathbf{U} = 0$ to machine precision) over steep canyon walls and partially dry bathymetry.
- **Riemann Solvers (`HLLC` & `HLL`)**: Default **HLLC** preserves transverse contact-shear discontinuities across the river thalweg; selectable **HLL** matches the GPU fragment/compute kernel. Both include dry-bed rarefaction wave-speed estimates ($s_L = u_R - 2c_R$ when left side is dry, $s_R = u_L + 2c_L$ when right side is dry).
- **High-Resolution Spatial & Time Integration**: 2nd-order piecewise-linear **MUSCL** reconstruction of $(h, \eta, u, v)$ with **TVD minmod** slope limiting (falling back automatically to 1st order near dry cells or solid obstacles), integrated with **SSP-RK2** (Heun) and adaptive CFL time-stepping ($\text{CFL} = 0.45$, safety bounds $[10^{-4}\text{ s}, 0.12\text{ s}]$).
- **Wetting, Drying & Safe Velocity Desingularization**: Dry cells (`h <= epsDry = 1e-4 m`) clamp momentum to zero; velocities use $u = hu / \max(h, 10^{-4}\;\text{m})$ when $h > \varepsilon_{\text{dry}}$ so division by zero cannot occur.
- **Boundary Conditions (`BoundaryConditions.ts`)**: Canyon west, east, and north boundaries + solid dam/boulder cells (`solidMask = 1`) apply reflective slip walls (normal velocity inverted, tangential velocity preserved). The south downstream exit (`j = nz - 1`) uses transmissive zero-gradient outflow ($v_{\text{ghost}} = \max(0, v_{\text{interior}})$).
- **Manning Roughness Zones (`HydraulicStructures.ts`)**:
  - Concrete spillway / apron: `n = 0.014`
  - Smooth canyon granite bedrock: `n = 0.030`
  - Gravel riverbed thalweg: `n = 0.038`
  - Rocky boulders / talus: `n = 0.055`
  - Vegetated river banks: `n = 0.068`
  - Dense forested slopes: `n = 0.110`

---

## 5. Hydraulic Dam Coupling, Gates & Reservoir Stability (`DischargeModel.ts`, `GateController.ts`, `ReservoirModel.ts`)

1. **Multi-Gate Actuators (`GateController.ts`)**:
   - `sluice_center`: Low-level submerged sluice gate (`18.0 m` sill, `8.2 m × 9.0 m`).
   - `spillway_bay_0`, `spillway_bay_1`, `spillway_bay_2`: 3 independent radial spillway gates (`64.0 m` crest, `14.0 m` wide each, max opening `10.0 m`).
   - Actuators slew linearly toward `targetOpeningPct` at configurable hoist speed (`1..100 %/s`), reporting `CLOSED`, `OPENING`, `CLOSING`, or `OPEN`.
2. **Discharge Equations (`DischargeModel.ts`)**:
   - **Low-Level Sluice Orifice**: $Q_s = C_d A_{\text{eff}} \sqrt{2 g \max(0, \eta_{\text{forebay}} - z_{\text{eff}})}$ ($C_d = 0.68$), smoothed near zero head and scaled by submergence factor if tailwater rises above the orifice centerline.
   - **Radial Spillway Bay (Ogee Weir $\leftrightarrow$ Sluice Orifice Transition)**:
     - Free crest weir discharge ($H \le 1.1\,a$): $Q_w = C_w L_{\text{bay}} H^{3/2}$ ($C_w = 2.18$).
     - Submerged gate orifice ($H > 1.35\,a$): $Q_o = C_d L_{\text{bay}} a \sqrt{2 g \max(0, H - 0.5\,a)}$ ($C_d = 0.65$).
     - Smooth Hermite interpolation over $1.1\,a < H < 1.35\,a$ avoids unphysical discharge spikes or double-counting.
   - **Emergency Dam Overtopping**: $Q_{\text{over}} = 1.70\, L_{\text{crest}}\, \max(0, \eta_{\text{forebay}} - H_{\text{dam}})^{3/2}$.
3. **Conservative Mass & Momentum Coupling (`coupleGatesWithSolverGrid`)**: Computed gate volume $\Delta V = Q \Delta t$ is subtracted proportionally from wet forebay cells upstream of the dam (`z ∈ [-26 m, -6 m]`) and injected downstream into stilling-basin cells (`z ∈ [+22 m, +42 m]`) with physical exit momentum $hu, hv = \Delta h_{\text{in}} v_{\text{exit}}$ (`WaterfallSystem.ts` visualizes plunge spray, tracer Lagrangian particles, and velocity vectors derived directly from the solver state).
4. **Structural Stability (`ReservoirModel.ts`)**: Computes hydrostatic base pressure $p = \rho g h_{\text{dam}}$, horizontal water thrust $F_H = \frac{1}{2}\rho g h_{\text{dam}}^2 L$, overturning moment, and sliding/overturning factor of safety (`SAFE`, `CAUTION`, `CRITICAL`).

---

## 6. Fluid-Structure Interaction (FSI) & SAR Physics Integration

- **Autonomous Surface Vessel (`BoatWaterInteraction.ts`)**: Evaluates 4 hull stations (bow, stern, port, starboard) against bilinearly sampled SWE water elevation $\eta + \eta_{\text{wave}}$, computing Archimedes buoyancy, submerged volume fraction, quadratic hydrodynamic drag against local fluid velocity $\mathbf{v}_{\text{water}} - \mathbf{v}_{\text{boat}}$, aerodynamic windage, and pitch/roll/yaw restoring moments.
- **Drowning & Rescue Human FSI (`HumanWaterInteraction.ts`)**: Segmented body immersion (legs/torso/chest-head) with temperature-adjusted Archimedes buoyancy modulated by lung air reserve, quadratic drag/drift advection in turbulent rapids, and rescue vessel boarding radius checks.
- **Integrated Legacy SAR & Hydrology Modules (`lib/sim/joltHydroDynamics.ts`, `lib/sim/human.ts`)**: Retained all SAR rescue, drone tracking, vegetation/pond placement, and custom GLTF tools; upgraded legacy river velocity drag coupling to enforce relative velocity quadratic drag ($\propto |\mathbf{v}_f - \mathbf{v}_b|(\mathbf{v}_f - \mathbf{v}_b)$), temperature-dependent Archimedes density/buoyancy, and consistent river-side pond spatial guards (`getRiverSidePondAt`).

---

## 7. Multi-Backend Compute Pipeline & GPU Shader Rendering

`GPUCapabilityDetector.ts` probes WebGPU (`navigator.gpu`), WebGL2 (`EXT_color_buffer_float` / `EXT_color_buffer_half_float`), software GL drivers (`SwiftShader`, `llvmpipe`, `softpipe`), and Web Workers, selecting across four engines (`auto`, `webgpu`, `webgl2`, `cpu-worker`, `cpu-sync`):

1. **`webgpu` (`WebGPUWaterSolver.ts`, `TSLComputeKernels.ts`)**: Uses `three/webgpu` (`WebGPURenderer`) and `three/tsl` WGSL storage compute shaders with dual ping-pong `instancedArray` buffers (`stateA ↔ stateB`) executing Audusse + HLL + point-implicit Manning friction directly on GPU without per-step blocking readbacks; syncs back at ~8 Hz for operator-split gate/inflow/FSI/telemetry updates.
2. **`webgl2` (`WebGLWaterSolver.ts`, `GPUStateBuffers.ts`)**: Executes multi-substep ping-pong `RGBA32F` (or `RGBA16F` fallback) fragment shaders on `WebGLRenderTarget`s. `SolverWaterSurface` binds `uGpuStateTex` & `uGpuBedTex` directly (`WaterMaterial.ts`, 4-tap vertex-shader bilinear interpolation), eliminating per-frame GPU→CPU `readRenderTargetPixels` and CPU vertex buffer re-uploads. Operator-split tributary inflow, rainfall/evaporation, gate discharge transfer, and mass-balance tracking run smoothly at 8 Hz (~125 ms) and immediately on `commandRevision` changes.
3. **`cpu-worker` (`WaterSolverWorker.ts`, `WorkerProtocol.ts`)**: Runs the full Float64 HLLC + MUSCL-minmod + SSP-RK2 solver in a dedicated Web Worker with `Transferable` Float32 field buffers and non-blocking single-in-flight frame requests.
4. **`cpu-sync` (`WaterSimulation.ts`)**: Synchronous Float64 reference solver used automatically as fallback when hardware GPU or Workers are unavailable (or explicitly selected for parity debugging).

---

## 8. Scientific Validation & Benchmark Measurements

### Validation Suite Summary
All **54 automated tests across 9 test files** pass (`npx tsc --noEmit` exits 0; `bun test` exits 0; `bun test lib/hydro/tests/` passes **15 / 15** hydrodynamic & FSI tests):

| Validation Test | Physical Phenomenon Checked | Measured Result |
| :--- | :--- | :--- |
| **Well-Balanced C-Property (`hydroValidation.test.ts`)** | Quiescent lake over uneven hump & dry shoreline (`50` steps, `SSP-RK2 + HLLC + Audusse`) | Max $|\Delta \eta| = 0.0\;\text{m}$ (verified $< 10^{-7}\;\text{m}$) |
| **Global Mass Conservation (`hydroValidation.test.ts`)** | Closed basin with rainfall, evaporation, and internal sluice/spillway gate transfer | Relative mass budget error $< 0.01\%$ |
| **1D Dam Break — Stoker & Ritter (`hydroValidation.test.ts`)** | Wet & dry discontinuous dam collapse vs analytical wave speed and center depth | Positivity preserved ($h \ge 0$), shocks & rarefactions match exact Stoker solution |
| **Thacker Parabolic Moving Shoreline (`hydroValidation.test.ts`)** | Oscillating water lens over parabolic basin (`SSP-RK2 + MUSCL`) | Positive wet/dry boundary oscillation, symmetric mass preservation |
| **Manning Roughness Sensitivity (`hydroValidation.test.ts`)** | Sloping open channel ($n = 0.015$ vs $0.080$) | Rougher bed produces lower velocity and deeper stage |
| **Gate & Weir Hydraulics (`hydroValidation.test.ts`)** | Sluice orifice + radial bay weir/orifice smooth transition | Matches analytical $C_d/C_w$ curves without double-counting |
| **Cross-Section Discharge (`fsiAndParity.test.ts`)** | Uniform open channel ($W=60\;\text{m}, h=3\;\text{m}, v=2.5\;\text{m/s}$) | Numerical integral $Q \approx 450\;\text{m}^3/\text{s}$ |
| **CPU vs GPU HLL Kernel Parity (`fsiAndParity.test.ts`)** | Float64 CPU 1st-order HLL vs Float32 GPU HLL kernel (`20` steps on wavy bed dam break) | Max depth diff $< 10^{-5}\;\text{m}$, momentum diff $< 10^{-4}\;\text{m}^2/\text{s}$ |

### CPU Reference Solver Wall-Time Benchmark (`HLLC` + 2nd-Order `MUSCL` + `SSP-RK2`, `30 Hz` frame step `dt = 0.033 s`, Open Full-Gate Flood Surge)

Measured directly via `bun` on Linux x64 (`initialPoolElevationM = 71.5 m`, `tributaryInflowM3s = 320 m³/s`, all gates 100% open after 15-frame warmup):

| Quality Tier | Grid (`nx × nz`) | Cell Count | $\Delta x \times \Delta z$ ($\text{m}$) | Avg Wall Time (`30 Hz` step) | Peak Speed ($\text{m/s}$) | Mass Budget Error |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `LOW` | `64 × 96` | `6,144` | `7.19 × 7.50` | `11.39 ms` (`16 ms` step) | `11.76 m/s` | `0.000000%` |
| `MEDIUM` | `96 × 144` | `13,824` | `4.79 × 5.00` | `10.42 ms` | `13.76 m/s` | `0.000000%` |
| `HIGH` | `128 × 192` | `24,576` | `3.59 × 3.75` | `18.55 ms` | `14.50 m/s` | `0.000000%` |
| `ULTRA` | `192 × 288` | `55,296` | `2.40 × 2.50` | `42.26 ms` | `13.75 m/s` | `0.000000%` |

*(Note: Under WebGL2 or WebGPU hardware acceleration, SWE flux advection and surface vertex displacement execute on GPU, keeping main-thread overhead confined to 8 Hz operator-split gate/FSI synchronization.)*

---

## 9. Assumed vs. Measured Parameters Registry

| Parameter | Value / Model | Classification | Rationale |
| :--- | :--- | :--- | :--- |
| Gravity $g$ | $9.81\;\text{m/s}^2$ | Physical Constant | Standard terrestrial gravity |
| Freshwater $\rho(T), \mu(T), \nu(T)$ | Tanaka–Kell & Vogel laws | Physical Constant | Empirically calibrated $0\text{–}45\,^\circ\text{C}$ fluid properties |
| Canyon & Dam Geometry ($z_b, H_{\text{dam}}$) | `getCanyonElevation(x, z)`, `CANYON_DAM_GEOMETRY` | Measured Geometry | Exact match to rendered 3D terrain & concrete dam |
| Manning Roughness ($n$) | $0.014\text{–}0.110$ by zone | Engineering Assumption | Standard Chow (1959) open-channel literature values |
| Gate Coefficients ($C_d, C_w$) | $C_d = 0.68 / 0.65$, $C_w = 2.18$ | Engineering Assumption | Standard concrete ogee & sluice design coefficients |
| Wind Stress Drag $C_d(W_{10})$ & Body FSI $C_d$ | Garratt/Wu wind law; hull/human drag shapes | Engineering Assumption | Representative bluff-body / vessel hydrodynamics |

---

## 10. Known Limitations & Local 3D CFD Refinement Hook

1. **Hydrostatic Pressure Assumption**: 2D SWE depth-averages velocity and assumes hydrostatic vertical pressure. Strong non-hydrostatic vertical plunge-pool recirculation, air entrainment bubbles, and hydraulic jump roller turbulence immediately downstream of the sluice (`z ∈ [+10 m, +45 m]`) are represented via conservative momentum injection + Froude-coupled foam/spray particles (`WaterfallSystem.ts`) rather than full 3D Navier–Stokes VOF.
2. **Operator-Split GPU Hydraulic Coupling**: On GPU backends (`webgl2`, `webgpu`), hyperbolic SWE transport advances continuously on GPU while gate discharges, inflows, and FSI synchronize at ~8 Hz to avoid per-frame full-grid GPU→CPU stalls.
3. **Extensible 3D CFD Hook**: `WaterfallAndTracerSystem` exposes `Local3DCfdRefinementHook` in `lib/hydro/water/WaterfallSystem.ts` so a localized 3D SPH / Navier–Stokes stilling-basin solver can subscribe to spillway/sluice exit boundary conditions and feed back plunge-pool velocities.
