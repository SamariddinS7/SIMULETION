/**
 * Three.js TSL (Three Shading Language) WebGPU Compute Shaders for 2D Shallow Water Equations
 *
 * Uses ping-pong GPU storage buffers (stateA <-> stateB) so multi-step time marching
 * remains GPU-resident without forcing per-frame GPU->CPU readback.
 */

export interface TslSweKernelSet {
  computeStepAtoB: unknown;
  computeStepBtoA: unknown;
  uniforms: {
    dt: { value: number };
    dx: { value: number };
    dz: { value: number };
    g: { value: number };
    epsDry: { value: number };
    manningMult: { value: number };
    windFx: { value: number };
    windFz: { value: number };
  };
  buffers: {
    stateA: unknown;
    stateB: unknown;
    bedStatic: unknown;
  };
  readDataArrays: {
    dataA: Float32Array;
    dataB: Float32Array;
    bedData: Float32Array;
  };
}

export async function buildTslSweComputeKernels(
  nx: number,
  nz: number
): Promise<TslSweKernelSet | null> {
  try {
    const tsl = (await import('three/tsl')) as Record<string, any>;
    const {
      Fn,
      If,
      instancedArray,
      instanceIndex,
      uniform,
      uint,
      float,
      vec4,
      vec3,
      max,
      min,
      sqrt,
      pow,
      exp,
      length,
      vec2,
      select,
    } = tsl;

    const total = nx * nz;
    const dataA = new Float32Array(total * 4);
    const dataB = new Float32Array(total * 4);
    const bedData = new Float32Array(total * 4);

    const stateA = instancedArray(dataA, 'vec4');
    const stateB = instancedArray(dataB, 'vec4');
    const bedStatic = instancedArray(bedData, 'vec4');

    const uDt = uniform(0.02);
    const uDx = uniform(4.0);
    const uDz = uniform(5.0);
    const uG = uniform(9.81);
    const uEpsDry = uniform(1e-4);
    const uManningMult = uniform(1.0);
    const uWindFx = uniform(0.0);
    const uWindFz = uniform(0.0);

    const hllFlux = Fn(
      ([
        hL,
        unL,
        utL,
        hR,
        unR,
        utR,
      ]: [any, any, any, any, any, any]) => {
        const out = vec3(0, 0, 0).toVar();
        const bothDry = hL.lessThanEqual(uEpsDry).and(hR.lessThanEqual(uEpsDry));
        If(bothDry.not(), () => {
          const cL = sqrt(uG.mul(max(0.0, hL)));
          const cR = sqrt(uG.mul(max(0.0, hR)));
          const uStar = float(0.5).mul(unL.add(unR)).add(cL.sub(cR));
          const cStar = float(0.5).mul(cL.add(cR)).add(float(0.25).mul(unL.sub(unR)));
          const sL = select(
            hL.lessThanEqual(uEpsDry),
            unR.sub(float(2.0).mul(cR)),
            min(unL.sub(cL), uStar.sub(cStar))
          );
          const sR = select(
            hR.lessThanEqual(uEpsDry),
            unL.add(float(2.0).mul(cL)),
            max(unR.add(cR), uStar.add(cStar))
          );

          const fL = vec3(
            hL.mul(unL),
            hL.mul(unL).mul(unL).add(float(0.5).mul(uG).mul(hL).mul(hL)),
            hL.mul(unL).mul(utL)
          );
          const fR = vec3(
            hR.mul(unR),
            hR.mul(unR).mul(unR).add(float(0.5).mul(uG).mul(hR).mul(hR)),
            hR.mul(unR).mul(utR)
          );

          const denom = max(1e-6, sR.sub(sL));
          const hll = fL
            .mul(sR)
            .sub(fR.mul(sL))
            .add(vec3(hR.sub(hL), hR.mul(unR).sub(hL.mul(unL)), hR.mul(utR).sub(hL.mul(utL))).mul(sL.mul(sR)))
            .div(denom);

          out.assign(select(sL.greaterThanEqual(0.0), fL, select(sR.lessThanEqual(0.0), fR, hll)));
        });
        return out;
      }
    );

    const makeSweComputeNode = (srcBuf: any, dstBuf: any) =>
      Fn(() => {
        const idx = instanceIndex;
        const nX = uint(nx);
        const nZ = uint(nz);
        const j = idx.div(nX);
        const i = idx.mod(nX);

        const st = srcBuf.element(idx);
        const bd = bedStatic.element(idx);
        const isSolid = bd.z.greaterThan(0.5);

        const res = vec4(0, 0, 0, 0).toVar();

        If(isSolid.not(), () => {
          const hC = max(0.0, st.x);
          const huC = st.y;
          const hvC = st.z;
          const foamC = st.w;
          const zbC = bd.x;
          const nVal = bd.y.mul(uManningMult);

          const hRegC = max(hC, 1e-4);
          const uC = select(hC.greaterThan(uEpsDry), huC.div(hRegC), 0.0);
          const vC = select(hC.greaterThan(uEpsDry), hvC.div(hRegC), 0.0);
          const etaC = zbC.add(hC);

          const idxL = j.mul(nX).add(select(i.greaterThan(uint(0)), i.sub(uint(1)), uint(0)));
          const idxR = j.mul(nX).add(select(i.lessThan(nX.sub(uint(1))), i.add(uint(1)), nX.sub(uint(1))));
          const idxD = select(j.greaterThan(uint(0)), j.sub(uint(1)), uint(0)).mul(nX).add(i);
          const idxU = select(j.lessThan(nZ.sub(uint(1))), j.add(uint(1)), nZ.sub(uint(1))).mul(nX).add(i);

          const stL = srcBuf.element(idxL);
          const bdL = bedStatic.element(idxL);
          const wallL = i.equal(uint(0)).or(bdL.z.greaterThan(0.5));
          const hL = select(wallL, hC, max(0.0, stL.x));
          const zbL = select(wallL, zbC, bdL.x);
          const uL = select(wallL, uC.negate(), select(hL.greaterThan(uEpsDry), stL.y.div(max(hL, 1e-4)), 0.0));
          const vL = select(wallL, vC, select(hL.greaterThan(uEpsDry), stL.z.div(max(hL, 1e-4)), 0.0));

          const stR = srcBuf.element(idxR);
          const bdR = bedStatic.element(idxR);
          const wallR = i.equal(nX.sub(uint(1))).or(bdR.z.greaterThan(0.5));
          const hR = select(wallR, hC, max(0.0, stR.x));
          const zbR = select(wallR, zbC, bdR.x);
          const uR = select(wallR, uC.negate(), select(hR.greaterThan(uEpsDry), stR.y.div(max(hR, 1e-4)), 0.0));
          const vR = select(wallR, vC, select(hR.greaterThan(uEpsDry), stR.z.div(max(hR, 1e-4)), 0.0));

          const stD = srcBuf.element(idxD);
          const bdD = bedStatic.element(idxD);
          const wallD = j.equal(uint(0)).or(bdD.z.greaterThan(0.5));
          const hD = select(wallD, hC, max(0.0, stD.x));
          const zbD = select(wallD, zbC, bdD.x);
          const uD = select(wallD, uC, select(hD.greaterThan(uEpsDry), stD.y.div(max(hD, 1e-4)), 0.0));
          const vD = select(wallD, vC.negate(), select(hD.greaterThan(uEpsDry), stD.z.div(max(hD, 1e-4)), 0.0));

          const stU = srcBuf.element(idxU);
          const bdU = bedStatic.element(idxU);
          const outSouth = j.equal(nZ.sub(uint(1)));
          const wallU = bdU.z.greaterThan(0.5);
          const hU = select(outSouth.or(wallU), hC, max(0.0, stU.x));
          const zbU = select(outSouth.or(wallU), zbC, bdU.x);
          const uU = select(outSouth.or(wallU), uC, select(hU.greaterThan(uEpsDry), stU.y.div(max(hU, 1e-4)), 0.0));
          const vU = select(
            outSouth,
            max(0.0, vC),
            select(wallU, vC.negate(), select(hU.greaterThan(uEpsDry), stU.z.div(max(hU, 1e-4)), 0.0))
          );

          const zStarL = max(zbL, zbC);
          const hCL = max(0.0, etaC.sub(zStarL));
          const fluxL = hllFlux(max(0.0, zbL.add(hL).sub(zStarL)), uL, vL, hCL, uC, vC);
          const pCorrL = float(0.5).mul(uG).mul(hC.mul(hC).sub(hCL.mul(hCL)));

          const zStarR = max(zbC, zbR);
          const hCR = max(0.0, etaC.sub(zStarR));
          const fluxR = hllFlux(hCR, uC, vC, max(0.0, zbR.add(hR).sub(zStarR)), uR, vR);
          const pCorrR = float(0.5).mul(uG).mul(hC.mul(hC).sub(hCR.mul(hCR)));

          const zStarD = max(zbD, zbC);
          const hCD = max(0.0, etaC.sub(zStarD));
          const fluxD = hllFlux(max(0.0, zbD.add(hD).sub(zStarD)), vD, uD, hCD, vC, uC);
          const pCorrD = float(0.5).mul(uG).mul(hC.mul(hC).sub(hCD.mul(hCD)));

          const zStarU = max(zbC, zbU);
          const hCU = max(0.0, etaC.sub(zStarU));
          const fluxU = hllFlux(hCU, vC, uC, max(0.0, zbU.add(hU).sub(zStarU)), vU, uU);
          const pCorrU = float(0.5).mul(uG).mul(hC.mul(hC).sub(hCU.mul(hCU)));

          const invDx = float(1.0).div(uDx);
          const invDz = float(1.0).div(uDz);

          const dh = fluxR.x.sub(fluxL.x).mul(invDx).add(fluxU.x.sub(fluxD.x).mul(invDz));
          const nextH = max(0.0, hC.sub(uDt.mul(dh)));

          const dhu = fluxR.y.add(pCorrR).sub(fluxL.y.add(pCorrL)).mul(invDx).add(fluxU.z.sub(fluxD.z).mul(invDz));
          const dhv = fluxR.z.sub(fluxL.z).mul(invDx).add(fluxU.y.add(pCorrU).sub(fluxD.y.add(pCorrD)).mul(invDz));

          const windW = min(1.0, nextH.div(0.25));
          const rawHu = huC.sub(uDt.mul(dhu)).add(uWindFx.mul(windW).mul(uDt));
          const rawHv = hvC.sub(uDt.mul(dhv)).add(uWindFz.mul(windW).mul(uDt));

          const qMag = length(vec2(rawHu, rawHv));
          const hEff = max(nextH, 5e-3);
          const fricDenom = float(1.0).add(
            uDt.mul(uG).mul(nVal).mul(nVal).mul(qMag).div(pow(hEff, 2.3333333))
          );
          const nextHu = select(nextH.greaterThan(uEpsDry), rawHu.div(fricDenom), 0.0);
          const nextHv = select(nextH.greaterThan(uEpsDry), rawHv.div(fricDenom), 0.0);

          const spd = length(vec2(nextHu, nextHv)).div(max(nextH, 1e-3));
          const fr = spd.div(sqrt(uG.mul(max(nextH, 1e-3))));
          const nextFoam = min(
            1.0,
            max(0.0, foamC.mul(exp(float(-0.35).mul(uDt))).add(max(0.0, fr.sub(0.65)).mul(0.4).mul(uDt)))
          );

          res.assign(vec4(nextH, nextHu, nextHv, nextFoam));
        });

        dstBuf.element(idx).assign(res);
      })().compute(total);

    const computeStepAtoB = makeSweComputeNode(stateA, stateB);
    const computeStepBtoA = makeSweComputeNode(stateB, stateA);

    return {
      computeStepAtoB,
      computeStepBtoA,
      uniforms: {
        dt: uDt,
        dx: uDx,
        dz: uDz,
        g: uG,
        epsDry: uEpsDry,
        manningMult: uManningMult,
        windFx: uWindFx,
        windFz: uWindFz,
      },
      buffers: { stateA, stateB, bedStatic },
      readDataArrays: { dataA, dataB, bedData },
    };
  } catch {
    return null;
  }
}
