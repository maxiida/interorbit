// Fictional people used by demo mode: owners, members, approval requesters and the signed-in user.
// Avatars are generated locally as SVG data URIs, so the demo makes no external requests.

export interface MockPerson {
  id: string;
  displayName: string;
  role: 'HQ' | 'REGION' | 'LOCAL';
  region: string;
  localOffice: string;
  positionName: string;
  email: string;
  mobilePhone: string;
  leaderName: string;
  isActive: boolean;
  avatar: string;
}

// Flat-colour "blob creature" avatars: a fuzzy/cloud/flower body made of overlapping circles,
// oval eyes, on a bold solid backdrop. Colours, body shape, gaze and eye style all
// vary per person (seeded, so every reload draws the same face), to keep people easy to tell apart.

const INK = '#111111';

// [backdrop, body, eyes, pupils] — one pairing per person, each with strong body/backdrop contrast.
// Backdrops must stay light: the app is dark, so a dark backdrop disappears into it.
const PALETTES: Array<[string, string, string, string]> = (
  [
    ['#5ee3ff', '#111111'], ['#ffef5c', '#2b2d8f'], ['#f59cf5', '#4a148c'], ['#ffb37a', '#fff6e0'],
    ['#19ec7c', '#0b3d2e'], ['#ffef5c', '#ff4d4d'], ['#c6f432', '#111111'], ['#ffd6e7', '#e6197f'],
    ['#9fc2ff', '#ffffff'], ['#ffa3c4', '#7a1f3d'], ['#c6f432', '#6a2cff'], ['#7af0c8', '#0f5c55'],
    ['#ffb37a', '#1e3a8a'], ['#d9ff4d', '#7b3fe4'], ['#fff1c9', '#ff6a00'], ['#ff9d9d', '#3b0a0a'],
    ['#fff1a8', '#1fb6ff'], ['#ffc93d', '#ffffff'], ['#d7f7ff', '#1763ff'], ['#ffe14d', '#e0218a'],
    ['#e9e2ff', '#111111'], ['#ffd2b8', '#12805c'], ['#b9c6ff', '#5b0f5e'], ['#ffc85c', '#4a2c17'],
    ['#c9ffd9', '#009e7a'], ['#ffb8e8', '#5b21b6'],
  ] as Array<[string, string]>
).map(([bg, body]) => {
  // Pale bodies get dark eyes, dark and saturated bodies get white eyes.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(body.slice(i, i + 2), 16));
  const pale = r * 0.299 + g * 0.587 + b * 0.114 > 160;
  return [bg, body, pale ? INK : '#ffffff', pale ? '#ffffff' : INK];
});

function rng(seed: number) {
  let t = seed * 2654435761 + 1013904223;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

type Circle = [number, number, number];
const ring = (cx: number, cy: number, n: number, dist: number, r: number, rot: number, sx = 1, sy = 1): Circle[] =>
  Array.from({ length: n }, (_, k) => {
    const a = rot + (k / n) * Math.PI * 2;
    return [cx + Math.cos(a) * dist * sx, cy + Math.sin(a) * dist * sy, r] as Circle;
  });

// Each body returns its circles plus the radius of its solid core (where the eyes can sit).
const BODIES: Array<(cx: number, cy: number, R: number, rnd: () => number) => { c: Circle[]; core: number }> = [
  // flower: big petals around a core
  (cx, cy, R, rnd) => ({ c: [[cx, cy, R * 0.62], ...ring(cx, cy, 5 + Math.floor(rnd() * 3), R * 0.58, R * 0.42, rnd() * 6)], core: R * 0.62 }),
  // fuzzy ball: many small bumps
  (cx, cy, R, rnd) => ({ c: [[cx, cy, R * 0.8], ...ring(cx, cy, 13 + Math.floor(rnd() * 5), R * 0.8, R * 0.2, rnd())], core: R * 0.8 }),
  // lumpy cloud: irregular lobes
  (cx, cy, R, rnd) => {
    const n = 4 + Math.floor(rnd() * 3);
    const c: Circle[] = [[cx, cy, R * 0.58]];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.8;
      const r = R * (0.32 + rnd() * 0.18);
      const d = Math.min(R - r, R * 0.58 + r * 0.5);
      c.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, r]);
    }
    return { c, core: R * 0.58 };
  },
  // hairy: dense ring of tiny tufts
  (cx, cy, R, rnd) => ({ c: [[cx, cy, R * 0.86], ...ring(cx, cy, 24, R * 0.88, R * 0.12, rnd())], core: R * 0.86 }),
  // tall bean with bumps
  (cx, cy, R, rnd) => ({
    c: [[cx, cy - R * 0.3, R * 0.56], [cx, cy + R * 0.3, R * 0.56], ...ring(cx, cy, 8, R * 0.62, R * 0.3, rnd(), 0.7, 1.05)],
    core: R * 0.5,
  }),
  // wide puff
  (cx, cy, R, rnd) => ({
    c: [[cx - R * 0.35, cy, R * 0.55], [cx + R * 0.35, cy, R * 0.55], ...ring(cx, cy, 7, R * 0.62, R * 0.34, rnd(), 1.15, 0.72)],
    core: R * 0.55,
  }),
  // big round with three chunky bumps on top
  (cx, cy, R, rnd) => ({
    c: [[cx, cy + R * 0.1, R * 0.82], ...[-0.55, 0, 0.55].map((dx) => [cx + dx * R, cy - R * 0.62 - rnd() * 3, R * 0.3] as Circle)],
    core: R * 0.75,
  }),
];

const EYE = '__eye__';
const PUPIL = '__pupil__';

const oval = (x: number, y: number, rx: number, ry: number, fill = EYE) =>
  `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}"/>`;

// Eye styles, placed around (ex, ey) inside the core; g = sideways gaze in -1..1.
const EYE_STYLES: Array<(ex: number, ey: number, s: number, g: number) => string> = [
  (ex, ey, s) => oval(ex - s * 1.1, ey, s * 0.8, s * 1.15) + oval(ex + s * 1.1, ey, s * 0.8, s * 1.15),
  (ex, ey, s) => oval(ex - s * 0.75, ey, s * 0.55, s * 0.8) + oval(ex + s * 0.75, ey, s * 0.55, s * 0.8),
  (ex, ey, s) => oval(ex - s * 1.6, ey, s, s * 1.4) + oval(ex + s * 1.6, ey, s, s * 1.4),
  (ex, ey, s) => oval(ex - s * 1.7, ey + s * 0.3, s * 0.65, s * 0.95) + oval(ex, ey - s * 0.5, s * 0.65, s * 0.95) + oval(ex + s * 1.7, ey + s * 0.3, s * 0.65, s * 0.95),
  (ex, ey, s, g) => oval(ex, ey, s * 1.5, s * 1.7) + oval(ex + g * s * 0.6, ey + s * 0.2, s * 0.7, s * 0.8, PUPIL),
  (ex, ey, s, g) => [-1, 1].map((d) => oval(ex + d * s * 1.3, ey, s * 0.95, s * 1.15) + oval(ex + d * s * 1.3 + g * s * 0.45, ey + s * 0.25, s * 0.45, s * 0.55, PUPIL)).join(''),
  (ex, ey, s) => oval(ex - s * 1.1, ey - s * 0.5, s * 0.75, s * 1.1) + oval(ex + s * 1.1, ey + s * 0.4, s * 0.75, s * 1.1),
];

export function buildAvatar(seed: number): string {
  const rnd = rng(seed + 11);
  const [bg, ink, eye, pupil] = PALETTES[seed % PALETTES.length];
  const R = 33 + rnd() * 4;
  const { c, core } = BODIES[seed % BODIES.length](48, 48, R, rnd);
  const g = rnd() * 2 - 1;
  const s = 4.6 + rnd() * 1.6;
  const ex = 48 + g * core * 0.3;
  const ey = 48 - core * (0.1 + rnd() * 0.25);
  const body = c.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}"/>`).join('');
  const eyes = EYE_STYLES[(seed * 3 + Math.floor(seed / BODIES.length)) % EYE_STYLES.length](ex, ey, s, g)
    .replaceAll(EYE, eye)
    .replaceAll(PUPIL, pupil);

  // Avatar frames are circular: centre the body's actual bounds on the circle's centre and
  // scale it so its farthest point sits at the same radius for everyone.
  const mid = (lo: number[], hi: number[]) => (Math.min(...lo) + Math.max(...hi)) / 2;
  const mx = mid(c.map(([x, , r]) => x - r), c.map(([x, , r]) => x + r));
  const my = mid(c.map(([, y, r]) => y - r), c.map(([, y, r]) => y + r));
  const k = 36 / Math.max(...c.map(([x, y, r]) => Math.hypot(x - mx, y - my) + r));
  const fit = `translate(48 48) scale(${k.toFixed(3)}) translate(${(-mx).toFixed(1)} ${(-my).toFixed(1)})`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="${bg}"/>`
    + `<g transform="${fit}"><g fill="${ink}">${body}</g>${eyes}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

type Row = [string, MockPerson['role'], string, string, string, boolean?];

const HQ_ADMIN = 'Jason Ward';

// [name, role, region, office, position, inactive]
const ROWS: Row[] = [
  [HQ_ADMIN, 'HQ', '', '', 'Director of Public Affairs'],
  ['Priya Raman', 'REGION', 'California', '', 'Regional Director'],
  ['James Carter', 'LOCAL', 'California', 'Los Angeles Office', 'Government Relations Manager'],
  ['Emily Chen', 'LOCAL', 'California', 'San Francisco Office', 'Public Affairs Lead'],
  ['Michael Rivera', 'LOCAL', 'California', 'San Diego Office', 'Community Relations Manager'],
  ['Victor Lane', 'LOCAL', 'California', 'Los Angeles Office', 'Policy Analyst'],
  ['Adam Fisher', 'LOCAL', 'California', 'San Francisco Office', 'Media Relations Specialist'],
  ['Daniel Brooks', 'REGION', 'Texas', 'Houston Office', 'Regional Director'],
  ['Chloe Sanders', 'LOCAL', 'Texas', 'Dallas Office', 'Public Affairs Specialist'],
  ['Ryan Mitchell', 'REGION', 'New York', 'New York City Office', 'Regional Director'],
  ['Nathan Price', 'LOCAL', 'Florida', 'Orlando Office', 'Government Relations Manager'],
  ['Olivia Bennett', 'REGION', 'Illinois', 'Chicago Office', 'Regional Director'],
  ['Tyler Morgan', 'LOCAL', 'Pennsylvania', 'Philadelphia Office', 'Public Affairs Lead'],
  ['Hannah Reed', 'LOCAL', 'New Jersey', 'Newark Office', 'Community Relations Manager'],
  ['Justin Bell', 'LOCAL', 'Washington', 'Seattle Office', 'Media Relations Specialist', true],
  ['Grace Howard', 'LOCAL', 'New England', 'Hartford Office', 'Government Relations Manager'],
  ['Alexandra Reyes', 'LOCAL', 'New England', 'Boston Office', 'Policy Analyst'],
  ['Rachel Cooper', 'LOCAL', 'Mid-Atlantic', 'Baltimore Office', 'Public Affairs Lead'],
  ['Sarah Thompson', 'REGION', 'Mid-Atlantic', 'Washington, DC Office', 'Regional Director'],
  ['Eric Hughes', 'LOCAL', 'Southeast', 'Charlotte Office', 'Government Relations Manager'],
  ['Megan Ross', 'LOCAL', 'Southeast', 'Charlotte Office', 'Public Affairs Specialist'],
  ['Brian Foster', 'LOCAL', 'Great Lakes', 'Columbus Office', 'Community Relations Manager'],
  ['Laura Simmons', 'LOCAL', 'Great Lakes', 'Detroit Office', 'Media Relations Specialist'],
  ['Natalie Gray', 'LOCAL', 'Central Plains', 'Kansas City Office', 'Public Affairs Lead'],
  ['Kevin Walsh', 'LOCAL', 'Mountain West', 'Denver Office', 'Government Relations Manager'],
  ['Gregory Hayes', 'LOCAL', 'Oregon', 'Portland Office', 'Policy Analyst'],
];

// These two traded roles but keep their original faces.
const AVATAR_SEED: Record<string, number> = { 'Jason Ward': 16, 'Alexandra Reyes': 0 };

export const MOCK_PEOPLE: MockPerson[] = ROWS.map(([name, role, region, office, position, inactive], i) => ({
  id: `EMP${String(i).padStart(6, '0')}`,
  displayName: name,
  role,
  region,
  localOffice: office,
  positionName: position,
  email: `${name.toLowerCase().replace(' ', '.')}@interorbit.example`,
  mobilePhone: `(555) 010-${String(100 + i).padStart(4, '0')}`,
  leaderName: role === 'HQ' ? '' : HQ_ADMIN,
  isActive: !inactive,
  avatar: buildAvatar(AVATAR_SEED[name] ?? i),
}));

export const MOCK_HQ_ADMIN = MOCK_PEOPLE[0];
export const MOCK_REGION_ADMIN = MOCK_PEOPLE[1];

/** Look up by employee ID or display name (mock records store owners by name). */
export function findMockPerson(key: string): MockPerson | undefined {
  // The demo session itself is signed in with id 0 / username "demo".
  if (key === '0' || key === 'demo') return MOCK_HQ_ADMIN;
  return MOCK_PEOPLE.find((p) => p.id === key || p.displayName === key);
}
