'use client';

import { ArrowUpRight, CaretLeft, CaretRight, Clock, Copy, MapPin, X } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { CA_PATH, CA_PINS, CA_VIEWBOX, SF_MAP } from '@/lib/mapShapes';
import { rosterMembers, type DirectoryMember } from '@/lib/mock/roster';
import { RELATIONSHIP_STRENGTHS, STRENGTH_COLORS } from '@/lib/relationshipModel';

// Office and Region details shown as the right column of the profile popup.
// The address, counts and admins are placeholder copy until offices carry these fields.

interface OfficeInfo {
  name: string; city: string; addr: string; tz: string; members: number; rel: number; key: number; cov: number;
  admins: string[]; fns: string[]; about: string;
}

const KNOWN: Record<string, Omit<OfficeInfo, 'name'>> = {
  'San Francisco': { city: 'San Francisco, CA', addr: '100 Market Street, San Francisco, CA', tz: 'PT', members: 24, rel: 312, key: 41, cov: 78, admins: ['Jason Ward', 'Olivia Chen'], fns: ['Federal affairs', 'State legislature', 'Media relations', 'Strategic partnerships', 'Policy research'], about: 'Headquarters. Sets the relationship strategy for every region and owns national-level contacts.' },
  'Los Angeles': { city: 'Los Angeles, CA', addr: '633 West 5th Street, Los Angeles, CA', tz: 'PT', members: 11, rel: 146, key: 17, cov: 64, admins: ['Daniel Brooks'], fns: ['Local government', 'Community relations', 'Entertainment & media'], about: 'Covers Southern California counties and city councils.' },
  Sacramento: { city: 'Sacramento, CA', addr: '1215 K Street, Sacramento, CA', tz: 'PT', members: 6, rel: 98, key: 22, cov: 85, admins: ['Maria Lopez'], fns: ['State legislature', 'Regulatory agencies'], about: 'Sits next to the State Capitol; works the legislature and state agencies.' },
  'San Diego': { city: 'San Diego, CA', addr: '401 B Street, San Diego, CA', tz: 'PT', members: 7, rel: 74, key: 9, cov: 58, admins: ['Michael Rivera'], fns: ['Border affairs', 'Local government'], about: 'Covers San Diego County and cross-border issues.' },
};

const hash = (value: string) => Array.from(value).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);

function cityOf(officeName: string) {
  // HQ sits in the San Francisco office
  if (/^HQ$/i.test(officeName.trim())) return 'San Francisco';
  return officeName.replace(/^HQ\s*·\s*/, '').replace(/\s+Office$/i, '').trim();
}

export function officeInfo(officeName: string): OfficeInfo {
  const city = cityOf(officeName);
  const known = KNOWN[city];
  if (known) return { name: officeName, ...known };
  const h = hash(city);
  return {
    name: officeName, city, addr: `${100 + (h % 800)} Main Street, ${city}`, tz: 'local', members: 4 + (h % 12), rel: 40 + (h % 120), key: 6 + (h % 20), cov: 45 + (h % 40),
    admins: ['Office admin'], fns: ['Local government', 'Community relations'], about: `Works the relationships of the ${city} area.`,
  };
}

const initials = (name: string) => name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

function Avatar({ name, size = 30, src }: { name: string; size?: number; src?: string | null }) {
  const hue = hash(name) % 360;
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img className="op-av" src={src} alt="" style={{ width: size, height: size, objectFit: 'cover' }} />;
  return <span className="op-av" style={{ width: size, height: size, background: `hsl(${hue} 45% 38%)`, fontSize: size * 0.38 }}>{initials(name)}</span>;
}

function CaMap({ pins, active }: { pins: string[]; active?: string }) {
  return (
    <svg className="op-map" viewBox={CA_VIEWBOX} aria-hidden="true">
      <path d={CA_PATH} className="op-map__state" />
      {pins.map(city => {
        const at = CA_PINS[city];
        if (!at) return null;
        const on = !active || active === city;
        return (
          <g key={city} className={`op-map__pin${on ? ' is-on' : ''}`} transform={`translate(${at[0]} ${at[1]})`}>
            {active === city && <circle r="13" className="op-map__halo" />}
            <circle r={active === city ? 5.5 : 4} />
          </g>
        );
      })}
    </svg>
  );
}

function SfMap() {
  return (
    <svg className="op-map op-map--sf" viewBox="0 0 132 110" aria-hidden="true">
      <path d={SF_MAP.outline} className="op-map__state" />
      <g className="op-map__pin is-on" transform={`translate(${SF_MAP.pin[0]} ${SF_MAP.pin[1]})`}>
        <circle r="11" className="op-map__halo" />
        <circle r="5" />
      </g>
    </svg>
  );
}

function GenericMap({ seed = 1, pins = 1 }: { seed?: number; pins?: number }) {
  // Stylised street map: a block grid, a river and a park, with a pin (or a few) placed from the name
  const spots = Array.from({ length: pins }, (_, i) => [28 + ((seed * (i + 3) * 37) % 76), 24 + ((seed * (i + 5) * 53) % 62)] as const);
  return (
    <svg className="op-map op-map--sf" viewBox="0 0 132 110" aria-hidden="true">
      <rect x="4" y="4" width="124" height="102" rx="16" className="op-map__state" />
      <g className="op-map__street">
        {[26, 48, 70, 92].map(x => <path key={`v${x}`} d={`M${x} 8V102`} />)}
        {[24, 46, 68, 90].map(y => <path key={`h${y}`} d={`M8 ${y}H124`} />)}
        <path d="M8 98L124 12" />
      </g>
      <path d="M4 70C30 62 52 86 84 74S116 52 128 58" className="op-map__river" />
      <rect x="52" y="26" width="22" height="16" rx="4" className="op-map__park" />
      {spots.map(([x, y], i) => (
        <g key={i} className="op-map__pin is-on" transform={`translate(${x} ${y})`}>
          {i === 0 && <circle r="11" className="op-map__halo" />}
          <circle r={i === 0 ? 5 : 3.5} />
        </g>
      ))}
    </svg>
  );
}


/**
 * A people group that starts folded: overlapping avatars plus a short line of names, with an
 * Expand / Collapse toggle that unfolds the full list in place.
 */
function PeopleGroup({ title, people, action, renderRow }: { title: string; people: DirectoryMember[]; action?: ReactNode; renderRow: (m: DirectoryMember) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const names = people.slice(0, 2).map((m) => m.name.split(' ')[0]).join(', ');
  return (
    <div className="op__sec">
      <div className="op__sec-t">
        <span>{title} · {people.length}</span>
        <span className="op__sec-tools">
          {action}
          {people.length > 0 && <button type="button" className="op__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Collapse' : 'Expand'}<CaretRight size={10} className={open ? 'is-open' : undefined} /></button>}
        </span>
      </div>
      {people.length === 0 ? <div className="op__about">No one yet.</div> : (
        <>
          <button type="button" className={`op__stackrow${open ? ' is-hidden' : ''}`} onClick={() => setOpen(true)} aria-hidden={open} tabIndex={open ? -1 : 0}>
            <span className="op__stack">
              {people.slice(0, 7).map((m) => <Avatar key={m.id} name={m.name} src={m.avatar} size={28} />)}
              {people.length > 7 && <span className="op__more">+{people.length - 7}</span>}
            </span>
            <span className="op__stacktxt">{names}{people.length > 2 ? ` and ${people.length - 2} more` : ''}</span>
          </button>
          <div className={`op__fold${open ? ' is-open' : ''}`}>
            <div>{people.map(renderRow)}</div>
          </div>
        </>
      )}
    </div>
  );
}

interface Props {
  kind: 'office' | 'region';
  name: string;
  /** Region this office belongs to (office panels) */
  region?: string;
  onClose: () => void;
  onBack?: () => void;
  onOpenOffice: (officeName: string) => void;
  onOpenMember: (name: string) => void;
  onOpenDirectory: (scope: Record<string, string>) => void;
  onCopy: (text: string) => void;
}

export default function OfficePanel({ kind, name, region, onClose, onBack, onOpenOffice, onOpenMember, onOpenDirectory, onCopy }: Props) {
  const isRegion = kind === 'region';
  const info = officeInfo(name);

  const people: DirectoryMember[] = isRegion ? rosterMembers({ region: name }) : rosterMembers({ office: name });
  const regionOfOffice = region || people[0]?.region || '';
  // Offices of a region come from the people who sit in them
  const officeNames = isRegion
    ? Array.from(new Set(people.filter((m) => m.role === 'local' || m.office !== `${name} region`).map((m) => m.office).filter((o) => o && o !== 'HQ' && !/ region$/.test(o)))).sort()
    : [];
  const officeRows = officeNames.map((o) => ({ ...officeInfo(o), name: o, members: people.filter((m) => m.office === o).length }));
  const admins = isRegion
    ? people.filter((m) => m.role === 'region' || (name === 'HQ' && m.role === 'hq'))
    : name === 'HQ'
      ? people.filter((m) => m.role === 'hq')
      : rosterMembers({ region: regionOfOffice }).filter((m) => m.role === 'region');
  const owned = people.reduce((n, m) => n + (m.mix ? m.mix.reduce((a, b) => a + b, 0) : 0), 0);
  const key = people.reduce((n, m) => n + (m.mix ? m.mix[3] + m.mix[4] : 0), 0);
  const seed = hash(name);

  const coverage = isRegion && officeRows.length ? Math.round(officeRows.reduce((n, o) => n + o.cov, 0) / officeRows.length) : info.cov;
  const stats: Array<[string, string | number]> = isRegion
    ? [['Members', people.length], ['Relationships', owned], ['Offices', officeRows.length], ['Coverage', `${coverage}%`]]
    : [['Members', people.length], ['Relationships', owned], ['Key', key], ['Coverage', `${info.cov}%`]];

  // Region extras: strength mix of everything the region owns, its focus areas and what happened lately
  const mixTotals = [0, 1, 2, 3, 4].map((i) => people.reduce((n, m) => n + (m.mix ? m.mix[i] : 0), 0));
  const mixSum = mixTotals.reduce((a, b) => a + b, 0);
  const recent = people.flatMap((m) => m.recent.slice(0, 1).map((line) => ({ who: m.name, line, days: m.days ?? 0 }))).sort((a, b) => a.days - b.days).slice(0, 4);
  const inactive = people.filter((m) => !m.active).length;
  const cities = officeRows.map((o) => cityOf(o.name));
  const city = cityOf(name);
  const map = isRegion
    ? (name === 'California' ? <CaMap pins={Object.keys(CA_PINS)} /> : <GenericMap seed={seed} pins={Math.min(4, Math.max(2, officeRows.length))} />)
    : city === 'San Francisco' ? <SfMap /> : CA_PINS[city] ? <CaMap pins={[city]} active={city} /> : <GenericMap seed={seed} />;

  return (
    <aside className="op" aria-label={isRegion ? 'Region details' : 'Office details'}>
      <header className="op__head">
        {onBack && (
          <button type="button" className="modal-close-btn" onClick={onBack} aria-label="Back to region"><CaretLeft className="h-4 w-4" /></button>
        )}
        <div className="op__titles">
          <span className="op__kicker">{isRegion ? 'Region' : `Office · ${regionOfOffice === 'HQ' ? 'California' : regionOfOffice || 'Region'}`}</span>
          <h3>{!isRegion && name === 'HQ' ? 'HQ · San Francisco Office' : name}</h3>
        </div>
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
      </header>
      <div className="op__body">
        <div className="op__loc">
          {map}
          <div className="op__loc-txt">
            <span className="op__city">{isRegion ? name : info.city}</span>
            <span className="op__addr">{isRegion ? `${officeRows.length} offices · Pacific time` : info.addr}</span>
            {isRegion && cities.length > 0 && <span className="op__time"><MapPin size={12} />{cities.join(', ')}</span>}
            {!isRegion && <span className="op__time"><Clock size={12} />7:30 AM local · {info.tz}</span>}
            {!isRegion && <button type="button" className="op__link" onClick={() => onCopy(info.addr)}><Copy size={11} /> Copy address</button>}
          </div>
        </div>

        <div className="op__stats">
          {stats.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
        </div>

        <div className="op__sec">
          <div className="op__sec-t">Overview</div>
          <p className="op__about">{isRegion ? `Covers ${officeRows.length} offices across ${name}, with ${people.length} members and ${admins.length} ${admins.length === 1 ? 'admin' : 'admins'}.` : info.about}</p>
          <div className="op__chips">{(isRegion ? ['State legislature', 'Local government', 'Media relations', 'Partnerships'] : info.fns).map(f => <span key={f}>{f}</span>)}</div>
        </div>

        {isRegion && officeRows.length > 0 && (
          <div className="op__sec">
            <div className="op__sec-t">Offices</div>
            {officeRows.map(o => (
              <button key={o.name} type="button" className="op__off" onClick={() => onOpenOffice(o.name)}>
                <span className="op__off-who"><b>{o.name}</b><em>{o.members} members · {o.addr}</em></span>
                <span className="op__off-cov"><i><em style={{ width: `${o.cov}%` }} /></i>{o.cov}%</span>
                <CaretRight size={12} />
              </button>
            ))}
          </div>
        )}

        {isRegion && mixSum > 0 && (
          <div className="op__sec">
            <div className="op__sec-t"><span>Relationship strength</span><span className="op__sec-note">{key} key contacts</span></div>
            <div className="op__mix">{[4, 3, 2, 1, 0].map((i) => (mixTotals[i] ? <i key={i} style={{ flex: mixTotals[i], background: STRENGTH_COLORS[i] }} /> : null))}</div>
            <div className="op__legend">{[4, 3, 2, 1, 0].map((i) => (mixTotals[i] ? <span key={i}><i style={{ background: STRENGTH_COLORS[i] }} />{RELATIONSHIP_STRENGTHS[i].short} <b>{mixTotals[i]}</b></span> : null))}</div>
          </div>
        )}

        {isRegion && (
          <div className="op__sec">
            <div className="op__sec-t"><span>Health</span></div>
            <div className="op__health">
              <div><span>Average coverage</span><b>{coverage}%</b><i><em style={{ width: `${coverage}%` }} /></i></div>
              <div><span>Lowest office</span><b>{officeRows.length ? [...officeRows].sort((x, y) => x.cov - y.cov)[0].name.replace(/\s+Office$/, '') : '—'}</b><small>{officeRows.length ? `${[...officeRows].sort((x, y) => x.cov - y.cov)[0].cov}% covered` : ''}</small></div>
              <div><span>Inactive members</span><b className={inactive ? 'is-warn' : undefined}>{inactive}</b><small>{inactive ? 'Their relationships need a new owner' : 'Everyone can sign in'}</small></div>
            </div>
          </div>
        )}

        <PeopleGroup
          title={isRegion || name === 'HQ' ? 'Admins' : 'Region admin'}
          people={admins}
          renderRow={(m) => (
            <button key={m.id} type="button" className="op__person op__person--btn" onClick={() => onOpenMember(m.name)}>
              <Avatar name={m.name} src={m.avatar} /><span><b>{m.name}</b><em>{m.title}</em></span><CaretRight size={12} />
            </button>
          )}
        />

        <PeopleGroup
          title="Members"
          people={people}
          action={<button type="button" className="op__goto" onClick={() => onOpenDirectory(isRegion ? { dirRegion: name } : { dirRegion: regionOfOffice, dirOffice: name })}>Open in Directory <ArrowUpRight size={11} /></button>}
          renderRow={(m) => (
            <button key={m.id} type="button" className="op__person op__person--btn" onClick={() => onOpenMember(m.name)}>
              <Avatar name={m.name} src={m.avatar} /><span><b>{m.name}</b><em>{m.title}{isRegion && m.office ? ` · ${m.office}` : ''}</em></span><CaretRight size={12} />
            </button>
          )}
        />

        {isRegion && recent.length > 0 && (
          <div className="op__sec">
            <div className="op__sec-t"><span>Recent activity</span></div>
            <div className="op__feed">
              {recent.map((r) => (
                <button key={`${r.who}-${r.line}`} type="button" className="op__feed-row" onClick={() => onOpenMember(r.who)}>
                  <Avatar name={r.who} size={22} src={people.find((m) => m.name === r.who)?.avatar} />
                  <span><b>{r.who}</b> {r.line}</span>
                  <em>{r.days === 0 ? 'Today' : `${r.days}d ago`}</em>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
