import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const FAVICON_SVG = path.join(PUBLIC_DIR, 'favicon.svg');

// Maskable icon SVG with generous safe-zone padding (inner artwork inside 80% safe circle)
const MASKABLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="sealBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#D14434" />
      <stop offset="100%" stop-color="#A82C1E" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#sealBg)" />
  <rect x="64" y="64" width="384" height="384" rx="56" fill="none" stroke="#F8F5EE" stroke-width="8" opacity="0.28" />
  <g transform="translate(56, 56) scale(0.78)" fill="#FFFDF9" stroke="#FFFDF9" stroke-linecap="round" stroke-linejoin="round">
    <path d="M 142 152 C 160 162 175 174 185 190 C 175 198 164 196 156 186 C 148 176 141 164 142 152 Z" />
    <path d="M 124 226 C 144 234 162 246 172 260 C 162 270 150 268 142 258 C 134 248 125 237 124 226 Z" />
    <path d="M 134 366 C 146 334 161 298 176 274 C 184 278 184 290 176 312 C 166 340 154 366 146 378 C 139 384 130 378 134 366 Z" />
    <path d="M 218 176 L 352 168 C 366 167 374 178 368 192 C 344 248 308 300 258 342 C 236 360 212 374 192 382 C 184 378 186 368 196 360 C 244 326 286 278 320 202 L 222 208 C 208 209 204 177 218 176 Z" />
    <path d="M 228 214 C 244 214 256 226 272 250 C 296 286 330 326 376 356 C 386 362 384 378 366 382 C 350 384 334 376 316 360 C 282 328 254 286 230 242 C 222 228 220 214 228 214 Z" />
  </g>
</svg>`;

async function main() {
  const svgBuffer = await fs.readFile(FAVICON_SVG);

  await sharp(svgBuffer).resize(192, 192).png().toFile(path.join(PUBLIC_DIR, 'pwa-192x192.png'));
  await sharp(svgBuffer).resize(512, 512).png().toFile(path.join(PUBLIC_DIR, 'pwa-512x512.png'));
  await sharp(svgBuffer).resize(180, 180).png().toFile(path.join(PUBLIC_DIR, 'apple-touch-icon.png'));
  await sharp(Buffer.from(MASKABLE_SVG))
    .resize(512, 512)
    .png()
    .toFile(path.join(PUBLIC_DIR, 'pwa-maskable-512x512.png'));

  console.log('✓ Iconos PWA generados correctamente en public/');
}

main().catch((err) => {
  console.error('Error generando iconos PWA:', err);
  process.exit(1);
});
