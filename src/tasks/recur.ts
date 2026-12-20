/**
 * Recurrence rules written after 🔁, in French or in the English of the Obsidian Tasks plugin:
 *
 *   🔁 tous les jours        🔁 every day
 *   🔁 tous les 3 jours      🔁 every 3 days
 *   🔁 chaque semaine        🔁 every week
 *   🔁 tous les lundis       🔁 every monday / every week on monday
 *   🔁 lundi et jeudi        🔁 every monday, thursday
 *   🔁 en semaine            🔁 every weekday
 *   🔁 tous les 2 mois       🔁 every 2 months
 *   🔁 chaque année          🔁 every year
 */
export type Rule = { unit: 'day' | 'week' | 'month' | 'year'; every: number } | { unit: 'weekdays'; days: number[] }; // 0 = Sunday … 6 = Saturday

const DAYS: [RegExp, number][] = [
  [/\b(dimanches?|sundays?)\b/, 0],
  [/\b(lundis?|mondays?)\b/, 1],
  [/\b(mardis?|tuesdays?)\b/, 2],
  [/\b(mercredis?|wednesdays?)\b/, 3],
  [/\b(jeudis?|thursdays?)\b/, 4],
  [/\b(vendredis?|fridays?)\b/, 5],
  [/\b(samedis?|saturdays?)\b/, 6],
];

const UNITS: [RegExp, 'day' | 'week' | 'month' | 'year'][] = [
  [/\b(jours?|days?|quotidien(ne)?|daily)\b/, 'day'],
  [/\b(semaines?|weeks?|hebdo(madaire)?|weekly)\b/, 'week'],
  [/\b(mois|months?|mensuel(le)?|monthly)\b/, 'month'],
  [/\b(ans?|annees?|years?|annuel(le)?|yearly)\b/, 'year'],
];

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Reads a rule, or undefined if it isn't understood. */
export function parseRule(text: string): Rule | undefined {
  const s = norm(text);
  if (/\b(en semaine|jours ouvres|weekdays?|ouvrables?)\b/.test(s)) return { unit: 'weekdays', days: [1, 2, 3, 4, 5] };
  const days = DAYS.filter(([re]) => re.test(s)).map(([, d]) => d);
  if (days.length) return { unit: 'weekdays', days };
  const unit = UNITS.find(([re]) => re.test(s))?.[1];
  if (!unit) return undefined;
  const n = Number(/\b(\d+)\b/.exec(s)?.[1] ?? 1);
  return n >= 1 ? { unit, every: n } : undefined;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (s: string) => new Date(`${s}T12:00:00`);

/** The occurrence after `from` (YYYY-MM-DD). Months keep the day, clamped to the month's end (31 → 28/30). */
export function nextDate(rule: Rule, from: string): string {
  const d = day(from);
  if (rule.unit === 'weekdays') {
    do d.setDate(d.getDate() + 1);
    while (!rule.days.includes(d.getDay()));
    return iso(d);
  }
  if (rule.unit === 'day') d.setDate(d.getDate() + rule.every);
  else if (rule.unit === 'week') d.setDate(d.getDate() + 7 * rule.every);
  else {
    const months = rule.unit === 'month' ? rule.every : 12 * rule.every;
    const want = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(want, last));
  }
  return iso(d);
}

/**
 * The next due date when a task is checked: after its own date, and never in the past,
 * so a task done late doesn't come back already overdue.
 */
export function nextDue(rule: Rule, date: string | undefined, today: string): string {
  let next = nextDate(rule, date ?? today);
  while (next < today) next = nextDate(rule, next);
  return next;
}

/** A short French label for the task lists: "chaque lundi", "tous les 2 jours". */
export function ruleLabel(rule: Rule): string {
  if (rule.unit === 'weekdays') {
    if (rule.days.join() === '1,2,3,4,5') return 'en semaine';
    const names = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
    return rule.days.length === 1
      ? `chaque ${['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][rule.days[0]]}`
      : rule.days.map((d) => names[d]).join(' ');
  }
  const one = { day: 'chaque jour', week: 'chaque semaine', month: 'chaque mois', year: 'chaque année' }[rule.unit];
  const many = { day: 'jours', week: 'semaines', month: 'mois', year: 'ans' }[rule.unit];
  return rule.every === 1 ? one : `tous les ${rule.every} ${many}`;
}
