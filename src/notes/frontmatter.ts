/**
 * YAML front matter at the top of a note (`---` … `---`), as Obsidian writes it.
 * The editor only sees the body; the page icon lives here as `icon: 🏠`.
 */
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const ICON = /^icon:[ \t]*(.*)$/m;

export function splitFrontmatter(md: string): { front: string; body: string } {
  const m = FRONT.exec(md);
  return m ? { front: m[0], body: md.slice(m[0].length) } : { front: '', body: md };
}

const unquote = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2').trim();

export function getIcon(md: string): string | undefined {
  const m = FRONT.exec(md);
  const icon = m && ICON.exec(m[1]);
  return (icon && unquote(icon[1])) || undefined;
}

/** Sets or (with `undefined`) removes the page icon, keeping other front matter keys. */
export function setIcon(md: string, icon: string | undefined): string {
  const m = FRONT.exec(md);
  const body = m ? md.slice(m[0].length) : md;
  let lines = m ? m[1].split(/\r?\n/).filter((l) => !/^icon:/.test(l)) : [];
  if (icon) lines = [`icon: ${icon}`, ...lines];
  lines = lines.filter((l, i) => l.trim() || i < lines.length - 1);
  return lines.length ? `---\n${lines.join('\n')}\n---\n${body}` : body;
}
