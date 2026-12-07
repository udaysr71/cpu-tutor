import { describe, expect, it } from 'vitest';
import { crc32, inlinePage, scriptSafe, zipStore } from '../../scripts/lib/playtest.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();

describe('crc32', () => {
  it('gives the standard check value', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('zipStore', () => {
  /** Reads a stored zip back: name → text, using the central directory. */
  function unzip(zip: Uint8Array): Record<string, string> {
    const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    const count = v.getUint16(end + 10, true);
    let at = v.getUint32(end + 16, true);
    const out: Record<string, string> = {};
    for (let i = 0; i < count; i++) {
      expect(v.getUint32(at, true)).toBe(0x02014b50);
      const crc = v.getUint32(at + 16, true);
      const size = v.getUint32(at + 20, true);
      const nameLen = v.getUint16(at + 28, true);
      const local = v.getUint32(at + 42, true);
      const name = dec.decode(zip.subarray(at + 46, at + 46 + nameLen));
      expect(v.getUint32(local, true)).toBe(0x04034b50);
      const start = local + 30 + v.getUint16(local + 26, true);
      const data = zip.subarray(start, start + size);
      expect(crc32(data)).toBe(crc);
      out[name] = dec.decode(data);
      at += 46 + nameLen;
    }
    return out;
  }

  const files = [
    { name: 'game/page.html', data: enc.encode('<p>Hello</p>') },
    { name: 'game/READ-ME.txt', data: enc.encode('Open the page. Größe ✓') },
  ];

  it('holds every file with its name and bytes', () => {
    expect(unzip(zipStore(files))).toEqual({
      'game/page.html': '<p>Hello</p>',
      'game/READ-ME.txt': 'Open the page. Größe ✓',
    });
  });

  it('gives the same bytes for the same files', () => {
    expect(zipStore(files)).toEqual(zipStore(files));
  });
});

describe('inlinePage', () => {
  const html =
    '<html><head><script type="module" crossorigin src="./assets/index-a1.js"></script>' +
    '<link rel="stylesheet" crossorigin href="./assets/index-b2.css"></head><body></body></html>';
  const assets = {
    './assets/index-a1.js': 'console.log("</script>")',
    './assets/index-b2.css': 'p{color:red}',
  };

  it('puts the script, the styles and the content in the page', () => {
    const page = inlinePage(html, assets, { 'b.json': '{"b":1}', 'a.json': '[]' });
    expect(page).toContain('<script type="module">console.log("<\\/script>")</script>');
    expect(page).toContain('<style>p{color:red}</style>');
    expect(page).not.toContain('assets/');
    // Content comes first in the head and in sorted order, so the page is the same every time.
    expect(page).toContain(
      '<script>window.__CPU_TUTOR_CONTENT__={"a.json":"[]","b.json":"{\\"b\\":1}"};</script>\n</head>',
    );
  });

  it('refuses a page that names a missing file, or a build with an unused file', () => {
    expect(() => inlinePage(html, { './assets/index-a1.js': '' }, {})).toThrow(/no such file/);
    expect(() => inlinePage(html, { ...assets, './assets/worker.js': '' }, {})).toThrow(
      /does not use: .\/assets\/worker.js/,
    );
  });

  it('escapes text that would end an inline script', () => {
    expect(scriptSafe('a</SCRIPT>b<!--c')).toBe('a<\\/SCRIPT>b<\\!--c');
  });
});
