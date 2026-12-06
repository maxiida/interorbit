import { findDemoOffice } from './offices';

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
  /** Has a sign-in account (all HQ and region staff; at most 3 local accounts per office). Everyone else is a directory-only employee. */
  hasAccount: boolean;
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

// Staff list: [name, office, title, flags]. Region comes from the office (see ./offices).
// Flags: R = regional director, D = deputy regional director, L = office lead, X = no longer active.
// The first 26 rows are the original demo accounts: keep their order so their IDs and faces stay the same.
type Row = [name: string, office: string, title: string, flags?: string];

const HQ_ADMIN = 'Jason Ward';
const RD = 'Regional Director, Public Affairs';

const ROWS: Row[] = [
  [HQ_ADMIN, 'HQ', 'Director of Public Affairs'],
  ['Priya Raman', 'Sacramento Office', RD, 'R'],
  ['James Carter', 'Los Angeles Office', 'Public Affairs Manager', 'L'],
  ['Emily Chen', 'San Francisco Office', 'Public Affairs Lead', 'L'],
  ['Michael Rivera', 'San Diego Office', 'Community Relations Manager', 'L'],
  ['Victor Lane', 'Los Angeles Office', 'Policy Analyst'],
  ['Adam Fisher', 'San Francisco Office', 'Media Relations Specialist'],
  ['Daniel Brooks', 'Houston Office', RD, 'R'],
  ['Chloe Sanders', 'Dallas Office', 'Public Affairs Specialist'],
  ['Ryan Mitchell', 'New York City Office', RD, 'R'],
  ['Nathan Price', 'Orlando Office', 'External Affairs Manager', 'L'],
  ['Olivia Bennett', 'Chicago Office', RD, 'R'],
  ['Tyler Morgan', 'Philadelphia Office', 'Public Affairs Lead', 'L'],
  ['Hannah Reed', 'Newark Office', 'Community Relations Manager', 'L'],
  ['Justin Bell', 'Seattle Office', 'Media Relations Specialist', 'X'],
  ['Grace Howard', 'Hartford Office', 'Office Lead, Public Affairs', 'L'],
  ['Alexandra Reyes', 'Boston Office', 'Policy Analyst'],
  ['Rachel Cooper', 'Baltimore Office', 'Public Affairs Lead', 'L'],
  ['Sarah Thompson', 'Washington, DC Office', RD, 'R'],
  ['Eric Hughes', 'Charlotte Office', 'Stakeholder Relations Manager', 'L'],
  ['Megan Ross', 'Charlotte Office', 'Public Affairs Specialist'],
  ['Brian Foster', 'Columbus Office', 'Community Relations Manager', 'L'],
  ['Laura Simmons', 'Detroit Office', 'Media Relations Specialist'],
  ['Natalie Gray', 'Kansas City Office', 'Public Affairs Lead', 'L'],
  ['Kevin Walsh', 'Denver Office', 'Corporate Affairs Manager', 'L'],
  ['Gregory Hayes', 'Portland Office', 'Policy Analyst'],

  // HQ (San Jose)
  ['Olivia Chen', 'HQ', 'Vice President, Corporate & Public Affairs'],
  ['Marcus Hale', 'HQ', 'Senior Director, Trade & Policy'],
  ['Grace Liu', 'HQ', 'Director, Investor Relations & Communications'],
  ['Hector Villanueva', 'HQ', 'Director, Corporate Communications'],
  ['Nicole Albright', 'HQ', 'Senior Manager, Regional Engagement'],
  ['Samuel Okafor', 'HQ', 'Senior Policy Counsel'],
  ['Rebecca Lindqvist', 'HQ', 'Manager, Export Controls & Trade Compliance'],
  ['Benjamin Ortiz', 'HQ', 'Policy Analyst, Technology & AI'],
  ['Ashley Nguyen', 'HQ', 'Senior Manager, Media Relations'],
  ['Kyle Brennan', 'HQ', 'Manager, Executive Communications'],
  ['Monica Feldman', 'HQ', 'Senior Manager, Investor Relations'],
  ['Arjun Mehta', 'HQ', 'Program Manager, Public Affairs Operations'],
  ['Tessa Whitaker', 'HQ', 'Analyst, Relationship Data & Insights'],
  ['Lauren Kowalski', 'HQ', 'Executive Assistant to the VP'],

  // California
  ['Carlos Mendoza', 'Los Angeles Office', 'Deputy Regional Director', 'D'],
  ['Sofia Martinez', 'Los Angeles Office', 'Community Relations Manager'],
  ['Kimberly Tran', 'Los Angeles Office', 'Media Relations Specialist'],
  ['DeShawn Harris', 'Los Angeles Office', 'Labor & Workforce Programs Manager'],
  ['Angela Ruiz', 'Los Angeles Office', 'Public Affairs Coordinator'],
  ['Raj Patel', 'San Francisco Office', 'Senior Manager, Regulatory Affairs'],
  ['Hannah Goldberg', 'San Francisco Office', 'Coalitions Manager'],
  ['Wesley Park', 'San Francisco Office', 'Public Affairs Associate'],
  ['Gabriela Flores', 'San Diego Office', 'Binational Affairs Manager'],
  ['Connor McAllister', 'San Diego Office', 'Public Affairs Specialist'],
  ['Steven Okamoto', 'Sacramento Office', 'Senior Manager, Public Policy', 'L'],
  ['Jessica Alvarez', 'Sacramento Office', 'Public Policy Analyst'],
  ['Melissa Duarte', 'Sacramento Office', 'Public Affairs Coordinator'],
  ['Brandon Pierce', 'Sacramento Office', 'Regulatory Affairs Manager, Energy'],

  // Texas
  ['Courtney Hollis', 'Houston Office', 'Public Affairs Manager', 'L'],
  ['Luis Garza', 'Houston Office', 'Energy Policy Manager'],
  ['Andrea Whitfield', 'Houston Office', 'Community Relations Specialist'],
  ['Bryan Caldwell', 'Dallas Office', 'Public Affairs Manager', 'L'],
  ['Tiffany Moore', 'Dallas Office', 'Media Relations Specialist'],
  ['Deborah Klein', 'Dallas Office', 'Public Affairs Associate', 'X'],
  ['Rebecca Sloan', 'Austin Office', 'Senior Manager, Public Policy', 'L'],
  ['Javier Castillo', 'Austin Office', 'Public Policy Analyst'],
  ['Hunter Bailey', 'Austin Office', 'Economic Development Manager'],
  ['Veronica Salinas', 'San Antonio Office', 'Workforce Programs Manager', 'L'],
  ['Trevor Gibbs', 'San Antonio Office', 'Public Affairs Coordinator'],

  // New York
  ['Samantha Weiss', 'New York City Office', 'Senior Manager, Media Relations', 'L'],
  ['David Rosen', 'New York City Office', 'Investor Relations Manager'],
  ['Keisha Robinson', 'New York City Office', 'Community Relations Manager'],
  ['Liam Fitzgerald', 'New York City Office', 'Public Affairs Associate'],
  ['Christopher Lamb', 'Albany Office', 'Public Policy Manager', 'L'],
  ['Erin Sullivan', 'Albany Office', 'Public Policy Analyst'],
  ['Matthew Zielinski', 'Buffalo Office', 'Public Affairs Manager', 'L'],
  ['Ashley Dombrowski', 'Buffalo Office', 'Community Relations Specialist'],
  ['Paul Fiorentino', 'Rochester Office', 'Public Affairs Manager', 'L'],
  ['Kara Lindstrom', 'Rochester Office', 'Workforce Programs Specialist'],

  // Florida
  ['Maria Lopez', 'Miami Office', RD, 'R'],
  ['Alejandro Vargas', 'Miami Office', 'External Affairs Manager', 'L'],
  ['Camila Rojas', 'Miami Office', 'Spanish-Language Media Manager'],
  ['Jonathan Pierre', 'Miami Office', 'Trade & Logistics Policy Analyst'],
  ['Brittany Coleman', 'Orlando Office', 'Community Relations Specialist'],
  ['Derek Lawson', 'Orlando Office', 'Policy Analyst'],
  ['Stephanie Marsh', 'Tampa Office', 'Public Affairs Manager', 'L'],
  ['Jamal Wright', 'Tampa Office', 'Media Relations Specialist'],
  ['William Hargrove', 'Tallahassee Office', 'Senior Manager, Public Policy', 'L'],
  ['Caroline Ashby', 'Tallahassee Office', 'Public Policy Analyst'],

  // Illinois
  ['Kevin Doyle', 'Chicago Office', 'Office Lead, Public Affairs', 'L'],
  ['Aisha Johnson', 'Chicago Office', 'Community Relations Manager'],
  ['Peter Novak', 'Chicago Office', 'Media Relations Specialist'],
  ['Mei Lin', 'Chicago Office', 'Investor Relations Specialist'],
  ['Jeffrey Hammond', 'Springfield Office', 'Public Policy Manager', 'L'],
  ['Molly Reinhardt', 'Springfield Office', 'Public Policy Analyst'],
  ['Sandeep Rao', 'Naperville Office', 'Research Partnerships Manager', 'L'],
  ['Amanda Kessler', 'Naperville Office', 'Public Affairs Coordinator'],

  // Pennsylvania
  ['Thomas Kearney', 'Philadelphia Office', RD, 'R'],
  ['Danielle Ferraro', 'Philadelphia Office', 'Media Relations Specialist'],
  ['Terrence Hall', 'Philadelphia Office', 'Community Relations Manager'],
  ['Sean McCarthy', 'Pittsburgh Office', 'Public Affairs Manager', 'L'],
  ['Emily Rossi', 'Pittsburgh Office', 'University Partnerships Manager'],
  ['Joseph Kraus', 'Pittsburgh Office', 'Energy Policy Analyst'],
  ['Gary Lutz', 'Pittsburgh Office', 'Senior Policy Advisor', 'X'],
  ['Katherine Yoder', 'Harrisburg Office', 'Public Policy Manager', 'L'],
  ['Ryan Stauffer', 'Harrisburg Office', 'Public Policy Analyst'],

  // New Jersey
  ['Anthony Russo', 'Newark Office', RD, 'R'],
  ['Luis Santiago', 'Newark Office', 'Port & Logistics Policy Manager'],
  ['Tanisha Brown', 'Newark Office', 'Community Relations Specialist'],
  ['Vikram Shah', 'Jersey City Office', 'Public Affairs Manager', 'L'],
  ['Lauren Conti', 'Jersey City Office', 'Business Engagement Specialist'],
  ['Michael DeAngelis', 'Trenton Office', 'Public Policy Manager', 'L'],
  ['Jillian Murphy', 'Trenton Office', 'Regulatory Analyst'],
  ['Elizabeth Hartman', 'Princeton Office', 'Research Partnerships Manager', 'L'],

  // Washington
  ['Jennifer Takahashi', 'Seattle Office', RD, 'R'],
  ['Andrew Kim', 'Seattle Office', 'Stakeholder Relations Manager', 'L'],
  ['Rachel Svensson', 'Seattle Office', 'Media Relations Manager'],
  ['Daniel Yoon', 'Seattle Office', 'Policy Analyst'],
  ['Cody Jensen', 'Spokane Office', 'Public Affairs Manager', 'L'],
  ['Heather Olsen', 'Spokane Office', 'Energy & Utilities Specialist'],
  ['Allison Larsen', 'Olympia Office', 'Public Policy Manager', 'L'],
  ['Tyler Nakamura', 'Olympia Office', 'Public Policy Analyst'],
  ['Priyanka Desai', 'Bellevue Office', 'Business Engagement Manager', 'L'],
  ['Jordan Ellis', 'Bellevue Office', 'Workforce Programs Specialist'],

  // New England
  ['Patrick Donnelly', 'Boston Office', RD, 'R'],
  ['Meredith Cabot', 'Boston Office', 'Corporate Affairs Manager', 'L'],
  ['Omar Haddad', 'Boston Office', 'University Partnerships Manager'],
  ['Claire Robichaud', 'Boston Office', 'Media Relations Specialist'],
  ['Nicholas Petrillo', 'Hartford Office', 'Policy Analyst'],
  ['Sophia Medeiros', 'Providence Office', 'Public Affairs Manager', 'L'],
  ['Ethan Carvalho', 'Providence Office', 'Energy Policy Specialist'],
  ['Brian Gagnon', 'Manchester Office', 'Public Affairs Manager', 'L'],

  // Mid-Atlantic
  ['Charles Pemberton', 'Washington, DC Office', 'Senior Manager, Federal Policy', 'L'],
  ['Danielle Okoro', 'Washington, DC Office', 'Policy Partnerships Manager'],
  ['Michael Chang', 'Washington, DC Office', 'Policy Analyst, Trade'],
  ['Lindsey Abrams', 'Washington, DC Office', 'Coalitions & Associations Manager'],
  ['Darnell Jenkins', 'Baltimore Office', 'Community Relations Manager'],
  ['Catherine Byrd', 'Richmond Office', 'Public Policy Manager', 'L'],
  ['Garrett Lyons', 'Richmond Office', 'Data Center Policy Manager'],
  ['Monique Ellison', 'Annapolis Office', 'Public Policy Manager', 'L'],

  // Southeast
  ['Denise Washington', 'Atlanta Office', RD, 'R'],
  ['Terrell Jackson', 'Atlanta Office', 'Public Affairs Manager', 'L'],
  ['Savannah Pruitt', 'Atlanta Office', 'Public Affairs Specialist'],
  ['Ravi Iyer', 'Atlanta Office', 'University Partnerships Manager'],
  ['Holly Pennington', 'Raleigh Office', 'Public Policy Manager', 'L'],
  ['Corey Battle', 'Raleigh Office', 'Public Policy Analyst'],
  ['Wade Cunningham', 'Nashville Office', 'Public Affairs Manager', 'L'],
  ['Ellie Hensley', 'Nashville Office', 'Energy & Utilities Specialist'],

  // Great Lakes
  ['Mark Kowalczyk', 'Columbus Office', RD, 'R'],
  ['Jasmine Holloway', 'Columbus Office', 'Public Policy Manager'],
  ['Drew Hoffman', 'Columbus Office', 'Data Center Community Manager'],
  ['Kevin O’Neil', 'Detroit Office', 'External Affairs Manager', 'L'],
  ['Rashida Mahmoud', 'Detroit Office', 'Labor Relations Manager'],
  ['Kristin Johansson', 'Minneapolis Office', 'Public Affairs Manager', 'L'],
  ['Abdirahman Hassan', 'Minneapolis Office', 'Community Relations Specialist'],
  ['Scott Brandt', 'Indianapolis Office', 'Public Policy Manager', 'L'],
  ['Kelsey Turner', 'Indianapolis Office', 'Policy Analyst'],
  ['Jacob Wozniak', 'Milwaukee Office', 'Public Affairs Manager', 'L'],

  // Central Plains
  ['Brent Halvorsen', 'Kansas City Office', RD, 'R'],
  ['Darius Freeman', 'Kansas City Office', 'Community Relations Manager'],
  ['Hailey Dawson', 'Kansas City Office', 'Public Affairs Coordinator'],
  ['Matthew Schaefer', 'St. Louis Office', 'Office Lead, Public Affairs', 'L'],
  ['Imani Woods', 'St. Louis Office', 'Policy Analyst'],
  ['Travis Lindquist', 'Omaha Office', 'Public Affairs Manager', 'L'],
  ['Jenna Bauer', 'Omaha Office', 'Energy & Utilities Specialist'],
  ['Cole Bradshaw', 'Oklahoma City Office', 'Public Affairs Manager', 'L'],
  ['Antoine Broussard', 'New Orleans Office', 'Public Affairs Manager', 'L'],
  ['Claire Thibodeaux', 'New Orleans Office', 'Port & Energy Policy Analyst'],

  // Mountain West
  ['Lisa Montoya', 'Denver Office', RD, 'R'],
  ['Molly Schroeder', 'Denver Office', 'Water Policy Manager'],
  ['Isaac Trujillo', 'Denver Office', 'Policy Analyst'],
  ['Gabriel Ochoa', 'Phoenix Office', 'Stakeholder Relations Manager', 'L'],
  ['Dana Whitmore', 'Phoenix Office', 'Community Relations Specialist'],
  ['Spencer Christensen', 'Salt Lake City Office', 'Public Affairs Manager', 'L'],
  ['McKenzie Jorgensen', 'Salt Lake City Office', 'Workforce Programs Specialist'],
  ['Tony Castellanos', 'Las Vegas Office', 'Public Affairs Manager', 'L'],

  // Oregon
  ['Erik Lindgren', 'Portland Office', RD, 'R'],
  ['Amy Nakashima', 'Portland Office', 'Corporate Affairs Manager', 'L'],
  ['Ben Hartley', 'Portland Office', 'Media Relations Specialist'],
  ['Julia Stenberg', 'Salem Office', 'Public Policy Manager', 'L'],
  ['Mason Kline', 'Salem Office', 'Public Policy Analyst'],
  ['Nora Whitcomb', 'Eugene Office', 'University & Community Partnerships Manager', 'L'],
];

// HQ reporting lines; the CEO (Robert Hayes) sits above the roster.
const HQ_MANAGER: Record<string, string> = {
  'Olivia Chen': 'Robert Hayes',
  [HQ_ADMIN]: 'Olivia Chen',
  'Marcus Hale': 'Olivia Chen',
  'Grace Liu': 'Olivia Chen',
  'Hector Villanueva': 'Olivia Chen',
  'Lauren Kowalski': 'Olivia Chen',
  'Nicole Albright': HQ_ADMIN,
  'Arjun Mehta': HQ_ADMIN,
  'Tessa Whitaker': HQ_ADMIN,
  'Samuel Okafor': 'Marcus Hale',
  'Rebecca Lindqvist': 'Marcus Hale',
  'Benjamin Ortiz': 'Marcus Hale',
  'Ashley Nguyen': 'Hector Villanueva',
  'Kyle Brennan': 'Hector Villanueva',
  'Monica Feldman': 'Grace Liu',
};

// These two traded roles but keep their original faces.
const AVATAR_SEED: Record<string, number> = { 'Jason Ward': 16, 'Alexandra Reyes': 0 };

const regionOf = (office: string) => findDemoOffice(office)?.region ?? '';
const directorOf = (region: string) => ROWS.find(([, office, , flags = '']) => flags.includes('R') && regionOf(office) === region)?.[0] ?? HQ_ADMIN;
const leadOf = (office: string) => ROWS.find(([, o, , flags = '']) => o === office && flags.includes('L'))?.[0];

function leaderFor([name, office, , flags = '']: Row): string {
  if (office === 'HQ') return HQ_MANAGER[name] ?? HQ_ADMIN;
  if (flags.includes('R')) return HQ_ADMIN;
  const director = directorOf(regionOf(office));
  if (flags.includes('D') || flags.includes('L')) return director;
  return leadOf(office) ?? director;
}

// Desk numbers: the office's area code plus 555-01xx (0100 is the office main line).
const nextExtension: Record<string, number> = {};
function deskPhone(office: string) {
  const area = findDemoOffice(office)?.areaCode ?? '408';
  nextExtension[area] = (nextExtension[area] ?? 10) + 1;
  return `(${area}) 555-01${String(nextExtension[area]).padStart(2, '0')}`;
}

const emailOf = (name: string) => `${name.toLowerCase().replace(/[’'.]/g, '').replace(/\s+/g, '.')}@interorbit.example`;

// Local accounts per office: the lead first, then staff in list order, up to the product limit of 3.
const MAX_LOCAL_ACCOUNTS_PER_OFFICE = 3;
const accountHolders = new Set<string>();
for (const office of new Set(ROWS.map(([, o]) => o))) {
  const locals = ROWS.filter(([, o, , flags = '']) => o === office && o !== 'HQ' && !/[RD]/.test(flags));
  const ordered = [...locals.filter(([, , , f = '']) => f.includes('L')), ...locals.filter(([, , , f = '']) => !f.includes('L'))];
  // Suspended accounts stay listed but don't use one of the office's slots
  ordered.filter(([, , , f = '']) => f.includes('X')).forEach(([name]) => accountHolders.add(name));
  ordered.filter(([, , , f = '']) => !f.includes('X')).slice(0, MAX_LOCAL_ACCOUNTS_PER_OFFICE).forEach(([name]) => accountHolders.add(name));
}

export const MOCK_PEOPLE: MockPerson[] = ROWS.map((row, i) => {
  const [name, office, position, flags = ''] = row;
  const isHq = office === 'HQ';
  return {
    id: `EMP${String(i).padStart(6, '0')}`,
    displayName: name,
    role: isHq ? 'HQ' : flags.includes('R') || flags.includes('D') ? 'REGION' : 'LOCAL',
    region: isHq ? '' : regionOf(office),
    localOffice: isHq ? '' : office,
    positionName: position,
    email: emailOf(name),
    mobilePhone: deskPhone(office),
    leaderName: leaderFor(row),
    isActive: !flags.includes('X'),
    hasAccount: isHq || /[RD]/.test(flags) || accountHolders.has(name),
    avatar: buildAvatar(AVATAR_SEED[name] ?? i),
  };
});

/** Lead of an office, or the regional director when the office has none. */
export function officeLeadOf(office: string): MockPerson | undefined {
  const name = leadOf(office) ?? directorOf(regionOf(office));
  return MOCK_PEOPLE.find((p) => p.displayName === name);
}

/** The regional director of a region. */
export function regionDirectorOf(region: string): MockPerson | undefined {
  const name = directorOf(region);
  return MOCK_PEOPLE.find((p) => p.displayName === name);
}

export const MOCK_HQ_ADMIN = MOCK_PEOPLE[0];
export const MOCK_REGION_ADMIN = MOCK_PEOPLE[1];

/** Look up by employee ID or display name (mock records store owners by name). */
export function findMockPerson(key: string): MockPerson | undefined {
  // The demo session itself is signed in with id 0 / username "demo".
  if (key === '0' || key === 'demo') return MOCK_HQ_ADMIN;
  return MOCK_PEOPLE.find((p) => p.id === key || p.displayName === key);
}
