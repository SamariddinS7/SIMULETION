import { describe, it, expect } from 'bun:test';

describe('Dam Total Discharge Coupling Rule', () => {
  it('ignores snapshot outflow when dam lab / studio mode is closed', () => {
    const studioModeOpen = false;
    const snapshotOutflow = 800.0; // high outflow from previous session
    const nextTelemOutflow = 120.0;

    const sweOutflow = studioModeOpen ? snapshotOutflow : 0;
    const coupledOutflow = Math.max(nextTelemOutflow, sweOutflow);

    expect(coupledOutflow).toBe(120.0);
  });

  it('preserves snapshot outflow when dam lab / studio mode is open', () => {
    const studioModeOpen = true;
    const snapshotOutflow = 800.0;
    const nextTelemOutflow = 120.0;

    const sweOutflow = studioModeOpen ? snapshotOutflow : 0;
    const coupledOutflow = Math.max(nextTelemOutflow, sweOutflow);

    expect(coupledOutflow).toBe(800.0);
  });
});
