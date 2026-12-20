import { assert, expect, test } from 'vitest';
import { Encoder, Profile } from '@garmin/fitsdk';
import { describe, parseFit, valueFor } from './fit';

/** Builds a minimal activity FIT file like the Suunto app exports. */
export function sampleFit(): ArrayBuffer {
  const start = new Date('2026-12-18T07:30:00Z');
  const e = new Encoder();
  // The SDK's Mesg type is loose at runtime but narrow in its typings.
  const m = (o: object) => o as Parameters<Encoder['onMesg']>[1];
  e.onMesg(Profile.MesgNum.FILE_ID, m({ type: 'activity', manufacturer: 'suunto', product: 0, timeCreated: start, serialNumber: 1234 }));
  e.onMesg(
    Profile.MesgNum.SESSION,
    m({
      timestamp: new Date(start.getTime() + 1800_000),
      startTime: start,
      sport: 'running',
      totalDistance: 5230,
      totalTimerTime: 1690,
      totalElapsedTime: 1800,
      totalAscent: 42,
      totalCalories: 410,
      avgHeartRate: 152,
    }),
  );
  const bytes = e.close();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

test('parse a FIT activity', async () => {
  const [a] = await parseFit(sampleFit());
  assert.equal(a.sport, 'running');
  assert.equal(a.distanceKm, 5.23);
  assert.closeTo(a.durationMin!, 28.17, 0.01);
  assert.equal(describe(a), 'Course · 5,23 km · 28 min · D+ 42 m · FC 152');
  assert.equal(valueFor(a, 'km'), 5.23);
  assert.equal(valueFor(a, 'min'), 28);
  assert.equal(valueFor(a, 'kcal'), 410);
  assert.equal(valueFor(a, 'D+'), 42);
  assert.equal(valueFor(a, 'séances'), 1);
  assert.equal(valueFor(a, 'reps'), undefined);
});

test('reject non-FIT files', async () => {
  await expect(parseFit(new TextEncoder().encode('hello world, not fit').buffer as ArrayBuffer)).rejects.toThrow(/FIT/);
});
