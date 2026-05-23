/**
 * Generate Google Play Store tablet screenshots for GrandHR.
 *
 * Produces 5 marketing screenshots covering the key flows listed in
 * docs/STORE_LISTING.md, rendered at two tablet sizes:
 *
 *   - 7-inch tablet : 1600 × 900  (16:9 landscape)
 *   - 10-inch tablet: 2560 × 1440 (16:9 landscape)
 *
 * Outputs:
 *   assets/play-store/tablet-7in/tablet-{N}-{slug}.png
 *   assets/play-store/tablet-10in/tablet-{N}-{slug}.png
 *
 * Each screen is composed as a vector SVG at a reference resolution
 * (2560 × 1440) so the same source produces crisp output at both sizes.
 */
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const projectRoot = path.join(__dirname, '..');
const outBase = path.join(projectRoot, 'assets', 'play-store');

const SIZES = [
  { name: 'tablet-7in', width: 1600, height: 900 },
  { name: 'tablet-10in', width: 2560, height: 1440 },
];

const REF_W = 2560;
const REF_H = 1440;

const C = {
  navy: '#1E3A8A',
  navyDeep: '#0F172A',
  gold: '#F59E0B',
  white: '#FFFFFF',
  slate50: '#F8FAFC',
  slate100: '#F1F5F9',
  slate200: '#E2E8F0',
  slate300: '#CBD5E1',
  slate400: '#94A3B8',
  slate500: '#64748B',
  slate600: '#475569',
  slate700: '#334155',
  slate800: '#1E293B',
  slate900: '#0F172A',
  green500: '#22C55E',
  green100: '#DCFCE7',
  green700: '#15803D',
  red500: '#EF4444',
  red100: '#FEE2E2',
  red700: '#B91C1C',
  amber500: '#F59E0B',
  amber100: '#FEF3C7',
  amber700: '#B45309',
  indigo50: '#EEF2FF',
  indigo100: '#E0E7FF',
  indigo500: '#6366F1',
  indigo600: '#4F46E5',
};

const FONT = 'Segoe UI, Inter, Helvetica Neue, Arial, sans-serif';

// ─────────────────────────────────────────────────────────────────────────────
// Shared chrome
// ─────────────────────────────────────────────────────────────────────────────

const SIDEBAR_W = 300;

function sidebar({ activeId, isAdmin = false }) {
  const items = isAdmin
    ? [
        { id: 'dashboard', label: 'Dashboard' },
        { id: 'approvals', label: 'Approvals', badge: '8' },
        { id: 'employees', label: 'Employees' },
        { id: 'attendance', label: 'Attendance' },
        { id: 'payroll', label: 'Payroll' },
        { id: 'documents', label: 'Documents' },
        { id: 'reports', label: 'Reports' },
        { id: 'settings', label: 'Settings' },
      ]
    : [
        { id: 'home', label: 'Home' },
        { id: 'attendance', label: 'Attendance' },
        { id: 'leave', label: 'Leave' },
        { id: 'payslip', label: 'Payslip' },
        { id: 'documents', label: 'Documents' },
        { id: 'support', label: 'Support' },
        { id: 'settings', label: 'Settings' },
      ];

  let svg = '';
  svg += `<rect x="0" y="0" width="${SIDEBAR_W}" height="${REF_H}" fill="${C.navyDeep}"/>`;
  svg += `<text x="50" y="78" font-family="${FONT}" font-size="38" font-weight="800" fill="${C.white}">GRAND<tspan fill="${C.gold}">HR</tspan></text>`;
  svg += `<line x1="40" y1="118" x2="${SIDEBAR_W - 40}" y2="118" stroke="${C.slate800}" stroke-width="1"/>`;

  items.forEach((item, i) => {
    const y = 170 + i * 70;
    const active = item.id === activeId;
    if (active) {
      svg += `<rect x="20" y="${y - 24}" width="${SIDEBAR_W - 40}" height="56" rx="12" fill="${C.indigo600}"/>`;
    }
    const dotColor = active ? C.white : C.slate500;
    svg += `<rect x="44" y="${y - 8}" width="22" height="22" rx="6" fill="none" stroke="${dotColor}" stroke-width="2.5"/>`;
    svg += `<text x="86" y="${y + 9}" font-family="${FONT}" font-size="22" font-weight="${active ? 600 : 400}" fill="${active ? C.white : C.slate300}">${item.label}</text>`;
    if (item.badge) {
      svg += `<rect x="${SIDEBAR_W - 80}" y="${y - 12}" width="44" height="28" rx="14" fill="${C.gold}"/>`;
      svg += `<text x="${SIDEBAR_W - 58}" y="${y + 8}" font-family="${FONT}" font-size="16" font-weight="700" fill="${C.white}" text-anchor="middle">${item.badge}</text>`;
    }
  });

  const profileY = REF_H - 120;
  svg += `<line x1="40" y1="${profileY - 20}" x2="${SIDEBAR_W - 40}" y2="${profileY - 20}" stroke="${C.slate800}" stroke-width="1"/>`;
  svg += `<circle cx="64" cy="${profileY + 30}" r="26" fill="${C.gold}"/>`;
  svg += `<text x="64" y="${profileY + 39}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.white}" text-anchor="middle">${isAdmin ? 'PS' : 'AA'}</text>`;
  svg += `<text x="106" y="${profileY + 24}" font-family="${FONT}" font-size="17" font-weight="600" fill="${C.white}">${isAdmin ? 'Priya Sharma' : 'Aarav Agarwal'}</text>`;
  svg += `<text x="106" y="${profileY + 46}" font-family="${FONT}" font-size="14" font-weight="400" fill="${C.slate400}">${isAdmin ? 'HR Manager' : 'Software Engineer'}</text>`;

  return svg;
}

function topBar({ title, subtitle }) {
  const W = REF_W - SIDEBAR_W;
  const x0 = SIDEBAR_W;
  const h = 110;
  let svg = '';
  svg += `<rect x="${x0}" y="0" width="${W}" height="${h}" fill="${C.white}"/>`;
  svg += `<line x1="${x0}" y1="${h}" x2="${REF_W}" y2="${h}" stroke="${C.slate200}" stroke-width="1"/>`;

  svg += `<text x="${x0 + 50}" y="58" font-family="${FONT}" font-size="34" font-weight="700" fill="${C.slate900}">${title}</text>`;
  if (subtitle) {
    svg += `<text x="${x0 + 50}" y="90" font-family="${FONT}" font-size="17" font-weight="400" fill="${C.slate500}">${subtitle}</text>`;
  }

  // Search
  svg += `<rect x="${REF_W - 760}" y="32" width="500" height="48" rx="12" fill="${C.slate100}"/>`;
  svg += `<circle cx="${REF_W - 730}" cy="56" r="9" fill="none" stroke="${C.slate500}" stroke-width="2.5"/>`;
  svg += `<line x1="${REF_W - 723}" y1="64" x2="${REF_W - 715}" y2="72" stroke="${C.slate500}" stroke-width="2.5" stroke-linecap="round"/>`;
  svg += `<text x="${REF_W - 708}" y="62" font-family="${FONT}" font-size="17" fill="${C.slate500}">Search anything…</text>`;

  // Bell
  svg += `<rect x="${REF_W - 230}" y="32" width="48" height="48" rx="12" fill="${C.slate100}"/>`;
  svg += `<path d="M ${REF_W - 214} 50 a 8 8 0 0 1 16 0 v 8 l 5 7 h -26 l 5 -7 z" fill="${C.slate700}"/>`;
  svg += `<circle cx="${REF_W - 195}" cy="46" r="7" fill="${C.red500}"/>`;

  // Avatar
  svg += `<circle cx="${REF_W - 145}" cy="56" r="24" fill="${C.gold}"/>`;
  svg += `<text x="${REF_W - 145}" y="64" font-family="${FONT}" font-size="18" font-weight="700" fill="${C.white}" text-anchor="middle">AA</text>`;

  return svg;
}

function marketingBanner({ headline, sub }) {
  // Top-of-screen marketing strip rendered ABOVE the device chrome on the canvas.
  // We don't draw one — instead, the headline lives baked into the content top.
  return '';
}

function pageBg() {
  return `<rect x="${SIDEBAR_W}" y="110" width="${REF_W - SIDEBAR_W}" height="${REF_H - 110}" fill="${C.slate50}"/>`;
}

// Render an SVG wrapper around inner content.
function wrap(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${REF_W}" height="${REF_H}" viewBox="0 0 ${REF_W} ${REF_H}">
    <rect width="${REF_W}" height="${REF_H}" fill="${C.white}"/>
    ${inner}
  </svg>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen 1 — Employee dashboard with clock-in
// ─────────────────────────────────────────────────────────────────────────────

function screenDashboard() {
  let s = sidebar({ activeId: 'home' });
  s += topBar({ title: 'Good morning, Aarav', subtitle: 'Wednesday, 17 May 2026' });
  s += pageBg();

  const x0 = SIDEBAR_W + 50;
  const w = REF_W - SIDEBAR_W - 100;

  // Clock-in hero card
  s += `<rect x="${x0}" y="150" width="${w}" height="280" rx="20" fill="url(#dashHero)"/>`;
  s += `
    <defs>
      <linearGradient id="dashHero" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${C.indigo600}"/>
        <stop offset="100%" stop-color="${C.navy}"/>
      </linearGradient>
    </defs>
  `;
  s += `<text x="${x0 + 50}" y="220" font-family="${FONT}" font-size="22" font-weight="500" fill="${C.indigo100}" opacity="0.9">YOU ARE CLOCKED IN</text>`;
  s += `<text x="${x0 + 50}" y="300" font-family="${FONT}" font-size="78" font-weight="800" fill="${C.white}">09:02 AM</text>`;
  s += `<text x="${x0 + 50}" y="350" font-family="${FONT}" font-size="22" font-weight="400" fill="${C.indigo100}">Working hours so far: 4 h 18 m</text>`;

  // Clock out button
  s += `<rect x="${x0 + w - 360}" y="240" width="280" height="92" rx="46" fill="${C.white}"/>`;
  s += `<circle cx="${x0 + w - 320}" cy="286" r="14" fill="${C.red500}"/>`;
  s += `<text x="${x0 + w - 290}" y="296" font-family="${FONT}" font-size="28" font-weight="700" fill="${C.navy}">CLOCK OUT</text>`;

  // Subtle pattern
  s += `<circle cx="${x0 + w - 80}" cy="160" r="180" fill="${C.white}" opacity="0.06"/>`;
  s += `<circle cx="${x0 + 60}" cy="430" r="120" fill="${C.white}" opacity="0.05"/>`;

  // Stats row
  const stats = [
    { label: 'Attendance', value: '22/22', sub: 'this month', color: C.green500, bg: C.green100, txt: C.green700 },
    { label: 'Leave balance', value: '12 days', sub: 'remaining', color: C.indigo500, bg: C.indigo100, txt: C.indigo600 },
    { label: 'Pending requests', value: '2', sub: 'awaiting approval', color: C.amber500, bg: C.amber100, txt: C.amber700 },
    { label: 'Next payslip', value: '31 May', sub: '14 days to go', color: C.navy, bg: C.indigo100, txt: C.navy },
  ];
  const cardW = (w - 30 * 3) / 4;
  stats.forEach((stat, i) => {
    const x = x0 + i * (cardW + 30);
    const y = 480;
    s += `<rect x="${x}" y="${y}" width="${cardW}" height="200" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
    s += `<rect x="${x + 30}" y="${y + 30}" width="56" height="56" rx="14" fill="${stat.bg}"/>`;
    s += `<rect x="${x + 50}" y="${y + 50}" width="16" height="16" fill="${stat.txt}" rx="3"/>`;
    s += `<text x="${x + 30}" y="${y + 130}" font-family="${FONT}" font-size="38" font-weight="800" fill="${C.slate900}">${stat.value}</text>`;
    s += `<text x="${x + 30}" y="${y + 162}" font-family="${FONT}" font-size="18" font-weight="600" fill="${C.slate700}">${stat.label}</text>`;
    s += `<text x="${x + 30}" y="${y + 184}" font-family="${FONT}" font-size="14" font-weight="400" fill="${C.slate500}">${stat.sub}</text>`;
  });

  // Recent activity (left) + announcements (right)
  const actY = 720;
  const actH = 660;
  const colW = (w - 30) / 2;
  s += `<rect x="${x0}" y="${actY}" width="${colW}" height="${actH}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${x0 + 30}" y="${actY + 50}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Recent activity</text>`;
  const activity = [
    { t: '09:02 AM', txt: 'Clocked in', icon: C.green500 },
    { t: 'Yesterday', txt: 'Leave request approved · 18–19 May', icon: C.indigo500 },
    { t: '15 May', txt: 'Payslip for April is available', icon: C.amber500 },
    { t: '12 May', txt: 'Submitted timesheet for Week 19', icon: C.green500 },
    { t: '08 May', txt: 'Updated emergency contact', icon: C.slate400 },
  ];
  activity.forEach((a, i) => {
    const y = actY + 110 + i * 100;
    s += `<circle cx="${x0 + 50}" cy="${y + 12}" r="12" fill="${a.icon}"/>`;
    s += `<text x="${x0 + 90}" y="${y + 8}" font-family="${FONT}" font-size="19" font-weight="600" fill="${C.slate900}">${a.txt}</text>`;
    s += `<text x="${x0 + 90}" y="${y + 38}" font-family="${FONT}" font-size="15" font-weight="400" fill="${C.slate500}">${a.t}</text>`;
    if (i < activity.length - 1) {
      s += `<line x1="${x0 + 90}" y1="${y + 70}" x2="${x0 + colW - 30}" y2="${y + 70}" stroke="${C.slate200}" stroke-width="1"/>`;
    }
  });

  // Right column — Announcements
  const rx = x0 + colW + 30;
  s += `<rect x="${rx}" y="${actY}" width="${colW}" height="${actH}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${rx + 30}" y="${actY + 50}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Announcements</text>`;
  const ann = [
    { tag: 'COMPANY', tagBg: C.indigo100, tagFg: C.indigo600, title: 'Quarterly all-hands · Friday 4 PM', sub: 'Conference room A · Join via app' },
    { tag: 'HR', tagBg: C.amber100, tagFg: C.amber700, title: 'New leave policy effective 1 June', sub: 'Read the updated document' },
    { tag: 'WELLNESS', tagBg: C.green100, tagFg: C.green700, title: 'Annual health check-up open', sub: 'Book your slot before 31 May' },
  ];
  ann.forEach((a, i) => {
    const y = actY + 100 + i * 170;
    s += `<rect x="${rx + 30}" y="${y}" width="${colW - 60}" height="140" rx="14" fill="${C.slate50}"/>`;
    s += `<rect x="${rx + 50}" y="${y + 20}" width="${a.tag.length * 12 + 24}" height="28" rx="14" fill="${a.tagBg}"/>`;
    s += `<text x="${rx + 62}" y="${y + 40}" font-family="${FONT}" font-size="14" font-weight="700" fill="${a.tagFg}">${a.tag}</text>`;
    s += `<text x="${rx + 50}" y="${y + 80}" font-family="${FONT}" font-size="19" font-weight="600" fill="${C.slate900}">${a.title}</text>`;
    s += `<text x="${rx + 50}" y="${y + 110}" font-family="${FONT}" font-size="15" font-weight="400" fill="${C.slate500}">${a.sub}</text>`;
  });

  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen 2 — Leave apply
// ─────────────────────────────────────────────────────────────────────────────

function screenLeave() {
  let s = sidebar({ activeId: 'leave' });
  s += topBar({ title: 'Apply for leave', subtitle: 'Plan time off in seconds' });
  s += pageBg();

  const x0 = SIDEBAR_W + 50;
  const w = REF_W - SIDEBAR_W - 100;

  // Form (left) + balance (right)
  const formW = w * 0.62 - 20;
  const balW = w * 0.38 - 20;

  // Form card
  s += `<rect x="${x0}" y="150" width="${formW}" height="${REF_H - 200}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${x0 + 40}" y="220" font-family="${FONT}" font-size="26" font-weight="700" fill="${C.slate900}">Request details</text>`;

  // Leave type chips
  s += `<text x="${x0 + 40}" y="280" font-family="${FONT}" font-size="17" font-weight="600" fill="${C.slate700}">Leave type</text>`;
  const types = [
    { label: 'Annual', sel: true },
    { label: 'Sick', sel: false },
    { label: 'Casual', sel: false },
    { label: 'Bereavement', sel: false },
    { label: 'Unpaid', sel: false },
  ];
  let cx = x0 + 40;
  types.forEach((t) => {
    const w = t.label.length * 14 + 50;
    if (t.sel) {
      s += `<rect x="${cx}" y="300" width="${w}" height="48" rx="24" fill="${C.indigo600}"/>`;
      s += `<text x="${cx + w / 2}" y="330" font-family="${FONT}" font-size="17" font-weight="600" fill="${C.white}" text-anchor="middle">${t.label}</text>`;
    } else {
      s += `<rect x="${cx}" y="300" width="${w}" height="48" rx="24" fill="${C.white}" stroke="${C.slate300}" stroke-width="1.5"/>`;
      s += `<text x="${cx + w / 2}" y="330" font-family="${FONT}" font-size="17" font-weight="500" fill="${C.slate700}" text-anchor="middle">${t.label}</text>`;
    }
    cx += w + 14;
  });

  // From / To
  s += `<text x="${x0 + 40}" y="410" font-family="${FONT}" font-size="17" font-weight="600" fill="${C.slate700}">From</text>`;
  s += `<text x="${x0 + 40 + formW / 2 - 40}" y="410" font-family="${FONT}" font-size="17" font-weight="600" fill="${C.slate700}">To</text>`;
  s += `<rect x="${x0 + 40}" y="430" width="${formW / 2 - 60}" height="60" rx="12" fill="${C.slate50}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${x0 + 70}" y="470" font-family="${FONT}" font-size="20" font-weight="600" fill="${C.slate900}">Mon, 25 May 2026</text>`;
  s += `<rect x="${x0 + formW / 2 - 20}" y="430" width="${formW / 2 - 60}" height="60" rx="12" fill="${C.slate50}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${x0 + formW / 2 + 10}" y="470" font-family="${FONT}" font-size="20" font-weight="600" fill="${C.slate900}">Wed, 27 May 2026</text>`;

  // Calendar widget
  const calX = x0 + 40;
  const calY = 530;
  const calW = formW - 80;
  s += `<rect x="${calX}" y="${calY}" width="${calW}" height="540" rx="14" fill="${C.slate50}"/>`;
  s += `<text x="${calX + 30}" y="${calY + 50}" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.slate900}">May 2026</text>`;
  // Arrows
  s += `<rect x="${calX + calW - 130}" y="${calY + 24}" width="44" height="36" rx="10" fill="${C.white}" stroke="${C.slate200}" stroke-width="1"/>`;
  s += `<polyline points="${calX + calW - 116},${calY + 35} ${calX + calW - 108},${calY + 42} ${calX + calW - 116},${calY + 49}" fill="none" stroke="${C.slate700}" stroke-width="2.5"/>`;
  s += `<rect x="${calX + calW - 76}" y="${calY + 24}" width="44" height="36" rx="10" fill="${C.white}" stroke="${C.slate200}" stroke-width="1"/>`;
  s += `<polyline points="${calX + calW - 62},${calY + 35} ${calX + calW - 54},${calY + 42} ${calX + calW - 62},${calY + 49}" fill="none" stroke="${C.slate700}" stroke-width="2.5" transform="rotate(180 ${calX + calW - 58} ${calY + 42})"/>`;

  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const cellW = (calW - 40) / 7;
  days.forEach((d, i) => {
    s += `<text x="${calX + 20 + i * cellW + cellW / 2}" y="${calY + 110}" font-family="${FONT}" font-size="16" font-weight="600" fill="${C.slate500}" text-anchor="middle">${d}</text>`;
  });
  // 35 days grid; highlight 25/26/27 as selected range
  const startDay = 4; // Friday = May 1
  for (let i = 0; i < 35; i++) {
    const day = i - startDay + 1;
    const row = Math.floor(i / 7);
    const col = i % 7;
    const cx2 = calX + 20 + col * cellW + cellW / 2;
    const cy = calY + 160 + row * 70;
    if (day < 1 || day > 31) {
      s += `<text x="${cx2}" y="${cy + 7}" font-family="${FONT}" font-size="18" font-weight="400" fill="${C.slate300}" text-anchor="middle">${day < 1 ? 30 + day : day - 31}</text>`;
      continue;
    }
    const inRange = day >= 25 && day <= 27;
    const today = day === 17;
    if (inRange) {
      s += `<rect x="${calX + 20 + col * cellW + 4}" y="${cy - 22}" width="${cellW - 8}" height="44" rx="10" fill="${C.indigo600}"/>`;
      s += `<text x="${cx2}" y="${cy + 8}" font-family="${FONT}" font-size="18" font-weight="700" fill="${C.white}" text-anchor="middle">${day}</text>`;
    } else if (today) {
      s += `<circle cx="${cx2}" cy="${cy}" r="22" fill="${C.indigo100}"/>`;
      s += `<text x="${cx2}" y="${cy + 8}" font-family="${FONT}" font-size="18" font-weight="700" fill="${C.indigo600}" text-anchor="middle">${day}</text>`;
    } else {
      s += `<text x="${cx2}" y="${cy + 8}" font-family="${FONT}" font-size="18" font-weight="500" fill="${C.slate700}" text-anchor="middle">${day}</text>`;
    }
  }

  // Submit
  s += `<rect x="${x0 + 40}" y="${REF_H - 130}" width="280" height="64" rx="32" fill="${C.indigo600}"/>`;
  s += `<text x="${x0 + 180}" y="${REF_H - 88}" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.white}" text-anchor="middle">Submit request</text>`;
  s += `<text x="${x0 + 340}" y="${REF_H - 88}" font-family="${FONT}" font-size="17" font-weight="400" fill="${C.slate500}">3 working days · routed to Priya Sharma</text>`;

  // Balance card (right)
  const bx = x0 + formW + 40;
  s += `<rect x="${bx}" y="150" width="${balW}" height="${REF_H - 200}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${bx + 30}" y="220" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Your leave balance</text>`;

  const balances = [
    { label: 'Annual leave', used: 3, total: 15, color: C.indigo500 },
    { label: 'Sick leave', used: 2, total: 10, color: C.amber500 },
    { label: 'Casual leave', used: 2, total: 7, color: C.green500 },
    { label: 'Bereavement', used: 0, total: 5, color: C.red500 },
  ];
  balances.forEach((b, i) => {
    const y = 270 + i * 200;
    s += `<text x="${bx + 30}" y="${y + 30}" font-family="${FONT}" font-size="19" font-weight="600" fill="${C.slate900}">${b.label}</text>`;
    s += `<text x="${bx + balW - 30}" y="${y + 30}" font-family="${FONT}" font-size="17" font-weight="600" fill="${C.slate500}" text-anchor="end">${b.total - b.used} / ${b.total} left</text>`;
    s += `<rect x="${bx + 30}" y="${y + 70}" width="${balW - 60}" height="16" rx="8" fill="${C.slate100}"/>`;
    s += `<rect x="${bx + 30}" y="${y + 70}" width="${((balW - 60) * (b.total - b.used)) / b.total}" height="16" rx="8" fill="${b.color}"/>`;
    s += `<text x="${bx + 30}" y="${y + 130}" font-family="${FONT}" font-size="14" font-weight="400" fill="${C.slate500}">Used ${b.used} · Accrues 1.25 / month</text>`;
  });

  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen 3 — Payslip viewer
// ─────────────────────────────────────────────────────────────────────────────

function screenPayslip() {
  let s = sidebar({ activeId: 'payslip' });
  s += topBar({ title: 'Payslip · April 2026', subtitle: 'Issued on 30 April 2026' });
  s += pageBg();

  const x0 = SIDEBAR_W + 50;
  const w = REF_W - SIDEBAR_W - 100;

  // Hero net pay card
  s += `<rect x="${x0}" y="150" width="${w}" height="250" rx="20" fill="url(#paySlipBg)"/>`;
  s += `
    <defs>
      <linearGradient id="paySlipBg" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="${C.navy}"/>
        <stop offset="100%" stop-color="${C.indigo600}"/>
      </linearGradient>
    </defs>
  `;
  s += `<text x="${x0 + 50}" y="220" font-family="${FONT}" font-size="22" font-weight="500" fill="${C.indigo100}">NET PAY</text>`;
  s += `<text x="${x0 + 50}" y="320" font-family="${FONT}" font-size="92" font-weight="800" fill="${C.white}">₹ 1,42,580</text>`;
  s += `<text x="${x0 + 50}" y="365" font-family="${FONT}" font-size="20" font-weight="400" fill="${C.indigo100}">Credited to •••• 4421 on 30 Apr 2026</text>`;

  // Download button
  s += `<rect x="${x0 + w - 380}" y="220" width="320" height="84" rx="42" fill="${C.white}"/>`;
  s += `<rect x="${x0 + w - 348}" y="248" width="22" height="28" rx="3" fill="none" stroke="${C.navy}" stroke-width="2.5"/>`;
  s += `<polyline points="${x0 + w - 343},${268} ${x0 + w - 337},${274} ${x0 + w - 331},${268}" fill="none" stroke="${C.navy}" stroke-width="2.5" stroke-linecap="round"/>`;
  s += `<text x="${x0 + w - 300}" y="272" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.navy}">Download PDF</text>`;

  // Breakdown (left) + YTD chart (right)
  const splitX = x0 + w * 0.58;
  const tableW = w * 0.58 - 30;
  const chartW = w * 0.42 - 30;
  const tableX = x0;
  const chartX = splitX + 30;

  // Earnings / Deductions table
  s += `<rect x="${tableX}" y="440" width="${tableW}" height="${REF_H - 480}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;

  s += `<text x="${tableX + 40}" y="500" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.slate900}">Earnings</text>`;
  const earn = [
    ['Basic salary', '₹ 80,000'],
    ['House rent allowance', '₹ 32,000'],
    ['Conveyance', '₹ 8,000'],
    ['Special allowance', '₹ 24,000'],
    ['Performance bonus', '₹ 18,500'],
  ];
  earn.forEach((row, i) => {
    const y = 550 + i * 56;
    s += `<text x="${tableX + 40}" y="${y}" font-family="${FONT}" font-size="18" font-weight="500" fill="${C.slate700}">${row[0]}</text>`;
    s += `<text x="${tableX + tableW - 40}" y="${y}" font-family="${FONT}" font-size="18" font-weight="600" fill="${C.slate900}" text-anchor="end">${row[1]}</text>`;
    s += `<line x1="${tableX + 40}" y1="${y + 18}" x2="${tableX + tableW - 40}" y2="${y + 18}" stroke="${C.slate100}" stroke-width="1"/>`;
  });
  s += `<rect x="${tableX + 40}" y="844" width="${tableW - 80}" height="48" rx="10" fill="${C.green100}"/>`;
  s += `<text x="${tableX + 60}" y="876" font-family="${FONT}" font-size="18" font-weight="700" fill="${C.green700}">Total earnings</text>`;
  s += `<text x="${tableX + tableW - 60}" y="876" font-family="${FONT}" font-size="20" font-weight="800" fill="${C.green700}" text-anchor="end">₹ 1,62,500</text>`;

  s += `<text x="${tableX + 40}" y="950" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.slate900}">Deductions</text>`;
  const ded = [
    ['Provident fund', '₹ 9,600'],
    ['Professional tax', '₹ 200'],
    ['Income tax (TDS)', '₹ 8,120'],
    ['Health insurance', '₹ 2,000'],
  ];
  ded.forEach((row, i) => {
    const y = 1000 + i * 56;
    s += `<text x="${tableX + 40}" y="${y}" font-family="${FONT}" font-size="18" font-weight="500" fill="${C.slate700}">${row[0]}</text>`;
    s += `<text x="${tableX + tableW - 40}" y="${y}" font-family="${FONT}" font-size="18" font-weight="600" fill="${C.slate900}" text-anchor="end">${row[1]}</text>`;
    s += `<line x1="${tableX + 40}" y1="${y + 18}" x2="${tableX + tableW - 40}" y2="${y + 18}" stroke="${C.slate100}" stroke-width="1"/>`;
  });
  s += `<rect x="${tableX + 40}" y="1240" width="${tableW - 80}" height="48" rx="10" fill="${C.red100}"/>`;
  s += `<text x="${tableX + 60}" y="1272" font-family="${FONT}" font-size="18" font-weight="700" fill="${C.red700}">Total deductions</text>`;
  s += `<text x="${tableX + tableW - 60}" y="1272" font-family="${FONT}" font-size="20" font-weight="800" fill="${C.red700}" text-anchor="end">₹ 19,920</text>`;

  // YTD chart card
  s += `<rect x="${chartX}" y="440" width="${chartW}" height="${REF_H - 480}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${chartX + 30}" y="500" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.slate900}">YTD net pay</text>`;
  s += `<text x="${chartX + 30}" y="530" font-family="${FONT}" font-size="15" font-weight="400" fill="${C.slate500}">Apr 2025 – Apr 2026</text>`;

  // Big stats
  s += `<text x="${chartX + 30}" y="600" font-family="${FONT}" font-size="44" font-weight="800" fill="${C.slate900}">₹ 16.8 L</text>`;
  s += `<text x="${chartX + 30}" y="635" font-family="${FONT}" font-size="16" font-weight="400" fill="${C.slate500}">Earnings (gross)</text>`;
  s += `<text x="${chartX + chartW - 30}" y="600" font-family="${FONT}" font-size="44" font-weight="800" fill="${C.slate900}" text-anchor="end">₹ 2.4 L</text>`;
  s += `<text x="${chartX + chartW - 30}" y="635" font-family="${FONT}" font-size="16" font-weight="400" fill="${C.slate500}" text-anchor="end">Deductions</text>`;

  // Bar chart
  const months = ['M', 'J', 'J', 'A', 'S', 'O', 'N', 'D', 'J', 'F', 'M', 'A'];
  const values = [120, 125, 130, 128, 135, 140, 145, 138, 148, 152, 155, 142];
  const maxV = 160;
  const barChartX = chartX + 50;
  const barChartY = 720;
  const barChartW = chartW - 100;
  const barChartH = 380;
  const barGap = barChartW / months.length;

  // Axis labels
  [0, 0.5, 1].forEach((p) => {
    const y = barChartY + barChartH * (1 - p);
    s += `<line x1="${barChartX}" y1="${y}" x2="${barChartX + barChartW}" y2="${y}" stroke="${C.slate100}" stroke-width="1" stroke-dasharray="4 4"/>`;
    s += `<text x="${barChartX - 10}" y="${y + 5}" font-family="${FONT}" font-size="13" fill="${C.slate400}" text-anchor="end">₹ ${Math.round(maxV * p)}k</text>`;
  });

  months.forEach((m, i) => {
    const v = values[i];
    const bh = (v / maxV) * barChartH;
    const bx = barChartX + i * barGap + barGap * 0.18;
    const bw = barGap * 0.64;
    const by = barChartY + barChartH - bh;
    const isCurrent = i === months.length - 1;
    s += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="6" fill="${isCurrent ? C.indigo600 : C.indigo100}"/>`;
    if (isCurrent) {
      s += `<rect x="${bx - 12}" y="${by - 40}" width="${bw + 24}" height="32" rx="8" fill="${C.slate900}"/>`;
      s += `<text x="${bx + bw / 2}" y="${by - 19}" font-family="${FONT}" font-size="14" font-weight="700" fill="${C.white}" text-anchor="middle">₹ 1.42 L</text>`;
    }
    s += `<text x="${bx + bw / 2}" y="${barChartY + barChartH + 28}" font-family="${FONT}" font-size="14" font-weight="${isCurrent ? 700 : 400}" fill="${isCurrent ? C.slate900 : C.slate500}" text-anchor="middle">${m}</text>`;
  });

  // Tax summary footer
  s += `<rect x="${chartX + 30}" y="1180" width="${chartW - 60}" height="110" rx="14" fill="${C.amber100}"/>`;
  s += `<text x="${chartX + 50}" y="1218" font-family="${FONT}" font-size="16" font-weight="700" fill="${C.amber700}">FY 2025–26 tax saved</text>`;
  s += `<text x="${chartX + 50}" y="1268" font-family="${FONT}" font-size="32" font-weight="800" fill="${C.amber700}">₹ 48,200</text>`;
  s += `<text x="${chartX + chartW - 50}" y="1268" font-family="${FONT}" font-size="16" font-weight="600" fill="${C.amber700}" text-anchor="end">vs. old regime</text>`;

  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen 4 — Admin dashboard
// ─────────────────────────────────────────────────────────────────────────────

function screenAdminDashboard() {
  let s = sidebar({ activeId: 'dashboard', isAdmin: true });
  s += topBar({ title: 'HR Dashboard', subtitle: 'Acme Corp · 248 employees' });
  s += pageBg();

  const x0 = SIDEBAR_W + 50;
  const w = REF_W - SIDEBAR_W - 100;

  // KPI row
  const kpis = [
    { label: 'Total employees', value: '248', delta: '+12 this month', deltaColor: C.green700, bg: C.indigo100, fg: C.indigo600 },
    { label: 'Present today', value: '231', delta: '93.1% attendance', deltaColor: C.green700, bg: C.green100, fg: C.green700 },
    { label: 'Pending approvals', value: '8', delta: '3 high priority', deltaColor: C.amber700, bg: C.amber100, fg: C.amber700 },
    { label: 'Open tickets', value: '4', delta: 'Avg 2.1 h SLA', deltaColor: C.slate500, bg: C.red100, fg: C.red700 },
  ];
  const cardW = (w - 30 * 3) / 4;
  kpis.forEach((k, i) => {
    const x = x0 + i * (cardW + 30);
    s += `<rect x="${x}" y="150" width="${cardW}" height="220" rx="20" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
    s += `<rect x="${x + 30}" y="180" width="64" height="64" rx="16" fill="${k.bg}"/>`;
    s += `<rect x="${x + 52}" y="202" width="20" height="20" fill="${k.fg}" rx="4"/>`;
    s += `<text x="${x + 30}" y="295" font-family="${FONT}" font-size="44" font-weight="800" fill="${C.slate900}">${k.value}</text>`;
    s += `<text x="${x + 30}" y="328" font-family="${FONT}" font-size="18" font-weight="600" fill="${C.slate700}">${k.label}</text>`;
    s += `<text x="${x + 30}" y="354" font-family="${FONT}" font-size="14" font-weight="500" fill="${k.deltaColor}">${k.delta}</text>`;
  });

  // Attendance chart (left, big) + Approval queue (right)
  const leftW = w * 0.6 - 20;
  const rightW = w * 0.4 - 20;
  const colY = 410;
  const colH = REF_H - 460;

  s += `<rect x="${x0}" y="${colY}" width="${leftW}" height="${colH}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${x0 + 40}" y="${colY + 50}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Attendance trend</text>`;
  s += `<text x="${x0 + 40}" y="${colY + 80}" font-family="${FONT}" font-size="15" font-weight="400" fill="${C.slate500}">Last 14 days · Present / Late / Absent</text>`;

  // Legend
  s += `<circle cx="${x0 + leftW - 280}" cy="${colY + 60}" r="8" fill="${C.green500}"/>`;
  s += `<text x="${x0 + leftW - 264}" y="${colY + 66}" font-family="${FONT}" font-size="14" fill="${C.slate700}">Present</text>`;
  s += `<circle cx="${x0 + leftW - 180}" cy="${colY + 60}" r="8" fill="${C.amber500}"/>`;
  s += `<text x="${x0 + leftW - 164}" y="${colY + 66}" font-family="${FONT}" font-size="14" fill="${C.slate700}">Late</text>`;
  s += `<circle cx="${x0 + leftW - 110}" cy="${colY + 60}" r="8" fill="${C.red500}"/>`;
  s += `<text x="${x0 + leftW - 94}" y="${colY + 66}" font-family="${FONT}" font-size="14" fill="${C.slate700}">Absent</text>`;

  // Stacked bars
  const chX = x0 + 60;
  const chY = colY + 120;
  const chW = leftW - 120;
  const chH = colH - 200;
  const days = 14;
  const dayLabels = ['4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17'];
  const dataPct = [
    [82, 12, 6], [88, 8, 4], [85, 10, 5], [90, 6, 4], [86, 10, 4],
    [50, 0, 0], [40, 0, 0], // weekend
    [89, 7, 4], [92, 5, 3], [88, 9, 3], [94, 4, 2], [91, 6, 3],
    [55, 0, 0], [93, 5, 2],
  ];
  const barGap = chW / days;

  // Grid lines
  [0, 0.25, 0.5, 0.75, 1].forEach((p) => {
    const y = chY + chH * (1 - p);
    s += `<line x1="${chX}" y1="${y}" x2="${chX + chW}" y2="${y}" stroke="${C.slate100}" stroke-width="1" stroke-dasharray="4 4"/>`;
    s += `<text x="${chX - 12}" y="${y + 5}" font-family="${FONT}" font-size="13" fill="${C.slate400}" text-anchor="end">${Math.round(p * 100)}</text>`;
  });

  dataPct.forEach((day, i) => {
    const total = day[0] + day[1] + day[2];
    if (total === 0) return;
    const bx = chX + i * barGap + barGap * 0.18;
    const bw = barGap * 0.64;
    const totalH = (total / 100) * chH;
    const greenH = (day[0] / 100) * chH;
    const amberH = (day[1] / 100) * chH;
    const redH = (day[2] / 100) * chH;
    let y = chY + chH - totalH;
    s += `<rect x="${bx}" y="${y}" width="${bw}" height="${greenH}" rx="0" fill="${C.green500}"/>`;
    y += greenH;
    if (amberH > 0) s += `<rect x="${bx}" y="${y}" width="${bw}" height="${amberH}" fill="${C.amber500}"/>`;
    y += amberH;
    if (redH > 0) s += `<rect x="${bx}" y="${y}" width="${bw}" height="${redH}" fill="${C.red500}"/>`;
  });

  dayLabels.forEach((d, i) => {
    s += `<text x="${chX + i * barGap + barGap / 2}" y="${chY + chH + 30}" font-family="${FONT}" font-size="14" font-weight="500" fill="${C.slate500}" text-anchor="middle">${d}</text>`;
  });
  s += `<text x="${chX + chW / 2}" y="${chY + chH + 65}" font-family="${FONT}" font-size="14" font-weight="500" fill="${C.slate400}" text-anchor="middle">May 2026</text>`;

  // Approval queue
  const rx = x0 + leftW + 40;
  s += `<rect x="${rx}" y="${colY}" width="${rightW}" height="${colH}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${rx + 30}" y="${colY + 50}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Approval queue</text>`;
  s += `<rect x="${rx + rightW - 90}" y="${colY + 30}" width="60" height="32" rx="16" fill="${C.gold}"/>`;
  s += `<text x="${rx + rightW - 60}" y="${colY + 52}" font-family="${FONT}" font-size="14" font-weight="700" fill="${C.white}" text-anchor="middle">8</text>`;

  const approvals = [
    { initial: 'RK', name: 'Rohit Kumar', type: 'Annual leave', dates: '20–22 May', tag: 'HIGH', tagBg: C.red100, tagFg: C.red700 },
    { initial: 'SN', name: 'Sneha Nair', type: 'WFH', dates: '19 May', tag: 'MED', tagBg: C.amber100, tagFg: C.amber700 },
    { initial: 'VM', name: 'Vivek Menon', type: 'Sick leave', dates: '17 May', tag: 'HIGH', tagBg: C.red100, tagFg: C.red700 },
    { initial: 'AK', name: 'Anjali Kapoor', type: 'Reimbursement', dates: '₹ 4,820', tag: 'LOW', tagBg: C.indigo100, tagFg: C.indigo600 },
    { initial: 'DS', name: 'Deepak Singh', type: 'Comp-off', dates: '24 May', tag: 'MED', tagBg: C.amber100, tagFg: C.amber700 },
  ];
  approvals.forEach((a, i) => {
    const y = colY + 110 + i * 130;
    s += `<rect x="${rx + 30}" y="${y}" width="${rightW - 60}" height="110" rx="14" fill="${C.slate50}"/>`;
    s += `<circle cx="${rx + 70}" cy="${y + 55}" r="26" fill="${C.indigo600}"/>`;
    s += `<text x="${rx + 70}" y="${y + 63}" font-family="${FONT}" font-size="16" font-weight="700" fill="${C.white}" text-anchor="middle">${a.initial}</text>`;
    s += `<text x="${rx + 110}" y="${y + 48}" font-family="${FONT}" font-size="18" font-weight="600" fill="${C.slate900}">${a.name}</text>`;
    s += `<text x="${rx + 110}" y="${y + 74}" font-family="${FONT}" font-size="14" font-weight="400" fill="${C.slate500}">${a.type} · ${a.dates}</text>`;
    s += `<rect x="${rx + rightW - 100}" y="${y + 40}" width="60" height="26" rx="13" fill="${a.tagBg}"/>`;
    s += `<text x="${rx + rightW - 70}" y="${y + 58}" font-family="${FONT}" font-size="12" font-weight="700" fill="${a.tagFg}" text-anchor="middle">${a.tag}</text>`;
    // Approve / reject buttons row
    s += `<rect x="${rx + rightW - 180}" y="${y + 75}" width="60" height="26" rx="13" fill="${C.green100}"/>`;
    s += `<text x="${rx + rightW - 150}" y="${y + 93}" font-family="${FONT}" font-size="12" font-weight="700" fill="${C.green700}" text-anchor="middle">APPROVE</text>`;
    s += `<rect x="${rx + rightW - 110}" y="${y + 75}" width="60" height="26" rx="13" fill="${C.red100}"/>`;
    s += `<text x="${rx + rightW - 80}" y="${y + 93}" font-family="${FONT}" font-size="12" font-weight="700" fill="${C.red700}" text-anchor="middle">REJECT</text>`;
  });

  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen 5 — Settings · Security & privacy
// ─────────────────────────────────────────────────────────────────────────────

function screenSettings() {
  let s = sidebar({ activeId: 'settings' });
  s += topBar({ title: 'Settings', subtitle: 'Security, privacy and account' });
  s += pageBg();

  const x0 = SIDEBAR_W + 50;
  const w = REF_W - SIDEBAR_W - 100;
  const leftW = w * 0.62 - 20;
  const rightW = w * 0.38 - 20;
  const colY = 150;
  const colH = REF_H - 200;

  // Left column — Security card
  s += `<rect x="${x0}" y="${colY}" width="${leftW}" height="${colH}" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;

  // Section: Security
  s += `<rect x="${x0 + 40}" y="${colY + 40}" width="64" height="64" rx="16" fill="${C.indigo100}"/>`;
  s += `<rect x="${x0 + 60}" y="${colY + 60}" width="24" height="20" rx="3" fill="none" stroke="${C.indigo600}" stroke-width="3"/>`;
  s += `<path d="M ${x0 + 64} ${colY + 60} v -8 a 8 8 0 0 1 16 0 v 8" fill="none" stroke="${C.indigo600}" stroke-width="3"/>`;
  s += `<text x="${x0 + 130}" y="${colY + 75}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Security</text>`;
  s += `<text x="${x0 + 130}" y="${colY + 102}" font-family="${FONT}" font-size="16" font-weight="400" fill="${C.slate500}">Protect your account and device</text>`;

  const securityItems = [
    { title: 'Biometric app lock', sub: 'Face ID / Fingerprint required on launch', on: true },
    { title: 'Auto sign-out', sub: 'After 15 minutes of inactivity', on: true },
    { title: 'Login notifications', sub: 'Alert me when a new device signs in', on: true },
    { title: 'Two-factor authentication', sub: 'OTP via email · Recommended', on: false },
  ];
  securityItems.forEach((item, i) => {
    const y = colY + 150 + i * 110;
    s += `<line x1="${x0 + 40}" y1="${y}" x2="${x0 + leftW - 40}" y2="${y}" stroke="${C.slate100}" stroke-width="1"/>`;
    s += `<text x="${x0 + 40}" y="${y + 48}" font-family="${FONT}" font-size="19" font-weight="600" fill="${C.slate900}">${item.title}</text>`;
    s += `<text x="${x0 + 40}" y="${y + 76}" font-family="${FONT}" font-size="15" font-weight="400" fill="${C.slate500}">${item.sub}</text>`;
    const tx = x0 + leftW - 110;
    const ty = y + 36;
    if (item.on) {
      s += `<rect x="${tx}" y="${ty}" width="64" height="34" rx="17" fill="${C.green500}"/>`;
      s += `<circle cx="${tx + 47}" cy="${ty + 17}" r="13" fill="${C.white}"/>`;
    } else {
      s += `<rect x="${tx}" y="${ty}" width="64" height="34" rx="17" fill="${C.slate200}"/>`;
      s += `<circle cx="${tx + 17}" cy="${ty + 17}" r="13" fill="${C.white}"/>`;
    }
  });

  // Section: Legal
  const legalY = colY + 640;
  s += `<rect x="${x0 + 40}" y="${legalY}" width="64" height="64" rx="16" fill="${C.amber100}"/>`;
  s += `<rect x="${x0 + 60}" y="${legalY + 18}" width="24" height="28" rx="3" fill="none" stroke="${C.amber700}" stroke-width="3"/>`;
  s += `<line x1="${x0 + 66}" y1="${legalY + 30}" x2="${x0 + 78}" y2="${legalY + 30}" stroke="${C.amber700}" stroke-width="2.5"/>`;
  s += `<line x1="${x0 + 66}" y1="${legalY + 38}" x2="${x0 + 78}" y2="${legalY + 38}" stroke="${C.amber700}" stroke-width="2.5"/>`;
  s += `<text x="${x0 + 130}" y="${legalY + 35}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}">Legal</text>`;
  s += `<text x="${x0 + 130}" y="${legalY + 62}" font-family="${FONT}" font-size="16" font-weight="400" fill="${C.slate500}">Policies, terms and licenses</text>`;

  const legalItems = ['Privacy Policy', 'Terms of Service', 'Account deletion', 'Open-source licenses'];
  legalItems.forEach((item, i) => {
    const y = legalY + 110 + i * 70;
    s += `<line x1="${x0 + 40}" y1="${y}" x2="${x0 + leftW - 40}" y2="${y}" stroke="${C.slate100}" stroke-width="1"/>`;
    s += `<text x="${x0 + 40}" y="${y + 42}" font-family="${FONT}" font-size="18" font-weight="500" fill="${C.slate900}">${item}</text>`;
    s += `<polyline points="${x0 + leftW - 56},${y + 32} ${x0 + leftW - 48},${y + 40} ${x0 + leftW - 56},${y + 48}" fill="none" stroke="${C.slate400}" stroke-width="2.5"/>`;
  });

  // Right column — Profile + danger zone
  const rx = x0 + leftW + 40;

  // Profile card
  s += `<rect x="${rx}" y="${colY}" width="${rightW}" height="380" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<circle cx="${rx + rightW / 2}" cy="${colY + 130}" r="80" fill="${C.gold}"/>`;
  s += `<text x="${rx + rightW / 2}" y="${colY + 148}" font-family="${FONT}" font-size="48" font-weight="800" fill="${C.white}" text-anchor="middle">AA</text>`;
  s += `<text x="${rx + rightW / 2}" y="${colY + 250}" font-family="${FONT}" font-size="24" font-weight="700" fill="${C.slate900}" text-anchor="middle">Aarav Agarwal</text>`;
  s += `<text x="${rx + rightW / 2}" y="${colY + 280}" font-family="${FONT}" font-size="16" font-weight="400" fill="${C.slate500}" text-anchor="middle">Software Engineer · ENG-1042</text>`;
  s += `<rect x="${rx + rightW / 2 - 90}" y="${colY + 310}" width="180" height="44" rx="22" fill="${C.indigo50}"/>`;
  s += `<text x="${rx + rightW / 2}" y="${colY + 338}" font-family="${FONT}" font-size="16" font-weight="600" fill="${C.indigo600}" text-anchor="middle">Edit profile</text>`;

  // Privacy summary card
  const pcY = colY + 410;
  s += `<rect x="${rx}" y="${pcY}" width="${rightW}" height="380" rx="18" fill="${C.white}" stroke="${C.slate200}" stroke-width="1.5"/>`;
  s += `<text x="${rx + 30}" y="${pcY + 50}" font-family="${FONT}" font-size="22" font-weight="700" fill="${C.slate900}">Your data, your control</text>`;
  s += `<text x="${rx + 30}" y="${pcY + 80}" font-family="${FONT}" font-size="15" font-weight="400" fill="${C.slate500}">No ads · No selling · No tracking</text>`;

  const promises = [
    { icon: C.green500, text: 'End-to-end TLS 1.2+ encryption' },
    { icon: C.green500, text: 'Tokens stored in secure keystore' },
    { icon: C.green500, text: 'You can delete your account anytime' },
    { icon: C.green500, text: 'GDPR &amp; DPDP Act compliant' },
  ];
  promises.forEach((p, i) => {
    const y = pcY + 130 + i * 55;
    s += `<circle cx="${rx + 50}" cy="${y - 4}" r="14" fill="${C.green100}"/>`;
    s += `<polyline points="${rx + 43},${y - 4} ${rx + 48},${y + 1} ${rx + 57},${y - 9}" fill="none" stroke="${C.green700}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<text x="${rx + 80}" y="${y + 2}" font-family="${FONT}" font-size="16" font-weight="500" fill="${C.slate700}">${p.text}</text>`;
  });

  // Danger zone
  const dzY = colY + 820;
  s += `<rect x="${rx}" y="${dzY}" width="${rightW}" height="${REF_H - 200 - 820 - 40}" rx="18" fill="${C.red100}" stroke="${C.red500}" stroke-width="1.5"/>`;
  s += `<text x="${rx + 30}" y="${dzY + 50}" font-family="${FONT}" font-size="20" font-weight="700" fill="${C.red700}">Danger zone</text>`;
  s += `<text x="${rx + 30}" y="${dzY + 80}" font-family="${FONT}" font-size="14" font-weight="400" fill="${C.red700}">Permanently delete your account and data</text>`;
  s += `<rect x="${rx + 30}" y="${dzY + 110}" width="${rightW - 60}" height="56" rx="14" fill="${C.red500}"/>`;
  s += `<text x="${rx + rightW / 2}" y="${dzY + 146}" font-family="${FONT}" font-size="18" font-weight="700" fill="${C.white}" text-anchor="middle">Delete my account</text>`;

  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// Render
// ─────────────────────────────────────────────────────────────────────────────

const SCREENS = [
  { slug: 'dashboard', build: screenDashboard },
  { slug: 'leave', build: screenLeave },
  { slug: 'payslip', build: screenPayslip },
  { slug: 'admin-dashboard', build: screenAdminDashboard },
  { slug: 'settings', build: screenSettings },
];

async function run() {
  for (const size of SIZES) {
    const dir = path.join(outBase, size.name);
    fs.mkdirSync(dir, { recursive: true });
  }

  for (let i = 0; i < SCREENS.length; i++) {
    const { slug, build } = SCREENS[i];
    const svg = wrap(build());
    const n = String(i + 1).padStart(2, '0');

    for (const size of SIZES) {
      const file = path.join(outBase, size.name, `tablet-${n}-${slug}.png`);
      await sharp(Buffer.from(svg))
        .resize(size.width, size.height, { fit: 'fill' })
        .flatten({ background: '#FFFFFF' })
        .png({ compressionLevel: 9 })
        .toFile(file);
      const meta = await sharp(file).metadata();
      console.log(`  ${path.relative(projectRoot, file)} — ${meta.width}×${meta.height}`);
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
