import { describe, expect, it } from 'vitest';
import { frDay, frListDates, isoDates, toIsoDay } from './dates';
import { parseInbox } from './inbox/inbox';
import { parseVeille } from './veille/veille';
import { parseTracker } from './sport/tracker';

describe('French dates in files', () => {
  it('converts between French and ISO days', () => {
    expect(frDay('2026-12-21')).toBe('21-12-2026');
    expect(toIsoDay('21-12-2026')).toBe('2026-12-21');
    expect(toIsoDay('1/2/2027')).toBe('2027-02-01');
    expect(toIsoDay('2026-12-21')).toBe('2026-12-21');
    expect(isoDates('du 21-12-2026 au 3.1.2027')).toBe('du 2026-12-21 au 2027-01-03');
  });

  it('rewrites the dates of data notes, not links', () => {
    expect(frListDates('veille::\n\n- 2026-12-18 https://a.fr/2026-12-18 @lu 2026-12-19\n- 2026-12-17 12 Suunto')).toBe(
      'veille::\n\n- 18-12-2026 https://a.fr/2026-12-18 @lu 19-12-2026\n- 17-12-2026 12 Suunto',
    );
  });

  it('still reads data notes written with ISO dates', () => {
    expect(parseInbox('inbox::\n\n- 2026-12-19 19:02 Idée')[0]).toEqual({ added: '2026-12-19 19:02', text: 'Idée' });
    expect(parseVeille('veille::\n\n- 2026-12-18 https://a.fr ✅ 2026-12-19')[0]).toMatchObject({
      added: '2026-12-18',
      read: '2026-12-19',
    });
    expect(parseTracker('t', 'T.md', 'suivi:: km\n\n- 2026-12-18 32 sortie')!.entries[0]).toMatchObject({ date: '2026-12-18', value: 32 });
  });
});
