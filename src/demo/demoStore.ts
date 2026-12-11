import { create } from 'zustand';

import type { MessageKey } from '../i18n';

/** Demo scenario stages, driven by the director timeline. */
export type DemoStage = 'tracks' | 'nox' | 'pm25' | 'final';

interface DemoState {
  /** idle → running (director started) → done (scenario finished). */
  phase: 'idle' | 'running' | 'done';
  stage: DemoStage;
  /** Wall-clock time the director started, for the stage progress bar. */
  startedAt: number | null;
  setPhase: (phase: DemoState['phase']) => void;
  setStage: (stage: DemoStage) => void;
  setStartedAt: (at: number) => void;
}

export const useDemoStore = create<DemoState>((set) => ({
  phase: 'idle',
  stage: 'tracks',
  startedAt: null,
  setPhase: (phase) => set({ phase }),
  setStage: (stage) => set({ stage }),
  setStartedAt: (startedAt) => set({ startedAt }),
}));

export const DEMO_STAGE_KEY: Record<DemoStage, MessageKey> = {
  tracks: 'demo.stage.tracks',
  nox: 'demo.stage.nox',
  pm25: 'demo.stage.pm25',
  final: 'demo.stage.final',
};
