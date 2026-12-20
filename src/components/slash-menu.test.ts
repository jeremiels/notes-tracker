import { assert, test } from 'vitest';
import { filterItems } from './slash-menu';

test('filter slash items, accents ignored', () => {
  assert.equal(filterItems('').length, 22);
  assert.ok(filterItems('tableau').some((i) => i.label === 'Tableau'));
  assert.deepEqual(
    filterItems('titre').map((i) => i.label),
    ['Titre 1', 'Titre 2', 'Titre 3'],
  );
  assert.ok(filterItems('tache').some((i) => i.label === 'Tâche'));
  assert.ok(filterItems('numerotee').some((i) => i.label === 'Liste numérotée'));
  assert.ok(filterItems('callout').some((i) => i.label === 'Encadré'));
  assert.equal(filterItems('zzz').length, 0);
});
