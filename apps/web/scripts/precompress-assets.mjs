import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  brotliCompressSync,
  brotliDecompressSync,
  constants,
  gunzipSync,
  gzipSync,
} from 'node:zlib';

// Run on a fresh Vite build. Caddy serves these sidecars alongside the originals.
const assets = join(import.meta.dirname, '../dist/assets');
let count = 0;
for (const entry of readdirSync(assets, { withFileTypes: true })) {
  if (!entry.isFile() || !/-[\w-]{8}\.(js|css)$/.test(entry.name)) continue;
  const path = join(assets, entry.name);
  const input = readFileSync(path);
  const br = brotliCompressSync(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
  const gz = gzipSync(input, { level: 9 });
  if (!brotliDecompressSync(br).equals(input) || !gunzipSync(gz).equals(input)) {
    throw new Error(`Compression verification failed for ${entry.name}`);
  }
  if (br.length < input.length) writeFileSync(`${path}.br`, br);
  if (gz.length < input.length) writeFileSync(`${path}.gz`, gz);
  count++;
}
if (!count) throw new Error('No versioned JS or CSS assets found in the Vite build');
console.log(`Verified precompression for ${count} JS/CSS assets`);
