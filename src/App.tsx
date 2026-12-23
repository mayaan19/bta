import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, ChevronRight, CircleHelp, ClipboardList, Focus, Footprints, Layers, Map as MapIcon, MapPin, Maximize, Minimize, Minus, Mouse, MousePointer2, Move, Orbit, Plane, Plus, Route, ScanLine, X } from 'lucide-react'
import { start, places, type Mode, type Control, type Overlay } from './explorer'
import { GROUPS, KINDS, ORDER, type Kind } from './city/catalog'
import { PLAN, SITES, type Site } from './city/foundations'

const views = [['Aerial', Plane], ['Street', Footprints], ['Map', MapIcon]] as const
const overlays: Overlay[] = ['labels', 'zones', 'off']
const overlayText: Record<Overlay, string> = { labels: 'Plan overlay: names', zones: 'Plan overlay: names + plot types', off: 'Plan overlay: off' }

// Plan figures for the panel and the report, straight from the baked plan.
const count = PLAN.counts
const fixedKinds = ORDER.filter((k) => KINDS[k].qty !== null)
const fixedTotal = fixedKinds.reduce((n, k) => n + count[k], 0), requiredTotal = fixedKinds.reduce((n, k) => n + KINDS[k].qty!, 0)
const flexTotal = ORDER.filter((k) => KINDS[k].qty === null).reduce((n, k) => n + count[k], 0)
type Row = { key: string; label: string; color: string; placed: number; required: number | null; sites: Site[] }
const rows = (group: string): Row[] => ORDER.filter((k) => KINDS[k].group === group).map((k: Kind) => ({ key: k, label: KINDS[k].label, color: KINDS[k].color, placed: count[k], required: KINDS[k].qty, sites: SITES.filter((s) => s.kind === k) }))
const totals = PLAN.totals, everything = [...PLAN.plots.filter((p) => p.kind !== 'airport'), PLAN.airport]
/** Footprint shapes over all foundations, commonest first. */
const shapes = Object.entries(everything.filter((p) => p.plate).reduce<Record<string, number>>((n, p) => ({ ...n, [p.shape]: (n[p.shape] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
const towers = everything.filter((p) => p.kind === 'skyscraper')
const zoning = [
  ['Downtown core', `${towers.length} skyscrapers and the main offices on the blocks around the Centro roundabout. Whole blocks paved: plazas, planters, service lanes.`],
  ['Downtown edge', 'Offices and apartments step down towards the ring road, with the cinema, police headquarters, banks and shops.'],
  ['Waterfront', 'Hotels, sea-front apartments with pool gardens, cafés and boat yards behind a continuous promenade at Centro and the Sac Bajo marina.'],
  ['Local centres', 'Salina Grande, La Gloria and Garrafón: the hospital, dealerships, petrol stations and gyms around their roundabouts.'],
  ['Residential', 'Houses and small apartment buildings on finished plots with drives, terraces and gardens. Schools and parks between them.'],
  ['Rural', 'El Istmo, the Sac Bajo arm, the bypass woods and Punta Sur keep natural ground, dirt tracks and scattered houses.'],
]
const ground = [
  ['Plot surfaces', 'Every developed plot is a complete partition of paving, parking, paths, planting and pools. Foundations are separate objects on top.'],
  ['City material', 'One PBR shader with 26 surfaces: stone, pavers, brick, concrete, asphalt, turf, courts, decking and more, with joints, staining and no visible tiling.'],
  ['Natural ground', 'Grass, dry scrub, soil, limestone, beach sand and leaf litter, blended by height with macro colour drift. No terrain is drawn under finished plots.'],
  ['Trees', 'Cylinder trunk and flat disc crown, for replacement by final models. Dense in the woods, in ordered rows downtown.'],
]
const airport = [['Runway 15/33', '960 × 30 m, blast pads'], ['Taxiways', 'parallel, three links, turn pad'], ['Main apron', '80 × 101 m, three stands'], ['Terminal', 'curved concourse, 66 m kerbside'], ['Hangars', 'three foundations'], ['Control tower', 'octagonal foundation'], ['Fuel stores', 'two circular foundations'], ['Car park', `${PLAN.airport.stalls} bays across Airport Road`]]

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null), mini = useRef<HTMLCanvasElement>(null), compass = useRef<HTMLDivElement>(null), tags = useRef<HTMLDivElement>(null), ctrl = useRef<Control | null>(null)
  const [mode, setMode] = useState<Mode>('Aerial'), [place, setPlace] = useState('Centro'), [help, setHelp] = useState(false), [menu, setMenu] = useState(false), [full, setFull] = useState(false), [busy, setBusy] = useState('Preparing island')
  const [overlay, setOverlay] = useState<Overlay>('labels'), [panel, setPanel] = useState(false), [tab, setTab] = useState<'plan' | 'report'>('plan'), [open, setOpen] = useState<string | null>(null)
  const layer = useRef(overlay)
  useEffect(() => {
    const abort = new AbortController()
    const id = setTimeout(() => {
      start(canvas.current!, mini.current!, compass.current!, tags.current!, (mode, place) => { setMode(mode); setPlace(place) }, setBusy, abort.signal)
        .then((c) => {
          if (!c) return
          ctrl.current = c
          c.overlay(layer.current)
          setBusy('')
        })
        .catch((e) => {
          console.error(e)
          setBusy('Unable to load the island. ' + (e instanceof Error ? e.message : String(e)) + ' See README.md before debugging WebGL.')
        })
    }, 10)
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setHelp(false)
        setMenu(false)
      }
    }
    window.addEventListener('keydown', close, { signal: abort.signal })
    document.addEventListener('fullscreenchange', () => setFull(!!document.fullscreenElement), { signal: abort.signal })
    return () => {
      clearTimeout(id)
      abort.abort()
    }
  }, [])
  useEffect(() => {
    layer.current = overlay
    ctrl.current?.overlay(overlay)
  }, [overlay])
  const visit = (s: Site) => {
    ctrl.current?.fly(s.x, s.z, s.size)
    if (overlay === 'off') setOverlay('labels')
    if (innerWidth < 730) setPanel(false)
  }
  return (
    <main>
      <canvas ref={canvas} className="world" onPointerDown={() => setMenu(false)} aria-label="Interactive Isla Mujeres city plan: terrain, roads, developed plots, building foundations and trees" />
      <div ref={tags} className="tags" hidden={overlay === 'off'} />
      <div hidden id="position" aria-label="Your position and heading"><MousePointer2 fill="currentColor" /></div>
      <output hidden className="glass" id="speed" />
      <div hidden className="glass" id="tip" />
      <header className="glass"><div className="mark"><Route size={24} strokeWidth={2.5} /></div><div><strong>Isla Mujeres</strong><small>City development plan</small></div></header>
      <nav className="glass">{views.map(([m, I], i) => <button title={m === 'Map' ? 'Island map (M)' : `${m} (${i + 1})`} key={m} aria-pressed={mode === m} onClick={() => { ctrl.current?.view(m); setMenu(false) }}><I size={17} />{m}</button>)}</nav>
      <aside>
        <button className="glass" title="City plan and report" aria-pressed={panel} onClick={() => setPanel(!panel)}><ClipboardList /></button>
        <button className="glass" title={overlayText[overlay]} aria-pressed={overlay !== 'off'} onClick={() => setOverlay(overlays[(overlays.indexOf(overlay) + 1) % 3])}><Layers /></button>
        <button className="glass" title="Controls" onClick={() => setHelp(true)}><CircleHelp /></button>
        <button className="glass" title="Fullscreen" onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else if (full) setFull(false); else document.documentElement.requestFullscreen().catch(() => setFull(true)) }}>{full ? <Minimize /> : <Maximize />}</button>
      </aside>
      {panel && (
        <div className="plan glass flex flex-col overflow-hidden text-[13px]">
          <div className="flex items-center gap-3 border-b border-white/10 px-4 pb-3 pt-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold tracking-tight">City plan</div>
              <div className="mt-0.5 text-[11px] text-white/55">Ground, plots and foundations · no buildings yet</div>
            </div>
            <button title="Close" className="h-8 w-8 shrink-0 text-white/70" onClick={() => setPanel(false)}><X size={16} /></button>
          </div>
          <div className="grid grid-cols-3 gap-px border-b border-white/10 bg-white/10 text-center">
            {[[fixedTotal, 'fixed'], [flexTotal, 'flexible'], [fixedTotal + flexTotal, 'building plots']].map(([n, label]) => (
              <div key={label} className="bg-[#0c1a21] px-2 py-2.5"><div className="text-[17px] font-semibold tabular-nums text-[#64efcd]">{n.toLocaleString()}</div><div className="mt-0.5 text-[10px] uppercase tracking-wider text-white/50">{label}</div></div>
            ))}
          </div>
          <div className="flex gap-1 border-b border-white/10 p-1.5">
            {(['plan', 'report'] as const).map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className={`h-8 flex-1 text-[12px] font-semibold ${tab === t ? 'bg-[#64efcd] text-[#102f32] hover:bg-[#64efcd]' : 'text-white/70'}`}>{t === 'plan' ? 'Establishments' : 'Report'}</button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {tab === 'plan' ? GROUPS.map((group) => (
              <div key={group}>
                <div className="px-2 pb-1.5 pt-4 text-[10px] font-semibold uppercase tracking-[1.2px] text-white/45">{group}</div>
                {rows(group).map((row) => (
                  <div key={row.key}>
                    <button disabled={!row.sites.length} onClick={() => setOpen(open === row.key ? null : row.key)} aria-expanded={open === row.key} className="h-9 w-full justify-start gap-2.5 rounded-lg px-2 text-left disabled:cursor-default disabled:hover:bg-transparent">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/60" style={{ background: row.color }} />
                      <span className="min-w-0 flex-1 truncate">{row.label}</span>
                      <span className="tabular-nums text-white/90">{row.placed.toLocaleString()}</span>
                      {row.required !== null ? <span className={`w-11 text-right text-[11px] tabular-nums ${row.placed === row.required ? 'text-[#64efcd]' : 'text-[#ff8a7a]'}`}>of {row.required}</span> : <span className="w-11 text-right text-[11px] text-white/40">flex</span>}
                      {row.sites.length ? <ChevronRight size={16} className={`shrink-0 text-white/50 transition-transform ${open === row.key ? 'rotate-90' : ''}`} /> : <span className="w-4 shrink-0" />}
                    </button>
                    {open === row.key && (
                      <div className="mb-1 ml-[9px] border-l border-white/15 pl-2">
                        {row.sites.map((s) => (
                          <button key={s.name} onClick={() => visit(s)} title={`${s.id} · ${s.district}. Fly to this plot`} className="h-8 w-full justify-start gap-2 rounded-md px-2 text-left text-[12px]">
                            <MapPin size={16} className="shrink-0 text-[#64efcd]" />
                            <span className="min-w-0 flex-1 truncate">{s.name}</span>
                            <span className="shrink-0 text-[11px] text-white/45">{s.kind === 'park' ? s.district : s.shape}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )) : (
              <div className="space-y-5 px-2 pt-4 leading-relaxed text-white/75">
                {([
                  ['Totals', [['Fixed establishments', `${fixedTotal} of ${requiredTotal}`], ['Houses', count.house], ['Apartment buildings', count.apartment], ['Office buildings', count.office], ['Skyscrapers', count.skyscraper], ['Foundations in the scene', totals.foundations], ['Parking bays', totals.stalls], ['Placeholder trees', totals.trees], ['Developed ground', `${(totals.developed / 1e6).toFixed(2)} km²`]]],
                  ['Footprint shapes', shapes.map(([k, v]) => [k, v])],
                  ['Airport', airport],
                ] as [string, [string, string | number][]][]).map(([title, list]) => (
                  <div key={title}>
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-[1.2px] text-white/45">{title}</div>
                    {list.map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3 border-b border-white/5 py-1.5"><span>{k}</span><span className="text-right font-semibold tabular-nums text-white">{v.toLocaleString()}</span></div>
                    ))}
                  </div>
                ))}
                {[['Zoning', zoning], ['Ground and vegetation', ground]].map(([title, list]) => (
                  <div key={title as string}>
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-[1.2px] text-white/45">{title as string}</div>
                    {(list as string[][]).map(([name, text]) => (
                      <div key={name} className="mb-2.5"><div className="font-semibold text-white">{name}</div><div className="text-[12px]">{text}</div></div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <section className="location glass">
        <button className="map" title="Island map" onClick={() => ctrl.current?.toggleMap()}><canvas width="390" height="244" ref={mini} /><span><ArrowUpRight size={15} /></span></button>
        <button className="place" aria-expanded={menu} onClick={() => setMenu(!menu)}><MapPin size={16} />{place}<ChevronDown size={17} /></button>
        {menu && <div className="picker glass"><small>Jump to location</small>{places.map(([p], i) => <button key={p} onClick={() => { ctrl.current?.go(i); setMenu(false) }}>{p}{p === place && <Check size={16} />}</button>)}</div>}
      </section>
      <div className="tools">
        <button title="Face north" className="compass glass" onClick={() => ctrl.current?.north()}><div ref={compass}><b>N</b><i /></div></button>
        <div className="glass zoom"><button title="Zoom in" onClick={() => ctrl.current?.zoom(0.74)}><Plus /></button><button title="Zoom out" onClick={() => ctrl.current?.zoom(1.35)}><Minus /></button></div>
        <button title="Reset view" className="glass" onClick={() => ctrl.current?.reset()}><Focus /></button>
      </div>
      <footer className="glass"><span><MousePointer2 />{mode === 'Map' ? 'Drag to pan' : 'Click to look'}</span><span><Mouse />Scroll to {mode === 'Map' ? 'zoom' : 'set speed'}</span>{mode !== 'Map' && <span><Move />WASD · Q/E</span>}<span>M · {mode === 'Map' ? 'Close' : 'Map'}</span></footer>
      {help && (
        <div className="backdrop" onClick={() => setHelp(false)}>
          <article className="glass" onClick={(e) => e.stopPropagation()}>
            <button title="Close" onClick={() => setHelp(false)}><X /></button>
            <h2>Explore the island</h2>
            {([
              [Orbit, 'Orbit or look', 'Click to lock the cursor and look around. Esc releases it. Drag to orbit without locking.'],
              [Move, 'Move', 'Use WASD or the arrow keys. Q descends, E climbs. Scroll to adjust speed. Shift moves faster. Right-drag to pan in aerial view. On touchscreens, drag with two fingers to move.'],
              [ScanLine, 'Zoom', 'Pinch or use the + and − controls. Scroll to zoom on the map.'],
              [MapIcon, 'Change view', 'Press 1, 2 or 3 for aerial, street or map. M toggles the map. Drag to pan. Esc returns to your previous view.'],
              [MapPin, 'Travel', 'Select a district below the minimap, or press Home to return to Centro.'],
              [ClipboardList, 'City plan', 'Point at any plot to see its foundation name, footprint and areas. Open the plan to see every establishment and fly to it. The layers button cycles name tags, plot-type colours and a clean view.'],
            ] as const).map(([I, title, text]) => <div key={title}><I /><p><b>{title}</b>{text}</p></div>)}
          </article>
        </div>
      )}
      {busy && <div className="loading"><div className="mark"><Route /></div><strong>Isla Mujeres</strong><small>{busy}</small><div className="progress" /></div>}
    </main>
  )
}
