import { isoDay } from './parse';

/** Quick dates offered for a task: today, tomorrow, next Monday (in a week on Sundays, when Monday is tomorrow). */
export function quickDates(today = new Date()): { label: string; date: string }[] {
  const at = (n: number) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
  const toMonday = (8 - today.getDay()) % 7 || 7;
  return [
    { label: 'Aujourd’hui', date: at(0) },
    { label: 'Demain', date: at(1) },
    ...(toMonday > 1 ? [{ label: 'Lundi', date: at(toMonday) }] : [{ label: 'Dans une semaine', date: at(7) }]),
  ];
}
