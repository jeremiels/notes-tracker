import { describe, expect, it } from 'vitest';
import { daysSince, isDue, reminderText, snoozeEnd, toPrune } from './auto-backup';

const now = new Date('2026-12-20T14:00:00');
const ago = (h: number) => new Date(now.getTime() - h * 3600e3).toISOString();

describe('isDue', () => {
  it('is due at once on a device that never backed up', () => {
    expect(isDue('weekly', undefined, now)).toBe(true);
    expect(isDue('daily', undefined, now)).toBe(true);
  });
  it('never when turned off', () => {
    expect(isDue('off', undefined, now)).toBe(false);
    expect(isDue('off', ago(1000), now)).toBe(false);
  });
  it('follows the frequency', () => {
    expect(isDue('weekly', ago(6 * 24), now)).toBe(false);
    expect(isDue('weekly', ago(7 * 24), now)).toBe(true);
    expect(isDue('daily', ago(12), now)).toBe(false);
    expect(isDue('daily', ago(24), now)).toBe(true);
  });
  it('allows a few minutes of slack so a daily backup does not drift', () => {
    expect(isDue('daily', ago(23.9), now)).toBe(true);
    expect(isDue('daily', ago(23), now)).toBe(false);
  });
  it('treats a broken date as due', () => {
    expect(isDue('weekly', 'n/a', now)).toBe(true);
  });
});

describe('reminder', () => {
  it('counts whole days', () => {
    expect(daysSince(ago(9 * 24 + 3), now)).toBe(9);
    expect(daysSince(undefined, now)).toBeUndefined();
  });
  it('says how long ago, without emoji', () => {
    expect(reminderText(ago(9 * 24), now)).toBe('Dernière sauvegarde il y a 9 jours.');
    expect(reminderText(ago(24), now)).toBe('Dernière sauvegarde il y a 1 jour.');
    expect(reminderText(undefined, now)).toBe('Aucune sauvegarde de tes notes sur cet appareil.');
  });
  it('« Plus tard » waits until the next morning', () => {
    const end = new Date(snoozeEnd(now));
    expect([end.getDate(), end.getHours()]).toEqual([21, 6]);
  });
});

describe('toPrune', () => {
  it('keeps the newest backups and ignores other files', () => {
    const names = ['notes-2026-12-01.zip', 'notes-2026-12-03.zip', 'notes-2026-12-02.zip', 'photo.jpg', 'notes-perso.zip'];
    expect(toPrune(names, 2)).toEqual(['notes-2026-12-01.zip']);
  });
  it('orders same-day copies by number', () => {
    const names = ['notes-2026-12-20 10.zip', 'notes-2026-12-20.zip', 'notes-2026-12-20 2.zip', 'notes-2026-12-19.zip'];
    expect(toPrune(names, 2)).toEqual(['notes-2026-12-19.zip', 'notes-2026-12-20.zip']);
  });
  it('deletes nothing under the limit', () => {
    expect(toPrune(['notes-2026-12-20.zip'], 10)).toEqual([]);
  });
});
