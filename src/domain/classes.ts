import type { MessageKey, Translate } from '../i18n';
import type { RGBA } from '../types/tracking';

export type TrackClass = 'car' | 'truck' | 'bus' | 'person' | 'bike' | 'unknown';

/** Every class in legend order; the filter starts with all of them visible. */
export const ALL_CLASSES: readonly TrackClass[] = [
  'car',
  'truck',
  'bus',
  'person',
  'bike',
  'unknown',
];

export const CLASS_COLORS: Record<TrackClass, RGBA> = {
  car: [56, 189, 248, 235],
  truck: [251, 146, 60, 235],
  bus: [250, 204, 21, 235],
  person: [244, 114, 182, 235],
  bike: [74, 222, 128, 235],
  unknown: [148, 163, 184, 235],
};

/** Message keys for the legend, kept here next to the class order. */
export const CLASS_LABEL_KEYS: Record<TrackClass, MessageKey> = {
  car: 'class.car',
  truck: 'class.truck',
  bus: 'class.bus',
  person: 'class.person',
  bike: 'class.bike',
  unknown: 'class.unknown',
};

export function classColor(className: string): RGBA {
  return CLASS_COLORS[className as TrackClass] ?? CLASS_COLORS.unknown;
}

export function classLabel(className: string, t: Translate): string {
  const key = CLASS_LABEL_KEYS[className as TrackClass];
  return key ? t(key) : className;
}
