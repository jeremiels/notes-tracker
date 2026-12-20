import { isoDay, type Task } from './parse';

/** Open tasks dated before today, oldest first. */
export function overdueTasks(tasks: Task[], today = isoDay()): Task[] {
  const order = (t: Task) => `${t.date}${t.time ?? '99'}`;
  return tasks.filter((t) => !t.done && t.date && t.date < today).sort((a, b) => order(a).localeCompare(order(b)));
}
