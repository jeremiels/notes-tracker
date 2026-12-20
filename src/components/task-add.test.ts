import { describe, expect, it } from 'vitest';
import { whenLabel } from './task-add';

describe('whenLabel', () => {
  const sat = new Date(2026, 11, 19, 10);
  it('names the quick dates, and other days in short', () => {
    expect(whenLabel(undefined, sat)).toBe('Sans date');
    expect(whenLabel('2026-12-19', sat)).toBe('Aujourd’hui');
    expect(whenLabel('2026-12-20', sat)).toBe('Demain');
    expect(whenLabel('2026-12-21', sat)).toBe('Lundi');
    expect(whenLabel('2026-12-24', sat)).toMatch(/jeu\.? 24 déc/);
    expect(whenLabel('2027-01-04', sat)).toMatch(/2027/);
  });
});
