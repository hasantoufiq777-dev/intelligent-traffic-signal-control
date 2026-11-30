import { describe, expect, it } from 'vitest';
import { joinFigure, splitFigure } from './countup.js';

describe('splitFigure', () => {
  it('finds the number and keeps the unit and decimals', () => {
    expect(splitFigure('47 km/h')).toMatchObject({ before: '', value: 47, digits: 0, after: ' km/h' });
    expect(splitFigure('0.0 s')).toMatchObject({ value: 0, digits: 1, after: ' s' });
    expect(splitFigure('1,934/h')).toMatchObject({ value: 1934, grouped: true, after: '/h' });
    expect(splitFigure('Light')).toBeNull();
    expect(splitFigure('–')).toBeNull();
  });

  it('writes an in-between value in the same format', () => {
    expect(joinFigure(splitFigure('0.0 s'), 3.456)).toBe('3.5 s');
    expect(joinFigure(splitFigure('47 km/h'), 12.6)).toBe('13 km/h');
    expect(joinFigure(splitFigure('1,934/h'), 2001.2)).toBe('2,001/h');
  });
});
