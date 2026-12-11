export interface ScoreMeterViewModel {
  score: number;
  tierIndex: 1 | 2 | 3 | 4 | 5;
  tierClass: 'v1' | 'v2' | 'v3' | 'v4' | 'v5';
  label: string;
  markerPct: number;
}

export interface DietRingViewModel {
  adherencePct: number;
  ringCircumference: string;
  ringDashArray: string;
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
}

export interface CategoryChipViewModel {
  label: string;
  iconPath: string;
}

const RING_RADIUS = 24;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Pure presentation mapper for the 5-segment FoodFacts-inspired quality/safety meter.
 * Zero DB dependencies; all logic resides in the TypeScript domain/presentation layer.
 */
export function buildScoreMeterViewModel(
  rawScore: number | null | undefined,
  status?: string | null,
): ScoreMeterViewModel {
  const numeric = Number.isFinite(Number(rawScore)) ? Number(rawScore) : 0;
  const score = Math.max(0, Math.min(100, Math.round(numeric)));

  if (status === 'banned' || score <= 35) {
    return {
      score,
      tierIndex: 1,
      tierClass: 'v1',
      label: status === 'banned' ? 'Banned' : 'Critical risk',
      markerPct: Math.max(4, Math.min(20, Math.round((score / 35) * 20))),
    };
  }

  if (score <= 59) {
    return {
      score,
      tierIndex: 2,
      tierClass: 'v2',
      label: 'Low transparency',
      markerPct: 30,
    };
  }

  if (score <= 69) {
    return {
      score,
      tierIndex: 3,
      tierClass: 'v3',
      label: 'Caution',
      markerPct: 50,
    };
  }

  if (score <= 79) {
    return {
      score,
      tierIndex: 4,
      tierClass: 'v4',
      label: 'Moderate quality',
      markerPct: 70,
    };
  }

  return {
    score,
    tierIndex: 5,
    tierClass: 'v5',
    label: 'Verified clean',
    markerPct: Math.max(82, Math.min(98, score)),
  };
}

/**
 * Computes SVG stroke-dasharray and AMDR macro bar percentages for diet detail views.
 */
export function buildDietRingViewModel(
  adherencePercentage: number | null | undefined,
  proteinGrams?: number | null,
  carbsGrams?: number | null,
  fatGrams?: number | null,
): DietRingViewModel {
  const pct = Math.max(0, Math.min(100, Math.round(Number(adherencePercentage) || 0)));
  const filled = ((pct / 100) * RING_CIRCUMFERENCE).toFixed(1);
  const circ = RING_CIRCUMFERENCE.toFixed(1);

  const pCal = Math.max(0, Number(proteinGrams) || 0) * 4;
  const cCal = Math.max(0, Number(carbsGrams) || 0) * 4;
  const fCal = Math.max(0, Number(fatGrams) || 0) * 9;
  const totalCal = pCal + cCal + fCal;

  if (totalCal <= 0) {
    return {
      adherencePct: pct,
      ringCircumference: circ,
      ringDashArray: `${filled} ${circ}`,
      proteinPct: 30,
      carbsPct: 45,
      fatPct: 25,
    };
  }

  const proteinPct = Math.round((pCal / totalCal) * 100);
  const carbsPct = Math.round((cCal / totalCal) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbsPct);

  return {
    adherencePct: pct,
    ringCircumference: circ,
    ringDashArray: `${filled} ${circ}`,
    proteinPct,
    carbsPct,
    fatPct,
  };
}

/**
 * Maps catalog categories to local custom SVG icon paths.
 */
export function mapCategoryIcon(category: string): string {
  const lower = String(category || '').toLowerCase();
  if (lower.includes('dairy') || lower.includes('milk') || lower.includes('yogurt')) {
    return '/images/icons/dairy.svg';
  }
  if (lower.includes('grain') || lower.includes('oat') || lower.includes('cereal') || lower.includes('breakfast')) {
    return '/images/icons/grains.svg';
  }
  if (lower.includes('bakery') || lower.includes('bread')) {
    return '/images/icons/bakery.svg';
  }
  if (lower.includes('beverage') || lower.includes('drink') || lower.includes('juice') || lower.includes('tea')) {
    return '/images/icons/beverages.svg';
  }
  if (lower.includes('snack') || lower.includes('confection') || lower.includes('sweet')) {
    return '/images/icons/snacks.svg';
  }
  if (lower.includes('allergen')) {
    return '/images/icons/allergens.svg';
  }
  return '/images/icons/additives.svg';
}
