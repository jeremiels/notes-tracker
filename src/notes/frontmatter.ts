/**
 * YAML front matter at the top of a note (`---` … `---`), as Obsidian writes it.
 * The editor only sees the body; the page icon lives here as `icon: rocket` (one of the app's line icons).
 */
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const ICON = /^icon:[ \t]*(.*)$/m;

export function splitFrontmatter(md: string): { front: string; body: string } {
  const m = FRONT.exec(md);
  return m ? { front: m[0], body: md.slice(m[0].length) } : { front: '', body: md };
}

const unquote = (s: string) =>
  s
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();

export function getIcon(md: string): string | undefined {
  const m = FRONT.exec(md);
  const icon = m && ICON.exec(m[1]);
  return (icon && unquote(icon[1])) || undefined;
}

/** Sets or (with `undefined`) removes the page icon, keeping other front matter keys. */
export function setIcon(md: string, icon: string | undefined): string {
  const m = FRONT.exec(md);
  const body = m ? md.slice(m[0].length) : md;
  let lines = m ? m[1].split(/\r?\n/).filter((l) => !l.startsWith('icon:')) : [];
  if (icon) lines = [`icon: ${icon}`, ...lines];
  lines = lines.filter((l, i) => l.trim() || i < lines.length - 1);
  return lines.length ? `---\n${lines.join('\n')}\n---\n${body}` : body;
}

/** A front matter value: plain text, or a YAML list (`[a, b]` or `- a` lines). */
export type PropValue = string | string[];

/** Keys handled elsewhere (page icon, template, space, the monthly log's month), not shown as properties. */
const HIDDEN = new Set(['icon', 'modele', 'espace', 'role', 'mois']);
const KEY = /^([\p{L}\p{N}_-]+):[ \t]*(.*)$/u;
const ITEM = /^[ \t]+-[ \t]*(.*)$/;

const flowList = (s: string) => s.slice(1, -1).split(',').map(unquote).filter(Boolean);

/** Simple `key: value` front matter properties, in file order (nested YAML is skipped). */
export function getProps(md: string): Map<string, PropValue> {
  const props = new Map<string, PropValue>();
  const m = FRONT.exec(md);
  if (!m) return props;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const k = KEY.exec(lines[i]);
    if (!k) continue;
    const raw = k[2].trim();
    if (raw.startsWith('[') && raw.endsWith(']')) props.set(k[1], flowList(raw));
    else if (!raw && ITEM.test(lines[i + 1] ?? '')) {
      const items: string[] = [];
      while (ITEM.test(lines[i + 1] ?? '')) items.push(unquote(ITEM.exec(lines[++i])![1]));
      props.set(k[1], items.filter(Boolean));
    } else props.set(k[1], unquote(raw));
  }
  return props;
}

/** Properties shown in the note's property panel (not the icon nor the template id). */
export const visibleProps = (md: string) => new Map([...getProps(md)].filter(([k]) => !HIDDEN.has(k)));

const yamlScalar = (s: string) => (/^[\s[\]{}#&*!|>'"%@`,-]|: |\s#|\s$/.test(s) ? JSON.stringify(s) : s);
const yamlValue = (v: PropValue) => (Array.isArray(v) ? `[${v.map(yamlScalar).join(', ')}]` : yamlScalar(v));

/** Sets a property (appended if new), keeping the other keys and their order. */
export function setProp(md: string, key: string, value: PropValue): string {
  const m = FRONT.exec(md);
  const body = m ? md.slice(m[0].length) : md;
  const lines = m ? m[1].split(/\r?\n/) : [];
  const line = `${key}: ${yamlValue(value)}`.trimEnd();
  const at = lines.findIndex((l) => KEY.exec(l)?.[1] === key);
  if (at < 0) lines.push(line);
  else {
    let end = at + 1;
    while (ITEM.test(lines[end] ?? '')) end++;
    lines.splice(at, end - at, line);
  }
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

/** Builds front matter from properties, in order (used by templates). */
export const frontmatter = (props: [string, PropValue][]) =>
  `---\n${props.map(([k, v]) => `${k}: ${yamlValue(v)}`.trimEnd()).join('\n')}\n---\n`;

/** Id of the template the note was made from (front matter `modele:`). */
export function getTemplateId(md: string): string | undefined {
  const v = getProps(md).get('modele');
  return typeof v === 'string' && v ? v : undefined;
}
