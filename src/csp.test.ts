import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';

it("allows index.html's inline script in the CSP (public/_headers)", () => {
  const html = readFileSync('index.html', 'utf8');
  const headers = readFileSync('public/_headers', 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const s of scripts) expect(headers).toContain(`'sha256-${createHash('sha256').update(s).digest('base64')}'`);
});
