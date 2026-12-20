import { isoDay } from '../tasks/parse';

/**
 * Summary of one activity from a FIT file (the format the Suunto app exports).
 * Parsed fully in the browser; nothing is uploaded.
 */
export interface Activity {
  sport: string; // raw FIT sport, e.g. "running"
  date: string; // local YYYY-MM-DD
  start: Date;
  distanceKm?: number;
  durationMin?: number; // moving (timer) time
  ascentM?: number;
  calories?: number;
  avgHr?: number;
}

interface SessionMesg {
  sport?: string;
  subSport?: string;
  startTime?: Date;
  totalDistance?: number; // m
  totalTimerTime?: number; // s
  totalElapsedTime?: number; // s
  totalAscent?: number; // m
  totalCalories?: number;
  avgHeartRate?: number;
}

/** Reads a FIT file. The Garmin SDK (a third of the app's size) loads on the first import only. */
export async function parseFit(bytes: ArrayBuffer): Promise<Activity[]> {
  const { Decoder, Stream } = await import('@garmin/fitsdk');
  const decoder = new Decoder(Stream.fromArrayBuffer(bytes));
  if (!decoder.isFIT()) throw new Error("Ce fichier n'est pas un fichier FIT");
  const { messages, errors } = decoder.read();
  const sessions = (messages.sessionMesgs ?? []) as SessionMesg[];
  if (!sessions.length) throw new Error(errors[0]?.message ?? 'Aucune activité dans ce fichier');
  return sessions.map((s) => {
    const start = s.startTime ?? new Date();
    const time = s.totalTimerTime ?? s.totalElapsedTime;
    return {
      sport: s.sport ?? 'generic',
      date: isoDay(start),
      start,
      distanceKm: s.totalDistance ? s.totalDistance / 1000 : undefined,
      durationMin: time ? time / 60 : undefined,
      ascentM: s.totalAscent || undefined,
      calories: s.totalCalories || undefined,
      avgHr: s.avgHeartRate || undefined,
    };
  });
}

const SPORTS: Record<string, string> = {
  running: 'Course',
  trail_running: 'Trail',
  cycling: 'Vélo',
  e_biking: 'Vélo électrique',
  swimming: 'Natation',
  walking: 'Marche',
  hiking: 'Randonnée',
  training: 'Entraînement',
  fitness_equipment: 'Salle',
  rowing: 'Aviron',
  cross_country_skiing: 'Ski de fond',
  alpine_skiing: 'Ski',
  mountaineering: 'Alpinisme',
  generic: 'Activité',
};
export const sportLabel = (sport: string) => SPORTS[sport] ?? sport.replace(/_/g, ' ');

const n = (v: number, digits = 1) => v.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const hm = (min: number) => {
  const h = Math.floor(min / 60),
    m = Math.round(min % 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
};

/** One-line description, used as the tracker entry comment. */
export function describe(a: Activity): string {
  return [
    sportLabel(a.sport),
    a.distanceKm && `${n(a.distanceKm, 2)} km`,
    a.durationMin && hm(a.durationMin),
    a.ascentM && `D+ ${Math.round(a.ascentM)} m`,
    a.avgHr && `FC ${Math.round(a.avgHr)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Value to log in a tracker, from its unit (km, min, h, kcal, m / D+).
 * Returns undefined when the activity lacks that measure.
 */
export function valueFor(a: Activity, unit: string): number | undefined {
  const u = unit.trim().toLowerCase();
  const round = (v: number | undefined, d = 2) => (v === undefined ? undefined : Math.round(v * 10 ** d) / 10 ** d);
  if (/^(km|kilom)/.test(u)) return round(a.distanceKm);
  if (/^(min|minutes?)$/.test(u)) return round(a.durationMin, 0);
  if (/^(h|heures?|hours?)$/.test(u)) return round(a.durationMin && a.durationMin / 60);
  if (/^(kcal|cal|calories?)$/.test(u)) return round(a.calories, 0);
  if (/^(m|d\+|dénivelé|denivele)$/.test(u)) return round(a.ascentM, 0);
  if (/^(séances?|seances?|sessions?|fois)$/.test(u)) return 1;
  return undefined;
}
