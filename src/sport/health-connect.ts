/**
 * Daily steps from an Android Health Connect export, read entirely in the browser.
 *
 * Health Connect (Settings › Health Connect › Manage data › Backup and restore › Export) writes
 * `Health Connect.zip`, holding one SQLite file, `health_connect_export.db`. Steps are in
 * `steps_record_table` (count, start_time in ms, start_zone_offset in s, app_info_id), and
 * `application_info_table` names the app that wrote them (Suunto, the phone, Google Fit…).
 * Several apps can count the same walk, so the user picks one source.
 */
export interface StepRow {
  start: number; // ms since epoch
  offset: number; // seconds east of UTC
  count: number;
  pkg: string;
  app: string;
}

export interface StepSource {
  pkg: string;
  label: string;
  /** Steps per local day, YYYY-MM-DD. */
  days: Map<string, number>;
  total: number;
}

const KNOWN: [RegExp, string][] = [
  [/suunto|com\.stt\./i, 'Suunto'],
  [/^android$|com\.android\.healthconnect|com\.google\.android\.apps\.healthdata/i, 'Téléphone'],
  [/com\.google\.android\.apps\.fitness/i, 'Google Fit'],
  [/shealth|samsung/i, 'Samsung Health'],
  [/huami|zepp/i, 'Zepp'],
  [/garmin/i, 'Garmin'],
  [/fitbit/i, 'Fitbit'],
  [/strava/i, 'Strava'],
];

export const sourceLabel = (pkg: string, app = '') => KNOWN.find(([re]) => re.test(pkg) || re.test(app))?.[1] ?? (app || pkg || 'Inconnu');

/** Local day of a record: its start time shifted by its own zone offset. */
const localDay = (r: StepRow) => new Date(r.start + r.offset * 1000).toISOString().slice(0, 10);

/** Groups step records by app, then by local day; most steps first, Suunto first on a tie. */
export function stepSources(rows: StepRow[]): StepSource[] {
  const byPkg = new Map<string, StepSource>();
  for (const r of rows) {
    if (!(r.count > 0)) continue;
    let s = byPkg.get(r.pkg);
    if (!s) byPkg.set(r.pkg, (s = { pkg: r.pkg, label: sourceLabel(r.pkg, r.app), days: new Map(), total: 0 }));
    const d = localDay(r);
    s.days.set(d, (s.days.get(d) ?? 0) + r.count);
    s.total += r.count;
  }
  return [...byPkg.values()].sort((a, b) => b.total - a.total);
}

/** The source to offer first: the Suunto app if it wrote steps, else the biggest. */
export const preferredSource = (sources: StepSource[]) => sources.find((s) => s.label === 'Suunto') ?? sources[0];

/** Extracts one file from a ZIP archive (stored or deflated), without a library. */
export async function unzip(data: ArrayBuffer, match: (name: string) => boolean): Promise<Uint8Array | undefined> {
  const view = new DataView(data);
  const bytes = new Uint8Array(data);
  let eocd = -1;
  for (let i = data.byteLength - 22; i >= Math.max(0, data.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Ce fichier n’est pas un .zip.');
  const entries = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  for (let n = 0; n < entries; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!match(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) return raw.slice();
    if (method !== 8) throw new Error('Compression du .zip non prise en charge.');
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return undefined;
}

/** Reads the step records of a Health Connect export (.zip, or the .db inside it). */
export async function readHealthConnect(file: File): Promise<StepRow[]> {
  const buf = await file.arrayBuffer();
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)));
  const db = head.startsWith('SQLite format 3')
    ? new Uint8Array(buf)
    : await unzip(buf, (n) => n.endsWith('.db'));
  if (!db) throw new Error('Aucune base Health Connect dans ce .zip.');
  // sql.js (SQLite in WebAssembly) is only loaded for this import.
  const [{ default: init }, { default: wasm }] = await Promise.all([import('sql.js'), import('sql.js/dist/sql-wasm.wasm?url')]);
  const SQL = await init({ locateFile: () => wasm });
  const conn = new SQL.Database(db);
  try {
    const tables = conn.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values.flat() ?? [];
    if (!tables.includes('steps_record_table')) throw new Error('Ce fichier ne contient pas de pas Health Connect.');
    const appCols = tables.includes('application_info_table')
      ? (conn.exec('PRAGMA table_info(application_info_table)')[0]?.values.map((r) => String(r[1])) ?? [])
      : [];
    const join = appCols.includes('package_name') ? 'LEFT JOIN application_info_table a ON a.row_id = s.app_info_id' : '';
    const pkg = join ? 'a.package_name' : "''";
    const app = join && appCols.includes('app_name') ? 'a.app_name' : "''";
    const res = conn.exec(`SELECT s.start_time, s.start_zone_offset, s.count, ${pkg}, ${app} FROM steps_record_table s ${join}`)[0];
    return (res?.values ?? []).map(([start, offset, count, p, a]) => ({
      start: Number(start),
      offset: Number(offset) || 0,
      count: Number(count),
      pkg: String(p ?? ''),
      app: String(a ?? ''),
    }));
  } finally {
    conn.close();
  }
}
