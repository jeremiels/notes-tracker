import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { preferredSource, sourceLabel, stepSources, unzip } from './health-connect';
import { mergeDaily, parseTracker } from './tracker';

const paris = 3600;
const at = (iso: string) => Date.parse(iso);

describe('Health Connect steps', () => {
  it('sums per app and local day', () => {
    const sources = stepSources([
      { start: at('2026-12-18T22:30:00Z'), offset: paris, count: 500, pkg: 'com.stt.android.suunto', app: 'Suunto' }, // 23:30 local
      { start: at('2026-12-18T23:30:00Z'), offset: paris, count: 300, pkg: 'com.stt.android.suunto', app: 'Suunto' }, // 00:30 the 19th
      { start: at('2026-12-19T10:00:00Z'), offset: paris, count: 4000, pkg: 'com.stt.android.suunto', app: 'Suunto' },
      { start: at('2026-12-19T10:00:00Z'), offset: paris, count: 9000, pkg: 'android', app: '' },
    ]);
    expect(sources.map((s) => [s.label, s.total])).toEqual([
      ['Téléphone', 9000],
      ['Suunto', 4800],
    ]);
    expect([...sources[1].days]).toEqual([
      ['2026-12-18', 500],
      ['2026-12-19', 4300],
    ]);
    expect(preferredSource(sources)?.label).toBe('Suunto');
  });

  it('names known apps', () => {
    expect(sourceLabel('com.google.android.apps.fitness')).toBe('Google Fit');
    expect(sourceLabel('org.example.pedometer', 'Podomètre')).toBe('Podomètre');
  });

  it('extracts a deflated entry from a zip', async () => {
    const name = new TextEncoder().encode('health_connect_export.db');
    const content = new TextEncoder().encode('SQLite format 3\0 données');
    const data = deflateRawSync(content);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, content.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, content.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, 0, true);
    central.set(name, 46);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(10, 1, true);
    ev.setUint32(12, central.length, true);
    ev.setUint32(16, local.length + data.length, true);
    const zip = new Blob([local, data, central, end]);
    const out = await unzip(await zip.arrayBuffer(), (n) => n.endsWith('.db'));
    expect(new TextDecoder().decode(out)).toBe('SQLite format 3\0 données');
  });
});

describe('merging imported days', () => {
  it('replaces earlier imports of the same source and keeps manual entries', () => {
    const md =
      'suivi:: pas\nobjectif:: 10000\n\n- 2026-12-19 2000 Health Connect · Suunto\n- 2026-12-19 1500 marche du soir\n- 2026-12-18 8000 Health Connect · Suunto\n';
    const out = mergeDaily(md, [
      { date: '2026-12-19', value: 6500, comment: 'Health Connect · Suunto' },
      { date: '2026-12-20', value: 300, comment: 'Health Connect · Suunto' },
    ]);
    const t = parseTracker('p', 'Pas.md', out)!;
    expect(t.entries.map((e) => [e.date, e.value, e.comment])).toEqual([
      ['2026-12-20', 300, 'Health Connect · Suunto'],
      ['2026-12-19', 6500, 'Health Connect · Suunto'],
      ['2026-12-19', 1500, 'marche du soir'],
      ['2026-12-18', 8000, 'Health Connect · Suunto'],
    ]);
  });
});
