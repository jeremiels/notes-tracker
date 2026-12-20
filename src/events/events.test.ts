import { describe, expect, it } from 'vitest';
import { ATTENDED, TICKET, WISH, byMonth, eventNote, needsAnswer, parseEvent, safeLink, splitEvents } from './events';
import { setProp } from '../notes/frontmatter';
import { templateById } from '../notes/templates';

const md = (date: string, extra: Partial<Parameters<typeof eventNote>[0]> = {}) =>
  eventNote({ type: 'Concert', date, end: '', place: 'Zénith', status: WISH, link: '', ...extra });
const ev = (name: string, date: string, extra = {}) => parseEvent(name, `${name}.md`, md(date, extra))!;

describe('events', () => {
  it('reads an event note, round trip', () => {
    const e = ev('Fontaines', '2027-03-14', { end: '2027-03-16', status: TICKET, link: 'https://x.fr/billets' });
    expect(e).toMatchObject({
      type: 'Concert',
      date: '2027-03-14',
      end: '2027-03-16',
      place: 'Zénith',
      status: TICKET,
      link: 'https://x.fr/billets',
    });
  });

  it('ignores other notes and keeps the status after an edit', () => {
    expect(parseEvent('n', 'n.md', '# Hello')).toBeUndefined();
    const changed = setProp(md('2027-01-01'), 'statut', ATTENDED);
    expect(parseEvent('n', 'n.md', changed)!.status).toBe(ATTENDED);
    expect(changed).toContain('## Souvenirs');
  });

  it('the template makes an event', () => {
    const t = templateById('evenement')!;
    expect(parseEvent('n', 'n.md', t.body(new Date(2026, 11, 19)))!.date).toBe('2026-12-19');
  });

  it('splits upcoming (soonest first, undated last) and past (latest first)', () => {
    const today = '2026-12-19';
    const fest = ev('Fest', '2026-12-18', { end: '2026-12-20' });
    const { upcoming, past } = splitEvents(
      [ev('A', '2027-02-01'), ev('Old', '2026-11-01'), ev('Nodate', ''), fest, ev('Older', '2026-01-01')],
      today,
    );
    expect(upcoming.map((e) => e.noteId)).toEqual(['Fest', 'A', 'Nodate']);
    expect(past.map((e) => e.noteId)).toEqual(['Old', 'Older']);
    expect(byMonth(upcoming).map(([m]) => m)).toEqual(['2026-12', '2027-02', '']);
  });

  it('asks about past events still planned', () => {
    expect(needsAnswer(ev('a', '2026-12-01', { status: TICKET }), '2026-12-19')).toBe(true);
    expect(needsAnswer(ev('a', '2026-12-01', { status: ATTENDED }), '2026-12-19')).toBe(false);
    expect(needsAnswer(ev('a', '2026-12-30'), '2026-12-19')).toBe(false);
  });

  it('only links http(s)', () => {
    expect(safeLink('javascript:alert(1)')).toBe('');
    expect(safeLink('https://ok.fr')).toBe('https://ok.fr');
  });
});
