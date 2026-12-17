/**
 * Global Volume & Mass Conservation Audit Tracker
 */

export interface MassBalanceSnapshot {
  initialVolumeM3: number;
  cumulativeInflowM3: number;
  cumulativeRainfallM3: number;
  cumulativeBoundaryOutflowM3: number;
  cumulativeEvaporationM3: number;
  cumulativeGateTransferredM3: number;
  expectedVolumeM3: number;
  currentVolumeM3: number;
  absoluteErrorM3: number;
  relativeErrorPct: number;
}

export class MassBalanceTracker {
  private initialVolumeM3 = 0;
  private cumulativeInflowM3 = 0;
  private cumulativeRainfallM3 = 0;
  private cumulativeBoundaryOutflowM3 = 0;
  private cumulativeEvaporationM3 = 0;
  private cumulativeGateTransferredM3 = 0;
  private currentVolumeM3 = 0;

  reset(initialVolumeM3: number): void {
    this.initialVolumeM3 = initialVolumeM3;
    this.currentVolumeM3 = initialVolumeM3;
    this.cumulativeInflowM3 = 0;
    this.cumulativeRainfallM3 = 0;
    this.cumulativeBoundaryOutflowM3 = 0;
    this.cumulativeEvaporationM3 = 0;
    this.cumulativeGateTransferredM3 = 0;
  }

  recordStep(params: {
    currentVolumeM3: number;
    tributaryInflowM3: number;
    rainfallM3: number;
    netBoundaryFluxM3: number;
    evaporationM3: number;
    gateTransferredM3: number;
  }): MassBalanceSnapshot {
    this.currentVolumeM3 = params.currentVolumeM3;
    this.cumulativeInflowM3 += params.tributaryInflowM3;
    this.cumulativeRainfallM3 += params.rainfallM3;
    this.cumulativeBoundaryOutflowM3 += -params.netBoundaryFluxM3;
    this.cumulativeEvaporationM3 += params.evaporationM3;
    this.cumulativeGateTransferredM3 += params.gateTransferredM3;
    return this.getSnapshot();
  }

  getSnapshot(): MassBalanceSnapshot {
    const expectedVolumeM3 =
      this.initialVolumeM3 +
      this.cumulativeInflowM3 +
      this.cumulativeRainfallM3 -
      this.cumulativeBoundaryOutflowM3 -
      this.cumulativeEvaporationM3;

    const absoluteErrorM3 = this.currentVolumeM3 - expectedVolumeM3;
    const denom = Math.max(1.0, Math.abs(expectedVolumeM3), Math.abs(this.initialVolumeM3));
    const relativeErrorPct = (Math.abs(absoluteErrorM3) / denom) * 100.0;

    return {
      initialVolumeM3: this.initialVolumeM3,
      cumulativeInflowM3: this.cumulativeInflowM3,
      cumulativeRainfallM3: this.cumulativeRainfallM3,
      cumulativeBoundaryOutflowM3: this.cumulativeBoundaryOutflowM3,
      cumulativeEvaporationM3: this.cumulativeEvaporationM3,
      cumulativeGateTransferredM3: this.cumulativeGateTransferredM3,
      expectedVolumeM3,
      currentVolumeM3: this.currentVolumeM3,
      absoluteErrorM3,
      relativeErrorPct,
    };
  }
}
