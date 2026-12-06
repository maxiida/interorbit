'use client';

import { ArrowUpRight, CaretLeft, CaretRight, Clock, Copy, MapPin, Phone, X } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { rosterMembers, type DirectoryMember } from '@/lib/mock/roster';
import { DEMO_OFFICES, findDemoOffice, findDemoRegion, HQ_OFFICE, officeAddressLines, officeMainLine, officesOfRegion, timeZoneAbbr } from '@/lib/mock/offices';
import { officeLeadOf } from '@/lib/mock/people';
import OfficeMap from './OfficeMap';
import { RELATIONSHIP_STRENGTHS, STRENGTH_COLORS } from '@/lib/relationshipModel';

// Office and Region details shown as the right column of the profile popup.
// Addresses, phones, time zones and remits come from the demo office directory (src/lib/mock/offices.ts).

interface OfficeInfo {
  name: string; city: string; addr: string; addrLines: [string, string]; phone: string; timeZone: string; tz: string; opened: number | null;
  cov: number; fns: string[]; about: string;
}

const hash = (value: string) => Array.from(value).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);

function cityOf(officeName: string) {
  if (/^HQ$/i.test(officeName.trim())) return HQ_OFFICE.city;
  return officeName.replace(/^HQ\s*·\s*/, '').replace(/\s+Office$/i, '').trim();
}

export function officeInfo(officeName: string): OfficeInfo {
  const office = findDemoOffice(officeName);
  // Coverage is a demo figure: stable per office, between 48% and 92%
  const cov = 48 + (hash(officeName) % 45);
  if (office) {
    const addrLines = officeAddressLines(office);
    return {
      name: officeName, city: `${office.city === 'Washington, DC' ? 'Washington' : office.city}, ${office.state}`, addr: addrLines.join(', '), addrLines,
      phone: officeMainLine(office), timeZone: office.timeZone, tz: timeZoneAbbr(office.timeZone), opened: office.opened,
      cov: office.name === 'HQ' ? 81 : cov, fns: office.focus, about: office.about,
    };
  }
  const city = cityOf(officeName);
  return {
    name: officeName, city, addr: city, addrLines: [city, ''], phone: '', timeZone: '', tz: '', opened: null, cov,
    fns: ['Local government', 'Community relations'], about: `Works the relationships of the ${city} area.`,
  };
}

function localTime(timeZone: string) {
  if (!timeZone) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date());
  } catch {
    return '';
  }
}

const initials = (name: string) => name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

function Avatar({ name, size = 30, src }: { name: string; size?: number; src?: string | null }) {
  const hue = hash(name) % 360;
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img className="op-av" src={src} alt="" style={{ width: size, height: size, objectFit: 'cover' }} />;
  return <span className="op-av" style={{ width: size, height: size, background: `hsl(${hue} 45% 38%)`, fontSize: size * 0.38 }}>{initials(name)}</span>;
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
  const demoOffice = isRegion ? undefined : findDemoOffice(name);
  // HQ is not a region of offices: describe headquarters instead
  const regionMeta = !isRegion ? undefined : name === 'HQ'
    ? { name: 'HQ', hub: '', timeZoneLabel: 'Pacific time', focus: HQ_OFFICE.focus, about: `${HQ_OFFICE.about} Works with all 15 regions and their ${DEMO_OFFICES.length} offices.` }
    : findDemoRegion(name);
  const regionOfOffice = region || demoOffice?.region || people[0]?.region || '';
  // Offices of a region come from the office directory, plus any office its people sit in
  const officeNames = isRegion
    ? Array.from(new Set([
      ...(name === 'HQ' ? ['HQ'] : officesOfRegion(name).map((o) => o.name)),
      ...people.map((m) => m.office).filter((o) => o && (name === 'HQ' || o !== 'HQ') && !/ region$/.test(o)),
    ]))
    : [];
  // Hub office first, then by size
  const officeRows = officeNames
    .map((o) => ({ ...officeInfo(o), name: o, hub: Boolean(findDemoOffice(o)?.hub), members: people.filter((m) => m.office === o).length }))
    .sort((x, y) => Number(y.hub) - Number(x.hub) || y.members - x.members || x.name.localeCompare(y.name));
  const lead = !isRegion && name !== 'HQ' ? officeLeadOf(name) : undefined;
  const leadMember = lead ? people.find((m) => m.name === lead.displayName) : undefined;
  const admins = isRegion
    ? people.filter((m) => m.role === 'region' || (name === 'HQ' && m.role === 'hq'))
    : name === 'HQ'
      ? people.filter((m) => m.role === 'hq')
      : [
        ...(leadMember && leadMember.role !== 'region' ? [leadMember] : []),
        ...rosterMembers({ region: regionOfOffice }).filter((m) => m.role === 'region'),
      ];
  const owned = people.reduce((n, m) => n + (m.mix ? m.mix.reduce((a, b) => a + b, 0) : 0), 0);
  const key = people.reduce((n, m) => n + (m.mix ? m.mix[3] + m.mix[4] : 0), 0);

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
  const map = isRegion ? <OfficeMap region={name} /> : demoOffice ? <OfficeMap office={demoOffice} /> : null;
  const now = localTime(info.timeZone);

  return (
    <aside className="op" aria-label={isRegion ? 'Region details' : 'Office details'}>
      <header className="op__head">
        {onBack && (
          <button type="button" className="modal-close-btn" onClick={onBack} aria-label="Back to region"><CaretLeft className="h-4 w-4" /></button>
        )}
        <div className="op__titles">
          <span className="op__kicker">{isRegion ? 'Region' : `Office · ${regionOfOffice === 'HQ' || name === 'HQ' ? 'Headquarters' : regionOfOffice || 'Region'}`}</span>
          <h3>{!isRegion && name === 'HQ' ? `HQ · ${HQ_OFFICE.city}` : name}</h3>
        </div>
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
      </header>
      <div className="op__body">
        <div className="op__loc">
          {map}
          <div className="op__loc-txt">
            <span className="op__city">{isRegion ? name : info.city}</span>
            {isRegion ? (
              <span className="op__addr">{officeRows.length} {officeRows.length === 1 ? 'office' : 'offices'} · {regionMeta?.timeZoneLabel || 'Local time'}</span>
            ) : (
              <span className="op__addr op__addr--lines"><span>{info.addrLines[0]}</span>{info.addrLines[1] && <span>{info.addrLines[1]}</span>}</span>
            )}
            {isRegion && cities.length > 0 && <span className="op__time"><MapPin size={12} />{cities.join(', ')}</span>}
            {!isRegion && now && <span className="op__time"><Clock size={12} />{now} local · {info.tz}</span>}
            {!isRegion && info.phone && <span className="op__time"><Phone size={12} />{info.phone}{info.opened ? ` · Since ${info.opened}` : ''}</span>}
            {!isRegion && <button type="button" className="op__link" onClick={() => onCopy(info.addr)}><Copy size={11} /> Copy address</button>}
          </div>
        </div>

        <div className="op__stats">
          {stats.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
        </div>

        <div className="op__sec">
          <div className="op__sec-t">Overview</div>
          <p className="op__about">{isRegion
            ? `${regionMeta?.about ? `${regionMeta.about} ` : ''}${officeRows.length} offices, ${people.length} members and ${admins.length} ${admins.length === 1 ? 'admin' : 'admins'}${regionMeta?.hub ? `; the regional team sits in the ${regionMeta.hub.replace(/ Office$/, '')} office` : ''}.`
            : `${info.about}${lead && lead.role !== 'REGION' ? ` Led by ${lead.displayName}.` : ''}`}</p>
          <div className="op__chips">{(isRegion ? (regionMeta?.focus || ['State legislature', 'Local government', 'Media relations', 'Partnerships']) : info.fns).map(f => <span key={f}>{f}</span>)}</div>
        </div>

        {isRegion && officeRows.length > 0 && (
          <div className="op__sec">
            <div className="op__sec-t">Offices</div>
            {officeRows.map(o => (
              <button key={o.name} type="button" className="op__off" onClick={() => onOpenOffice(o.name)}>
                <span className="op__off-who"><b>{o.name}</b><em>{o.hub ? 'Regional hub · ' : ''}{o.members} members · {o.addrLines[0]}</em></span>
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
          title={isRegion || name === 'HQ' ? 'Admins' : 'Office lead & region admin'}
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
