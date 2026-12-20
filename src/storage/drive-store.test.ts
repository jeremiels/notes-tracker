import { afterEach, describe, expect, it, vi } from 'vitest';
import { DriveStore } from './drive-store';

const FOLDER = 'application/vnd.google-apps.folder';
interface F {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  modifiedTime: string;
  trashed?: boolean;
}

/** A tiny in-memory Drive answering the queries the store sends. */
function fakeDrive(files: F[]) {
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    calls.push(`${init.method ?? 'GET'} ${u.pathname}${u.search ? '?' + decodeURIComponent(u.search.slice(1)) : ''}`);
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const q = u.searchParams.get('q');
    if (q) {
      const live = files.filter((f) => !f.trashed);
      if (q.includes("'root' in parents"))
        return ok({ files: live.filter((f) => f.parents.includes('root') && q.includes(`name='${f.name}'`)) });
      const parents = [...q.matchAll(/'([^']+)' in parents/g)].map((m) => m[1]);
      return ok({ files: live.filter((f) => f.parents.some((p) => parents.includes(p))) });
    }
    const id = u.pathname.split('/').pop()!;
    const file = files.find((f) => f.id === id)!;
    if (init.method === 'PATCH' && u.searchParams.get('addParents')) {
      file.parents = [u.searchParams.get('addParents')!];
      return ok(file);
    }
    if (init.method === 'POST') {
      const meta = JSON.parse(init.body as string);
      const created = { id: `new${files.length}`, modifiedTime: '2026-12-19T10:00:00Z', ...meta };
      files.push(created);
      return ok(created);
    }
    return ok(file);
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

const file = (id: string, name: string, parent: string, mimeType = 'text/markdown'): F => ({
  id,
  name,
  mimeType,
  parents: [parent],
  modifiedTime: '2026-12-19T10:00:00Z',
});

afterEach(() => vi.unstubAllGlobals());

describe('DriveStore folders', () => {
  it('reads sub-folders and moves notes between them', async () => {
    const files = [
      file('root-notes', 'Notes', 'root', FOLDER),
      file('a', 'Courses.md', 'root-notes'),
      file('projets', 'Projets', 'root-notes', FOLDER),
      file('b', 'Kickoff.md', 'projets'),
      file('client', 'Client', 'projets', FOLDER),
      file('hidden', '.trash', 'root-notes', FOLDER),
    ];
    fakeDrive(files);
    const store = new DriveStore(async () => 'token', 'Notes');
    const notes = await store.list();
    expect(notes.map((n) => `${n.folder}|${n.name}`).sort()).toEqual(['Projets|Kickoff.md', '|Courses.md']);
    expect(await store.folders()).toEqual(['Projets', 'Projets/Client']);

    const moved = await store.move('a', 'Projets/Client');
    expect(moved.folder).toBe('Projets/Client');
    expect(files.find((f) => f.id === 'a')!.parents).toEqual(['client']);

    await store.createFolder('Archives/2026');
    expect(await store.folders()).toEqual(['Archives', 'Archives/2026', 'Projets', 'Projets/Client']);
  });
});
