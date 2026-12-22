import type { Unit } from './types';

const LB_PER_KG = 2.20462262;

export function convert(value: number, from: Unit, to: Unit): number {
  if (from === to) return value;
  return from === 'kg' ? value * LB_PER_KG : value / LB_PER_KG;
}

export function roundToStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}
