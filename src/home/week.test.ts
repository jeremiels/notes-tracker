import { describe, expect, it } from 'vitest';
import { weekAgenda } from './week';
import { parseTasks } from '../tasks/parse';
import type { Tracker } from '../sport/tracker';

describe('weekAgenda', () => {
  const tasks = [
    ...parseTasks(
      'pro',
      'Réunion.md',
      '- [ ] Envoyer le compte rendu @2026-12-16\n- [ ] Démo client @2026-12-17 11:00\n- [ ] Plus tard @2026-12-28',
    ),
    ...parseTasks('perso', 'Courses.md', '- [ ] Café en grains @2026-12-19\n- [ ] Dentiste @2026-12-16 18:30'),
  ];
  const trackers: Tracker[] = [
    { noteId: 'velo', noteName: 'Vélo.md', unit: 'km', entries: [{ date: '2026-12-18', value: 32.5, comment: '' }] },
  ];
  const week = weekAgenda('2026-12-19', tasks, trackers, (id) => (id === 'pro' ? 'pro' : 'perso'));

  it('spans Monday to Sunday around the day', () => {
    expect(week.map((d) => d.date)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
  });

  it('puts both spaces on their day, timed first, and skips other weeks', () => {
    expect(week[2].items.map((i) => [i.text, i.space])).toEqual([
      ['Dentiste', 'perso'],
      ['Envoyer le compte rendu', 'pro'],
    ]);
    expect(week[3].items[0]).toMatchObject({ text: 'Démo client', time: '11:00', space: 'pro' });
    expect(week.flatMap((d) => d.items).some((i) => i.text === 'Plus tard')).toBe(false);
  });

  it('adds sport entries as perso', () => {
    expect(week[4].items.map((i) => [i.text, i.space, !!i.task])).toEqual([['Vélo · 32,5 km', 'perso', false]]);
  });

  it('shows cultural events on each of their days', () => {
    const ev = {
      noteId: 'fest',
      noteName: 'Festival.md',
      type: 'festival',
      date: '2026-12-19',
      end: '2026-12-21',
      place: '',
      status: '',
      link: '',
    };
    const w = weekAgenda('2026-12-19', [], [], () => 'pro', [ev]);
    expect(w.filter((d) => d.items.some((i) => i.text === 'Festival')).map((d) => d.date)).toEqual(['2026-12-19', '2026-12-20']);
    expect(w[5].items[0].space).toBe('perso');
  });
});
