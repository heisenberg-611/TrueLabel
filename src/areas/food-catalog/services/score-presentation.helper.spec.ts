import {
  buildDietRingViewModel,
  buildScoreMeterViewModel,
  mapCategoryIcon,
} from './score-presentation.helper';

describe('score-presentation.helper', () => {
  describe('buildScoreMeterViewModel', () => {
    it('maps verified clean scores (80-100) to tier 5', () => {
      const vm = buildScoreMeterViewModel(92, 'active');
      expect(vm.tierIndex).toBe(5);
      expect(vm.tierClass).toBe('v5');
      expect(vm.label).toBe('Verified clean');
      expect(vm.score).toBe(92);
    });

    it('maps boundary values 79, 69, 59, 35, 0 accurately', () => {
      expect(buildScoreMeterViewModel(79).tierIndex).toBe(4);
      expect(buildScoreMeterViewModel(69).tierIndex).toBe(3);
      expect(buildScoreMeterViewModel(59).tierIndex).toBe(2);
      expect(buildScoreMeterViewModel(35).tierIndex).toBe(1);
      expect(buildScoreMeterViewModel(0).tierIndex).toBe(1);
    });

    it('forces tier 1 Banned when status is banned regardless of raw score', () => {
      const vm = buildScoreMeterViewModel(88, 'banned');
      expect(vm.tierIndex).toBe(1);
      expect(vm.tierClass).toBe('v1');
      expect(vm.label).toBe('Banned');
    });

    it('clamps out-of-bounds scores to [0, 100]', () => {
      expect(buildScoreMeterViewModel(140).score).toBe(100);
      expect(buildScoreMeterViewModel(-20).score).toBe(0);
    });
  });

  describe('buildDietRingViewModel', () => {
    it('computes SVG dasharray and macro splits summing to 100', () => {
      const vm = buildDietRingViewModel(50, 150, 200, 60);
      expect(vm.adherencePct).toBe(50);
      expect(vm.proteinPct + vm.carbsPct + vm.fatPct).toBe(100);
      expect(vm.ringDashArray).toContain(' ');
    });

    it('falls back safely when macros are zero or missing', () => {
      const vm = buildDietRingViewModel(120, 0, 0, 0);
      expect(vm.adherencePct).toBe(100);
      expect(vm.proteinPct).toBe(30);
    });
  });

  describe('mapCategoryIcon', () => {
    it('maps known food categories to custom SVG paths', () => {
      expect(mapCategoryIcon('Dairy & Plant Milks')).toBe('/images/icons/dairy.svg');
      expect(mapCategoryIcon('Beverages')).toBe('/images/icons/beverages.svg');
      expect(mapCategoryIcon('Bakery & Bread')).toBe('/images/icons/bakery.svg');
      expect(mapCategoryIcon('Cereals & Breakfast')).toBe('/images/icons/grains.svg');
      expect(mapCategoryIcon('Grains & Bakery')).toBe('/images/icons/grains.svg');
      expect(mapCategoryIcon('Snacks')).toBe('/images/icons/snacks.svg');
      expect(mapCategoryIcon('Condiments')).toBe('/images/icons/additives.svg');
    });
  });
});
