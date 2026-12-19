import { describe, expect, it } from 'vitest';
import { TaskIndex } from './task-index';

const meta = (id: string) => ({ id, name: `${id}.md`, modified: '2026-12-19T10:00:00Z' });

describe('TaskIndex and sport trackers', () => {
  const index = new TaskIndex();
  index.set(meta('Vélo'), 'suivi:: km\n#sport\n\n- 2026-12-18 32 sortie vélo\n');
  index.set(meta('Journal'), 'Une sortie vélo ce matin #sport\n');

  it('knows which notes are trackers', () => {
    expect(index.isTracker('Vélo')).toBe(true);
    expect(index.isTracker('Journal')).toBe(false);
    expect(index.trackers.map((t) => t.noteId)).toEqual(['Vélo']);
  });

  it('leaves trackers out of search, tags and word count', () => {
    expect(index.search('vélo').map((h) => h.id)).toEqual(['Journal']);
    expect(index.tagCounts).toEqual([expect.objectContaining({ key: 'sport', count: 1 })]);
    expect(index.words).toBe(6);
  });
});
