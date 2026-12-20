import { describe, expect, it } from 'vitest';
import { appendEntry, entryLine, lineKind, parseEntry, typedKind } from './rapid-log';
import { dailyBody } from './daily';
import { parseTasks } from '../tasks/parse';

describe('parseEntry', () => {
  it('reads bullet journal signs', () => {
    expect(parseEntry('. Appeler le garage', 'note')).toEqual({ kind: 'task', text: 'Appeler le garage' });
    expect(parseEntry('[] Appeler', 'note')).toEqual({ kind: 'task', text: 'Appeler' });
    expect(parseEntry('o 14:30 Dentiste', 'task')).toEqual({ kind: 'event', text: '14:30 Dentiste' });
    expect(parseEntry('○ Concert', 'task')).toEqual({ kind: 'event', text: 'Concert' });
    expect(parseEntry('- Une idée', 'task')).toEqual({ kind: 'note', text: 'Une idée' });
  });
  it('keeps the chosen kind without a sign', () => {
    expect(parseEntry('  Organiser   le voyage ', 'event')).toEqual({ kind: 'event', text: 'Organiser le voyage' });
    expect(parseEntry('octobre', 'note').kind).toBe('note');
    expect(typedKind('Bonjour')).toBeUndefined();
    expect(typedKind('o ')).toBe('event');
  });
});

describe('entryLine', () => {
  it('writes readable Markdown, tasks dated with the note day', () => {
    expect(entryLine('task', 'Appeler', '2026-12-20')).toBe('- [ ] Appeler @20-12-2026');
    expect(entryLine('task', 'Appeler @22-12-2026', '2026-12-20')).toBe('- [ ] Appeler @22-12-2026');
    expect(entryLine('event', '14:30 Dentiste', '2026-12-20')).toBe('- ○ 14:30 Dentiste');
    expect(entryLine('note', 'Une idée', '2026-12-20')).toBe('- Une idée');
  });
  it('only tasks become tasks', () => {
    const md = ['- [ ] Appeler @20-12-2026', '- ○ Dentiste', '- Une idée'].join('\n');
    expect(parseTasks('n', 'n', md).map((t) => t.text)).toEqual(['Appeler']);
    expect(md.split('\n').map(lineKind)).toEqual(['task', 'event', 'note']);
    expect(lineKind('## Journal')).toBeUndefined();
  });
});

describe('appendEntry', () => {
  it('fills the empty Journal section of a new daily note', () => {
    const md = appendEntry(dailyBody('2026-12-20', 'perso'), '- ○ Dentiste');
    expect(md).toContain('## Journal\n\n- ○ Dentiste\n\n## Bilan');
    const next = appendEntry(md, '- Une idée');
    expect(next).toContain('## Journal\n\n- ○ Dentiste\n- Une idée\n\n## Bilan');
  });
  it('appends after the last line of the section, in the same list', () => {
    const md = '# Jour\n\n## Notes\n\n- Une idée, un moment\n\n## Bilan\n\nBien.\n';
    expect(appendEntry(md, '- [ ] Appeler @20-12-2026')).toBe(
      '# Jour\n\n## Notes\n\n- Une idée, un moment\n- [ ] Appeler @20-12-2026\n\n## Bilan\n\nBien.\n',
    );
  });
  it('replaces an empty bullet and leaves a blank line after a paragraph', () => {
    expect(appendEntry('## Journal\n\n- \n', '- Idée')).toBe('## Journal\n\n- Idée\n');
    expect(appendEntry('## Journal\n\nUn texte.\n', '- Idée')).toBe('## Journal\n\nUn texte.\n\n- Idée\n');
  });
  it('keeps sub-headings inside the section', () => {
    expect(appendEntry('## Journal\n\n### Matin\n\n- a\n\n## Bilan\n', '- b')).toBe('## Journal\n\n### Matin\n\n- a\n- b\n\n## Bilan\n');
  });
  it('adds a Journal section when there is none', () => {
    expect(appendEntry('---\nmodele: journal\n---\n## Priorités\n\n- [ ] a\n\n## Bilan\n', '- b')).toBe(
      '---\nmodele: journal\n---\n## Priorités\n\n- [ ] a\n\n## Journal\n\n- b\n\n## Bilan\n',
    );
    expect(appendEntry('Texte', '- b')).toBe('Texte\n\n## Journal\n\n- b\n');
    expect(appendEntry('---\nmodele: journal\n---\n', '- b')).toBe('---\nmodele: journal\n---\n## Journal\n\n- b\n');
  });
});
