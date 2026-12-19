import { describe, expect, it } from 'vitest';
import { distanceSummary, distanceTrackers, excerpt, goalProgress, heatmap, periods, relativeTime, totalsByDay, weekStart, wordCount } from './stats';
import type { Tracker } from '../sport/tracker';

const run: Tracker = {
  noteId: 'r', noteName: 'Course.md', unit: 'km',
  entries: [
    { date: '2026-12-19', value: 8, comment: '' }, // Saturday
    { date: '2026-12-18', value: 5, comment: '' },
    { date: '2026-12-14', value: 10, comment: '' }, // Monday
    { date: '2026-12-12', value: 12, comment: '' }, // last Saturday
    { date: '2026-12-13', value: 7, comment: '' }, // last Sunday: after "same weekday"
    { date: '2025-12-31', value: 99, comment: '' },
  ],
};
const bike: Tracker = { noteId: 'b', noteName: 'Vélo.md', unit: 'Kilomètres', entries: [{ date: '2026-12-16', value: 30, comment: '' }] };
const reps: Tracker = { noteId: 'p', noteName: 'Pompes.md', unit: 'reps', entries: [{ date: '2026-12-19', value: 100, comment: '' }] };

describe('home stats', () => {
  it('finds distance trackers by unit', () => {
    expect(distanceTrackers([run, bike, reps]).map((t) => t.noteId)).toEqual(['r', 'b']);
  });

  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-19')).toBe('2026-12-14');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
  });

  it('sums week, month, year, sports and streak', () => {
    const s = distanceSummary([run, bike], '2026-12-19', 4);
    expect(s.week).toBe(53);
    expect(s.lastWeekSoFar).toBe(12);
    expect(s.month).toBe(72);
    expect(s.year).toBe(72);
    expect(s.weeks.map((w) => w.total)).toEqual([0, 0, 19, 53]);
    expect(s.bySport.map((x) => [x.name, x.total])).toEqual([['Vélo.md', 30], ['Course.md', 23]]);
    expect(s.streak).toBe(2);
    expect(s.activeDays30).toBe(6);
  });

  it('lays out a heatmap with future days empty', () => {
    const grid = heatmap(totalsByDay([run]), '2026-12-19', 2);
    expect(grid[0][0]).toEqual({ date: '2026-12-07', total: 0 });
    expect(grid[1][5]).toEqual({ date: '2026-12-19', total: 8 });
    expect(grid[1][6]).toBeNull();
  });

  it('extracts a plain excerpt', () => {
    expect(excerpt('---\nicon: 📝\n---\n# Titre\n\nsuivi:: km\n- [ ] Faire **ça** avec [[Anna|elle]]')).toBe('Titre');
    expect(excerpt('\n\n> [!note] Un *rappel* [lien](http://x)')).toBe('Un rappel lien');
    expect(excerpt('')).toBe('');
    expect(excerpt('suivi:: km\n\n- 2026-12-19 8,4 Suunto')).toBe('');
  });

  it('counts words outside front matter', () => {
    expect(wordCount("---\na: b\n---\nL'été, 3 km aujourd’hui !")).toBe(4);
  });

  it('formats relative times in French', () => {
    const now = new Date('2026-12-19T10:00:00');
    expect(relativeTime('2026-12-19T09:58:00', now)).toBe('il y a 2 min');
    expect(relativeTime('2026-12-19T06:00:00', now)).toBe('il y a 4 h');
    expect(relativeTime('2026-12-18T22:00:00', now)).toBe('hier');
    expect(relativeTime('2026-12-15T10:00:00', now)).toBe('il y a 4 j');
  });
});

describe('distance goals', () => {
  it('finds month and year bounds', () => {
    expect(periods('2027-02-10')).toEqual({ month: { from: '2027-02-01', to: '2027-02-28' }, year: { from: '2027-01-01', to: '2027-12-31' } });
  });
  it('measures pace against a steady line', () => {
    const totals = new Map([['2026-12-01', 20], ['2026-12-05', 10], ['2026-11-30', 99]]);
    const g = goalProgress(totals, 155, '2026-12-01', '2026-12-31', '2026-12-10');
    expect(g.done).toBe(30);
    expect(g.expected).toBeCloseTo(50); // 10 of 31 days
    expect(g.ahead).toBeCloseTo(-20);
    expect(g.perDay).toBeCloseTo(125 / 22); // 22 days left, today included
    expect(g.projection).toBeCloseTo(93);
  });
  it('needs nothing more once reached', () => {
    expect(goalProgress(new Map([['2026-12-02', 60]]), 50, '2026-12-01', '2026-12-31', '2026-12-03').perDay).toBe(0);
  });
});
