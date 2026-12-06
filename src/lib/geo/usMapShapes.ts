/**
 * SVG path data for the US state map. Uses the pre-projected (Albers USA, 975×610)
 * us-atlas topology, so no runtime projection is needed: paths are computed once per bundle.
 */
import { geoPath } from 'd3-geo'
import { feature, mesh } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import statesTopology from 'us-atlas/states-albers-10m.json'
import { US_REGIONS, US_STATES } from './usStates'

export const US_MAP_WIDTH = 975
export const US_MAP_HEIGHT = 610

export interface UsStateShape {
  code: string
  name: string
  region: string
  d: string
  centroid: [number, number]
}

type StatesTopology = Topology<{ states: GeometryCollection<{ name: string }>; nation: GeometryCollection }>

const atlas = statesTopology as unknown as StatesTopology
const path = geoPath()

const CODE_BY_NAME = new Map(US_STATES.map((state) => [state.name.toLowerCase(), state.code]))
const REGION_BY_CODE = new Map<string, string>()
for (const region of US_REGIONS) for (const code of region.states) REGION_BY_CODE.set(code, region.name)

/** The drawn map is the contiguous US: Alaska and Hawaii are left out. */
const stateName = (geometry: { properties?: object }) => (geometry.properties as { name?: string } | undefined)?.name
const NOT_DRAWN = new Set(['Alaska', 'Hawaii'])

const drawnStates: StatesTopology['objects']['states'] = {
  type: 'GeometryCollection',
  geometries: atlas.objects.states.geometries.filter((g) => !NOT_DRAWN.has(stateName(g) || '')),
}
const topology: StatesTopology = { ...atlas, objects: { ...atlas.objects, states: drawnStates } }

const stateFeatures = feature(topology, topology.objects.states).features

/** 48 contiguous states + DC; territories in the atlas are dropped. */
export const US_STATE_SHAPES: UsStateShape[] = stateFeatures.flatMap((f) => {
  const name = f.properties?.name || ''
  const code = CODE_BY_NAME.get(name.toLowerCase())
  if (!code) return []
  return [{
    code,
    name,
    region: REGION_BY_CODE.get(code) || '',
    d: path(f) || '',
    centroid: path.centroid(f) as [number, number],
  }]
})

const regionOf = (geometry: { properties?: { name?: string } | null }) =>
  REGION_BY_CODE.get(CODE_BY_NAME.get((geometry.properties?.name || '').toLowerCase()) || '') || ''

/** Borders between states in the same region (drawn faint). */
export const US_INNER_STATE_BORDERS =
  path(mesh(topology, topology.objects.states, (a, b) => a !== b && regionOf(a) === regionOf(b))) || ''

/** Borders between different regions (drawn stronger), excluding the coastline. */
export const US_REGION_BORDERS =
  path(mesh(topology, topology.objects.states, (a, b) => a !== b && regionOf(a) !== regionOf(b))) || ''

/** National outline. */
export const US_NATION_OUTLINE = path(mesh(topology, topology.objects.states, (a, b) => a === b)) || ''
