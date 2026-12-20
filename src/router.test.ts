import { describe, expect, it } from 'vitest';
import { isAppPath, parseRoute, routePath, type Route } from './router';

const parse = (path: string) => parseRoute(new URL(path, 'https://notes.example'));

describe('routes', () => {
  const cases: [Route, string][] = [
    [{ kind: 'page', page: 'home' }, '/'],
    [{ kind: 'page', page: 'capture' }, '/inbox'],
    [{ kind: 'page', page: 'upcoming', space: 'pro' }, '/taches/a-venir?espace=pro'],
    [{ kind: 'page', page: 'review' }, '/taches/en-retard'],
    [{ kind: 'page', page: 'settings' }, '/reglages'],
    [{ kind: 'tasks' }, '/taches'],
    [{ kind: 'journal', space: 'pro' }, '/journal?espace=pro'],
    [{ kind: 'day', day: '2026-12-20' }, '/journal/20-12-2026'],
    [{ kind: 'month', month: '2026-12', space: 'pro' }, '/journal/mois/12-2026?espace=pro'],
    [{ kind: 'note', folder: '', name: 'Courses' }, '/notes/Courses'],
    [{ kind: 'note', folder: 'Projets/Client A', name: 'Plan v1.2 & suite' }, '/notes/Projets/Client+A/Plan+v1.2+%26+suite'],
    [{ kind: 'note', folder: '', name: 'C++ / notes ?' }, '/notes/C%2B%2B+%2F+notes+%3F'],
  ];

  it.each(cases)('%o ↔ %s', (route, path) => {
    expect(routePath(route)).toBe(path);
    expect(parse(path)).toEqual(route);
  });

  it('reads `espace=perso` as perso, and no parameter as undefined', () => {
    expect(parse('/habitudes?espace=perso')).toEqual({ kind: 'page', page: 'habits', space: 'perso' });
    expect(parse('/habitudes')).toEqual({ kind: 'page', page: 'habits', space: undefined });
  });

  it('accepts a trailing slash and %20', () => {
    expect(parse('/taches/aujourdhui/')).toEqual({ kind: 'page', page: 'today', space: undefined });
    expect(parse('/notes/Mon%20projet')).toEqual({ kind: 'note', folder: '', name: 'Mon projet' });
  });

  it('refuses unknown paths and impossible dates', () => {
    expect(parse('/nimporte')).toBeUndefined();
    expect(parse('/journal/31-02-2026')).toBeUndefined();
    expect(parse('/journal/mois/13-2026')).toBeUndefined();
    expect(parse('/notes/')).toBeUndefined();
    expect(parse('/notes/%E0%A4%A')).toBeUndefined();
  });

  it('leaves the API, the share target and files to the server', () => {
    expect(isAppPath('/api/preview')).toBe(false);
    expect(isAppPath('/share-target')).toBe(false);
    expect(isAppPath('/icon.svg')).toBe(false);
    expect(isAppPath('/notes/Plan v1.2')).toBe(true);
    expect(isAppPath('/taches/a-venir')).toBe(true);
  });
});
