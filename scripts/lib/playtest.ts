/**
 * Pure helpers for the playtest package (scripts/package-playtest.ts): put a Vite build into one
 * HTML page, and write a zip file. No dependency: the zip uses "store" (no compression).
 */

/** Text that is safe inside an inline <script>: no "</script" or "<!--" can end it early. */
export function scriptSafe(code: string): string {
  return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
}

/**
 * Puts the build's JS and CSS into the page, and the content files in front of the app code as
 * window.__CPU_TUTOR_CONTENT__ (path relative to content/ → JSON text).
 * `assets` maps the paths that the page names (such as "./assets/index-abc.js") to file text.
 */
export function inlinePage(
  html: string,
  assets: Record<string, string>,
  content: Record<string, string>,
): string {
  const used = new Set<string>();
  const asset = (path: string): string => {
    const text = assets[path];
    if (text === undefined)
      throw new Error(`The page names "${path}", but the build has no such file.`);
    used.add(path);
    return text;
  };
  let scripts = 0;
  let out = html.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g, (_tag, src: string) => {
    scripts += 1;
    return `<script type="module">${scriptSafe(asset(src))}</script>`;
  });
  out = out.replace(
    /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/g,
    (_tag, href: string) => {
      return `<style>${asset(href).replace(/<\/(style)/gi, '<\\/$1')}</style>`;
    },
  );
  if (scripts !== 1)
    throw new Error(`The page must have exactly 1 script file; it has ${scripts}.`);
  if (/<link\b[^>]*\bhref="\.?\/?assets\//.test(out))
    throw new Error('The page still links a file in assets/.');
  const unused = Object.keys(assets).filter((p) => !used.has(p));
  if (unused.length > 0)
    throw new Error(`The build has files the page does not use: ${unused.join(', ')}`);
  const data = `<script>window.__CPU_TUTOR_CONTENT__=${scriptSafe(JSON.stringify(sortKeys(content)))};</script>`;
  if (!out.includes('</head>')) throw new Error('The page has no </head>.');
  return out.replace('</head>', `${data}\n</head>`);
}

function sortKeys(o: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (the zip and PNG one). */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A zip file with the given files, stored without compression. Every file gets the same fixed
 * date (1 January 1980), so the same files always give the same bytes.
 */
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  const DOS_TIME = 0;
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // flags: UTF-8 names
    local.setUint16(8, 0, true); // method: store
    local.setUint16(10, DOS_TIME, true);
    local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true); // version made by
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, DOS_TIME, true);
    cen.setUint16(14, DOS_DATE, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of all) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
