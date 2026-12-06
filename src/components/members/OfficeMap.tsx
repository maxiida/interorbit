'use client';

import { useMemo } from 'react';
import { CITY_GEO, findCityGeo } from '@/lib/geo/cityGeo';
import { projectLonLat, US_STATE_SHAPES } from '@/lib/geo/usMapShapes';
import { DEMO_OFFICES, HQ_OFFICE, officesOfRegion, type DemoOffice } from '@/lib/mock/offices';

// Real state outlines for the Office / Region panel: a region shows its states with a pin per office
// (the hub office highlighted); an office zooms to its state with its own pin highlighted.

const W = 122;
const H = 102;

type Box = { x0: number; y0: number; x1: number; y1: number };

function officePoint(office: DemoOffice): [number, number] | null {
  const geo = CITY_GEO.find((c) => c.name === office.city && c.state === office.state) || findCityGeo(office.city);
  return geo ? projectLonLat(geo.lonLat) : null;
}

/** Pad the box, give it a minimum size (DC, Rhode Island) and match the drawing's aspect ratio. */
function frame(box: Box, minSize: number): string {
  let { x0, y0, x1, y1 } = box;
  const pad = Math.max(x1 - x0, y1 - y0) * 0.08 + 4;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  let w = Math.max(x1 - x0, minSize);
  let h = Math.max(y1 - y0, minSize * (H / W));
  if (w / h > W / H) h = w * (H / W); else w = h * (W / H);
  return `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
}

export default function OfficeMap({ region, office }: { region?: string; office?: DemoOffice }) {
  const view = useMemo(() => {
    const isHqRegion = !office && region === 'HQ';
    const states = new Set(
      office
        ? [office.state]
        : isHqRegion
          ? US_STATE_SHAPES.map((s) => s.code)
          : US_STATE_SHAPES.filter((s) => s.region === region).map((s) => s.code),
    );
    const shapes = US_STATE_SHAPES.filter((s) => states.has(s.code));
    const box: Box = shapes.reduce<Box>(
      (b, s) => ({ x0: Math.min(b.x0, s.bounds[0][0]), y0: Math.min(b.y0, s.bounds[0][1]), x1: Math.max(b.x1, s.bounds[1][0]), y1: Math.max(b.y1, s.bounds[1][1]) }),
      { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
    );
    const offices = office
      ? [...officesOfRegion(office.region), ...(office.state === HQ_OFFICE.state ? [HQ_OFFICE] : [])].filter((o) => o.state === office.state)
      : isHqRegion ? [HQ_OFFICE, ...DEMO_OFFICES] : officesOfRegion(region || '');
    // HQ can show up twice (as its own region and as a California office), so keep one pin per office.
    const pins = offices.filter((o, i) => offices.findIndex((x) => x.name === o.name) === i).flatMap((o) => {
      const at = officePoint(o);
      return at ? [{ name: o.name, at, on: office ? o.name === office.name : Boolean(o.hub) }] : [];
    });
    const viewBox = Number.isFinite(box.x0) ? frame(box, office ? 70 : 110) : `0 0 975 610`;
    const scale = Number(viewBox.split(' ')[2]) / W;
    return { viewBox, scale, states, pins };
  }, [region, office]);

  const r = 3.4 * view.scale;
  return (
    <svg className="op-map op-map--geo" viewBox={view.viewBox} aria-hidden="true">
      {US_STATE_SHAPES.map((s) => (
        <path key={s.code} d={s.d} className={view.states.has(s.code) ? 'op-map__state' : 'op-map__ctx'} vectorEffect="non-scaling-stroke" />
      ))}
      {[...view.pins].sort((a, b) => Number(a.on) - Number(b.on)).map((p) => (
        <g key={p.name} className={`op-map__pin${p.on ? ' is-on' : ''}`} transform={`translate(${p.at[0].toFixed(1)} ${p.at[1].toFixed(1)})`}>
          {p.on && <circle r={r * 2.6} className="op-map__halo" />}
          <circle r={p.on ? r * 1.25 : r * 0.85} vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  );
}
