// Downloads the offline AI models into the native module's assets, where they are bundled into the APK.
// Run once:  npm run models
// The app also works WITHOUT these files (it falls back to a heuristic depth/mask), but the quality is much lower.
import { createWriteStream, existsSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'modules', 'depthify-native', 'android', 'src', 'main', 'assets', 'models');

const MODELS = [
  {
    // MiDaS v2.1 small, 256x256, MIT license (Intel ISL) – monocular relative depth.
    file: 'depth.onnx',
    url: 'https://github.com/isl-org/MiDaS/releases/download/v2_1/model-small.onnx',
    minBytes: 50_000_000,
  },
  {
    // U^2-Net portable (u2netp), 320x320, Apache-2.0 – salient subject segmentation.
    file: 'segment.onnx',
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    minBytes: 4_000_000,
  },
];

mkdirSync(outDir, { recursive: true });

for (const m of MODELS) {
  const dest = join(outDir, m.file);
  if (existsSync(dest) && statSync(dest).size >= m.minBytes) {
    console.log(`✓ ${m.file} already present`);
    continue;
  }
  console.log(`↓ ${m.file}  <-  ${m.url}`);
  const res = await fetch(m.url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${m.url}`);
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  const size = statSync(tmp).size;
  if (size < m.minBytes) throw new Error(`${m.file} looks truncated (${size} bytes)`);
  renameSync(tmp, dest);
  console.log(`✓ ${m.file} (${(size / 1e6).toFixed(1)} MB)`);
}
console.log(`Models ready in ${outDir}`);
