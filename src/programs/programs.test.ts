import { describe, expect, it } from 'vitest';
import { count, momentOf, parseProgram, pastedTitle, programBody, shownWeek, stepLines, weekCount } from './programs';

const NOTE = `---
modele: programme
debut: 2026-12-22
fin: 2027-03-12
objectif: Donner un talk de 35 minutes
---
## Phase 1 · Fondations

Installer la routine, mesurer ton point de départ.

### Semaine 1 (allégée)

- [ ] Regarder « How to Speak »
- [x] Vidéo point zéro

### Semaine 2

- [ ] Lire Lara Hogan

## Phase 2 · Exposition

### Semaine 3

- [ ] Présenter en réunion @14-01-2027

## Checklists

- [ ] Slides en PDF
`;

describe('parseProgram', () => {
  const p = parseProgram('p', 'Prise de parole', NOTE)!;

  it('reads phases, weeks and their steps', () => {
    expect(p.phases).toEqual([{ name: 'Fondations', goal: 'Installer la routine, mesurer ton point de départ.' }, { name: 'Exposition' }]);
    expect(p.weeks.map((w) => [w.n, w.label, w.phase, w.items.map((t) => t.text)])).toEqual([
      [1, 'allégée', 0, ['Regarder « How to Speak »', 'Vidéo point zéro']],
      [2, '', 0, ['Lire Lara Hogan']],
      [3, '', 1, ['Présenter en réunion']],
    ]);
    expect(p.goal).toBe('Donner un talk de 35 minutes');
    expect(weekCount(p)).toBe(3);
  });

  it('dates each week from the start day', () => {
    expect(p.weeks.map((w) => [w.start, w.end])).toEqual([
      ['2026-12-22', '2026-12-28'],
      ['2026-12-29', '2027-01-04'],
      ['2027-01-05', '2027-01-11'],
    ]);
    expect(p.end).toBe('2027-03-12');
  });

  it('leaves the checklists after the phases out of the weeks', () => {
    expect(count(p.weeks)).toEqual({ done: 1, total: 4 });
  });

  it('is undefined for another note', () => {
    expect(parseProgram('n', 'Note', '# Semaine 1\n- [ ] x')).toBeUndefined();
  });

  it('reads a plan pasted from a document: bold week lines, dates in words', () => {
    const md = `---\nmodele: programme\ndebut: 22-12-2026\n---\n### Phase 1 — Fondations\n\n**S1 · 22–28 déc (allégée)**\n\n- [ ] A\n\n**S2 · 29 déc – 4 janv**\n\n- [ ] B\n- [ ] C\n\n### Phase 2 — Exposition\n\n**S3 · 5–11 janv**\n\n- [ ] D\n`;
    const q = parseProgram('q', 'Q', md)!;
    expect(q.start).toBe('2026-12-22');
    expect(q.phases.map((x) => x.name)).toEqual(['Fondations', 'Exposition']);
    expect(q.weeks.map((w) => [w.n, w.label, w.phase, w.items.length])).toEqual([
      [1, 'allégée', 0, 1],
      [2, '', 0, 2],
      [3, '', 1, 1],
    ]);
    expect(q.end).toBe('2027-01-11');
  });
});

describe('where today falls', () => {
  const p = parseProgram('p', 'P', NOTE)!;
  it('counts the days before the start and shows week 1', () => {
    expect(momentOf(p, '2026-12-20')).toMatchObject({ state: 'before', days: 2 });
    expect(shownWeek(p, '2026-12-20')?.n).toBe(1);
  });
  it('finds the current week', () => {
    expect(shownWeek(p, '2026-12-22')?.n).toBe(1);
    expect(shownWeek(p, '2026-12-28')?.n).toBe(1);
    expect(shownWeek(p, '2026-12-29')?.n).toBe(2);
    expect(shownWeek(p, '2027-01-06')?.n).toBe(3);
  });
  it('is over after the end', () => {
    expect(momentOf(p, '2027-03-13')).toEqual({ state: 'after' });
  });
});

describe('stepLines', () => {
  it('keeps undated checkboxes of a programme out of the tasks, dated ones in', () => {
    const lines = NOTE.split('\n');
    const steps = [...stepLines(NOTE)].map((n) => lines[n]);
    expect(steps).toContain('- [ ] Slides en PDF');
    expect(steps).not.toContain('- [ ] Présenter en réunion @14-01-2027');
  });
  it('is empty for another note', () => {
    expect(stepLines('- [ ] x').size).toBe(0);
  });
});

describe('programBody', () => {
  it('makes a skeleton of weeks', () => {
    const md = programBody({ start: '2026-12-22', weeks: 2 });
    const p = parseProgram('n', 'N', md)!;
    expect(p.weeks.map((w) => w.n)).toEqual([1, 2]);
    expect(p.phases).toHaveLength(1);
  });
  it('keeps a pasted plan, drops its title, adds the properties', () => {
    const md = programBody({ start: '2026-12-22', goal: 'Parler', pasted: '# Mon plan\n\n## Semaine 1\n\n- [ ] A\n' });
    expect(md).toBe('---\nmodele: programme\ndebut: 2026-12-22\nobjectif: Parler\n---\n## Semaine 1\n\n- [ ] A\n');
    expect(pastedTitle('# Mon plan\n\n## Semaine 1')).toBe('Mon plan');
  });
  it('keeps the start, end and goal written in a pasted file', () => {
    const md = programBody({
      start: '2026-12-21',
      goal: '',
      pasted: '---\nmodele: programme\ndebut: 2026-12-22\nfin: 2027-03-12\nobjectif: Parler\n---\n## Semaine 1\n',
    });
    expect(md).toBe('---\nmodele: programme\ndebut: 2026-12-22\nobjectif: Parler\nfin: 2027-03-12\n---\n## Semaine 1\n');
  });
});
