/**
 * Generate the 1024×500 Google Play Store feature graphic.
 *
 * Inputs:
 *   - assets/icon.png  (logomark; run `npm run assets:generate` first if missing)
 *
 * Output:
 *   - assets/feature-graphic.png  (1024×500, opaque PNG)
 *
 * Spec (per Play Console — May 2026):
 *   - Exactly 1024 × 500 px
 *   - PNG or JPEG, ≤ 15 MB
 *   - No transparency, no borders
 *   - Keep critical content inside the center 924 × 400 safe zone, since Play
 *     overlays the app icon on the left in some surfaces.
 */
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const projectRoot = path.join(__dirname, '..');
const assetsDir = path.join(projectRoot, 'assets');

const WIDTH = 1024;
const HEIGHT = 500;

const BRAND_NAVY = '#1E3A8A';
const BRAND_GOLD = '#F59E0B';
const TEXT_SLATE = '#475569';
const TEXT_SLATE_LIGHT = '#64748B';

async function run() {
  const iconPath = path.join(assetsDir, 'icon.png');
  if (!fs.existsSync(iconPath)) {
    throw new Error(
      "assets/icon.png not found. Run 'npm run assets:generate' first to produce the logomark.",
    );
  }

  const logoSize = 360;
  const logoLeft = 70;
  const logoTop = Math.round((HEIGHT - logoSize) / 2);

  const logoBuf = await sharp(iconPath)
    .resize(logoSize, logoSize, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${logoSize}" height="${logoSize}">
             <rect width="${logoSize}" height="${logoSize}" rx="${logoSize / 2}" ry="${logoSize / 2}" fill="#FFFFFF"/>
           </svg>`,
        ),
        blend: 'dest-in',
      },
    ])
    .png()
    .toBuffer();

  const TEXT_LEFT = 470;
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%"   stop-color="#FFFFFF"/>
      <stop offset="60%"  stop-color="#F8FAFF"/>
      <stop offset="100%" stop-color="#E0E7FF"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%"   stop-color="${BRAND_NAVY}"/>
      <stop offset="100%" stop-color="${BRAND_GOLD}"/>
    </linearGradient>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>
  <rect x="0" y="${HEIGHT - 6}" width="${WIDTH}" height="6" fill="url(#accent)"/>

  <g font-family="Segoe UI, Inter, Helvetica Neue, Arial, sans-serif" text-anchor="start">
    <text x="${TEXT_LEFT}" y="200" font-size="92" font-weight="800" letter-spacing="-2"
          fill="${BRAND_NAVY}">GRAND<tspan fill="${BRAND_GOLD}">HR</tspan></text>

    <text x="${TEXT_LEFT + 2}" y="258" font-size="32" font-weight="600" fill="${TEXT_SLATE}">
      HR for modern workplaces
    </text>

    <text x="${TEXT_LEFT + 2}" y="302" font-size="22" font-weight="400" fill="${TEXT_SLATE_LIGHT}">
      Attendance · Leave · Payslips · Documents
    </text>

    <g transform="translate(${TEXT_LEFT + 2}, 340)">
      <rect x="0"   y="0" rx="14" ry="14" width="104" height="30" fill="#E0E7FF"/>
      <text x="52"  y="20" font-size="14" font-weight="700" fill="${BRAND_NAVY}" text-anchor="middle">SECURE</text>
      <rect x="116" y="0" rx="14" ry="14" width="104" height="30" fill="#FEF3C7"/>
      <text x="168" y="20" font-size="14" font-weight="700" fill="#92400E" text-anchor="middle">NO ADS</text>
      <rect x="232" y="0" rx="14" ry="14" width="160" height="30" fill="#DCFCE7"/>
      <text x="312" y="20" font-size="14" font-weight="700" fill="#166534" text-anchor="middle">ENTERPRISE-READY</text>
    </g>
  </g>
</svg>
`.trim();

  await sharp(Buffer.from(svg))
    .composite([{ input: logoBuf, left: logoLeft, top: logoTop }])
    .flatten({ background: '#FFFFFF' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(assetsDir, 'feature-graphic.png'));

  const meta = await sharp(path.join(assetsDir, 'feature-graphic.png')).metadata();
  console.log(
    `Wrote assets/feature-graphic.png (${meta.width}×${meta.height}, ${meta.format})`,
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
