import * as T from 'three'
import { ASSET, assetImage } from './assets'
import { network, site, type P } from './network'
import { island, installRoads } from './island'
import { installCity } from './city/foundations'
import { KINDS, ZONES } from './city/catalog'
import { cityMaterial } from './render/city'
import { build } from './road/build'
import { lights } from './road/lights'
import { at, frame } from './road/spline'
import { nearest, type Path } from './road/junctions'
import { section } from './road/section'
import { materials } from './render/materials'

export const places: [string, P, number, number][] = [
  ['Centro', [93, 163], 1.62, 330], ['Playa Norte', [77, 99], 1.1, 270], ['El Istmo', [214, 334], -0.55, 330], ['Salina Chica', [363, 553], -0.48, 460],
  ['Salina Grande', [423, 720], 0.42, 290], ['Sac Bajo', [254, 648], -0.7, 350], ['Aeropuerto', [455, 978], -0.6, 560], ['La Gloria', [573, 1006], -0.46, 390],
  ['Garrafón', [643, 1155], 0.5, 255], ['Punta Sur', [785, 1352], -0.65, 360],
]
export type Mode = 'Aerial' | 'Street' | 'Map'
/** labels: names of the fixed establishments. zones: labels plus every plot tinted by type. */
export type Overlay = 'labels' | 'zones' | 'off'
export type Control = { toggleMap: () => void; view: (mode: Mode) => void; zoom: (factor: number) => void; go: (index: number) => void; north: () => void; reset: () => void; fly: (x: number, z: number, size: number) => void; overlay: (mode: Overlay) => void }
const clamp = T.MathUtils.clamp
const pause = () => new Promise((resolve) => setTimeout(resolve, 30))

function signs(scene: T.Scene, paths: Path[], height: (x: number, z: number) => number) {
  const pole = new T.CylinderGeometry(0.052, 0.052, 2.9, 8), steel = new T.MeshStandardMaterial({ color: 0xbfc7c6 })
  const types = new Map<string, T.MeshBasicMaterial>()
  function add(p: Path, s: number, d: number, label: string) {
    const q = at(p.list, s), side = section(p.r, d), exit = label === 'SALIDA', yielding = label === 'yield'
    const [x, y, z] = frame(q, d * (side.edge + (exit ? 1 : 0.56))), base = height(x, z) + y
    const post = new T.Mesh(pole, steel)
    post.position.set(x, base + 1.46, z)
    scene.add(post)
    if (!types.has(label)) {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const g = c.getContext('2d')!
      g.fillStyle = 'white'
      g.strokeStyle = '#d22a24'
      g.lineWidth = 22
      g.lineJoin = 'round'
      g.textAlign = 'center'
      if (exit) {
        g.fillStyle = '#08715d'
        g.fillRect(0, 0, 256, 256)
        g.strokeStyle = 'white'
        g.lineWidth = 5
        g.strokeRect(7, 7, 242, 242)
        g.fillStyle = 'white'
        g.font = 'bold 49px sans-serif'
        g.fillText('SALIDA', 128, 83)
        g.font = 'bold 120px sans-serif'
        g.fillText('↗', 128, 209)
      } else {
        g.beginPath()
        if (yielding) {
          g.moveTo(18, 26)
          g.lineTo(238, 26)
          g.lineTo(128, 229)
          g.closePath()
        } else g.arc(128, 128, 114, 0, Math.PI * 2)
        g.fill()
        g.stroke()
        if (!yielding) {
          g.fillStyle = '#141414'
          g.font = 'bold 117px sans-serif'
          g.fillText(label, 128, 167)
        }
      }
      const map = new T.CanvasTexture(c)
      map.colorSpace = T.SRGBColorSpace
      types.set(label, new T.MeshBasicMaterial({ map, alphaTest: 0.4, side: T.DoubleSide }))
    }
    const panel = new T.Mesh(new T.PlaneGeometry(exit ? 3.8 : 1.02, exit ? 2.35 : 1.02), types.get(label))
    panel.position.set(x - q.dx * d * 0.085, base + 2.64, z - q.dz * d * 0.085)
    panel.rotation.y = Math.atan2(-q.dx * d, -q.dz * d)
    scene.add(panel)
  }
  for (const p of paths) {
    if (p.r.type === 1 && p.len < 205) {
      const d = p.r.a.y < 1 ? 1 : -1
      add(p, d === 1 ? 88 : p.len - 88, d, 'SALIDA')
    }
    if (p.r.type === 0 && p.len > 160) add(p, 65, 1, '50')
    if (p.r.bulb && p.len > 74) add(p, 23, 1, '20')
    for (const { s, j } of p.cuts) if (j.circle) add(p, s + (s < 1 ? 1 : -1) * (j.radius + 9), s < 1 ? -1 : 1, 'yield')
  }
}

export async function start(canvas: HTMLCanvasElement, mini: HTMLCanvasElement, compass: HTMLElement, tags: HTMLElement, update: (mode: Mode, area: string) => void, status: (text: string) => void, signal: AbortSignal) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(49, 1, 0.18, 26000), renderer = new T.WebGLRenderer({ canvas, antialias: true, stencil: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' })
  const fog = new T.FogExp2(0xcbe6f6, 0.0004)
  scene.fog = fog
  const sun = new T.DirectionalLight(0xfff2da, 2.22), hemi = new T.HemisphereLight(0xfffcf7, 0xb7c6dc, 1.69)
  sun.position.set(-65, 90, -45)
  scene.add(sun, hemi)
  status('Loading terrain and ground materials')
  const [land, map] = await Promise.all([island(scene, sun, hemi, Math.min(8, renderer.capabilities.getMaxAnisotropy())), assetImage(ASSET.isle, 'isle.png')])
  if (signal.aborted) {
    renderer.dispose()
    return
  }
  const { height } = land
  // The road network is generated here from src/network.ts – the same code the bake and the audit run.
  status('Building the road network')
  await pause()
  const { paths, m } = build(network()), palette = materials(4)
  lights(paths, m)
  const material = cityMaterial(land.mat, land.mean)
  // All cast shadows share one material and a stencil bit, so overlapping shadows never darken twice.
  const shade = new T.MeshBasicMaterial({ color: 0x0b1722, transparent: true, opacity: 0.4, side: T.DoubleSide, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: T.NotEqualStencilFunc, stencilZPass: T.ReplaceStencilOp })
  shade.forceSinglePass = true
  installRoads(scene, m, palette, height, material, shade)
  signs(scene, paths, height)
  status('Laying out plots, foundations and trees')
  await pause()
  const city = installCity(scene, land, material, shade)
  if (signal.aborted) {
    renderer.dispose()
    return
  }
  const shadow: number[] = []
  for (const p of paths) {
    if (!p.list.some((q) => q.y > 2)) continue
    const edges: number[][] = []
    for (const q of p.list) {
      if (q.y < 1.1) continue
      for (const d of [-1, 1]) {
        const [u, , v] = frame(q, d * (section(p.r, d).total + 0.8)), x = u + q.y * 0.86, z = v + q.y * 0.59
        edges.push([x, height(x, z) + 0.31, z])
        const i = edges.length - 1
        if (i > 1) shadow.push(...edges[i - 2], ...edges[i - 1], ...edges[i])
      }
    }
  }
  const sg = new T.BufferGeometry()
  sg.setAttribute('position', new T.Float32BufferAttribute(shadow, 3))
  const sm = new T.Mesh(sg, shade)
  sm.renderOrder = 4
  scene.add(sm)
  // Establishment name tags, projected to the screen each frame.
  const labels = city.sites.map((s) => {
    const el = document.createElement('div')
    el.className = 'tag'
    el.hidden = true
    el.innerHTML = `<i style="background:${s.color}"></i><b></b><span></span>`
    el.children[1].textContent = s.name
    el.children[2].textContent = s.label
    tags.append(el)
    return { ...s, el, at: new T.Vector3(s.x, s.y, s.z) }
  })
  const ctx = mini.getContext('2d')!, keys = new Set<string>()
  let mode: Mode = 'Aerial', x = 0, z = 0, yaw = 0, pitch = 0.61, r = 240, eye = 0, dirty = true, area = '', streetFov = 69
  let flying = false, altitude = 0, multiplier = 1, timer = 0, overlay: Overlay = 'labels'
  const tip = document.getElementById('tip')!, marker = document.getElementById('position')!, hud = document.getElementById('speed')!
  let saved = { x, z, yaw, pitch, r, mode: mode as Mode, flying, altitude, eye }
  const position = new T.Vector3(), probe = new T.Vector3()
  const fit = () => Math.max(7162 / (0.91 * Math.max(0.55, 1 - 190 / innerHeight)), 4424 / (0.91 * Math.max(0.65, 1 - 60 / innerWidth)))
  function fly() {
    if (flying || mode === 'Map') return
    x = camera.position.x
    z = camera.position.z
    altitude = camera.position.y
    flying = true
  }
  function unlock() {
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  function resize() {
    renderer.setPixelRatio(Math.min(1.6, devicePixelRatio))
    renderer.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.far = Math.max(26000, fit() * 1.5)
    if (mode === 'Map') r = fit()
    dirty = true
  }
  function go(i: number) {
    unlock()
    flying = false
    const [, p, a, dist] = places[i], center = site(p)
    x = center.x
    z = center.z
    yaw = a
    r = dist
    pitch = 0.6
    mode = 'Aerial'
    dirty = true
  }
  /** Shareable camera, also used by verify.mjs: #aerial/x/z/yaw/pitch/distance or #street/x/z/yaw/pitch. */
  function linked() {
    const [name, ...rest] = location.hash.slice(1).split('/'), n = rest.map(Number)
    if ((name !== 'aerial' && name !== 'street') || n.length < 3 || n.some((v) => !Number.isFinite(v))) return false
    unlock()
    keys.clear()
    flying = false
    ;[x, z, yaw] = n
    mode = name === 'street' ? 'Street' : 'Aerial'
    pitch = clamp(n[3] ?? (name === 'street' ? 0.06 : 0.6), -0.95, 1.566)
    if (name === 'aerial') r = clamp(n[4] ?? 300, 18, 10500)
    else streetFov = 69
    dirty = true
    return true
  }
  /** What stands under the cursor: name and plan data of the plot, with its foundation outlined. */
  let under = ''
  function inspect(e: PointerEvent) {
    probe.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    let px = 0, pz = 0, t = -1, y = height(x, z)
    if (mode !== 'Map' && !document.pointerLockElement && probe.y < -0.01)
      for (let i = 0; i < 6; i++) {
        t = (y - camera.position.y) / probe.y
        px = camera.position.x + probe.x * t
        pz = camera.position.z + probe.z * t
        y = height(px, pz)
      }
    const p = t > 0 && t < 2600 ? city.pick(px, pz) : city.pick(1e9, 1e9), id = p?.id ?? ''
    tip.hidden = !p
    tip.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - 250)}px,${Math.min(e.clientY + 18, innerHeight - 170)}px)`
    if (id === under) return
    under = id
    dirty = true
    if (!p) return
    const m2 = (v: number) => `${v.toLocaleString('en-US')} m²`
    tip.replaceChildren(...[['b', p.id], ['small', p.name ? `${KINDS[p.kind].label} · ${p.name}` : KINDS[p.kind].label], ...[['Footprint', p.shape + (p.podium ? ` on ${p.podium.toLowerCase()} podium` : '')], ['District', `${p.district} · ${ZONES[p.zone]}`], ['Foundation', p.plate ? m2(p.plate) : 'none'], ['Plot', m2(p.lot)], ...(p.stalls ? [['Parking', `${p.stalls} bays`]] : [])].map((r) => ['p', ...r])].map(([tag, ...text]) => {
      const el = document.createElement(tag)
      for (const v of text) el.append(tag === 'p' ? Object.assign(document.createElement('span'), { textContent: v }) : v)
      return el
    }))
  }
  /** Frame one establishment from the air. */
  function flyTo(px: number, pz: number, size: number) {
    unlock()
    keys.clear()
    flying = false
    x = px
    z = pz
    r = clamp(size * 2.4, 95, 1100)
    pitch = 0.68
    mode = 'Aerial'
    dirty = true
  }
  function closest(lock = false) {
    let distance = Infinity, path = paths[0], s = 0
    for (const p of paths) {
      if (Math.abs(p.r.a.x - x) > distance + p.len || Math.abs(p.r.a.z - z) > distance + p.len) continue
      const n = nearest(p, x, z)
      if (n.distance < distance && (!lock || Math.abs(n.p.y - eye) < 1.3)) {
        path = p
        s = n.s
        distance = n.distance
      }
    }
    return { path, s, distance }
  }
  function view(next: Mode) {
    if (mode === next) return
    keys.clear()
    if (next === 'Map') {
      unlock()
      pointers.clear()
      hud.hidden = true
      saved = { x, z, yaw, pitch, r, mode, flying, altitude, eye }
      position.copy(camera.position)
      flying = false
      x = z = yaw = 0
      pitch = Math.PI / 2
      r = fit()
      mode = 'Map'
      dirty = true
      return
    }
    if (mode === 'Map') {
      ;({ x, z, yaw, pitch, r, mode, flying, altitude, eye } = saved)
      dirty = true
      if (next === mode) return
    }
    flying = false
    unlock()
    if (next === 'Street') {
      const { path, s } = closest(), t = at(path.list, clamp(s, Math.min(52, path.len * 0.42), Math.max(path.len * 0.58, path.len - 52))), d = path.r.l.lanes && Math.sin(yaw) * t.dx - Math.cos(yaw) * t.dz < 0 ? -1 : 1
      ;[x, eye, z] = frame(t, d * (section(path.r, d).inner + path.r.lane * 0.5))
      yaw = Math.atan2(d * t.dx, -d * t.dz)
      pitch = 0.078
      streetFov = 69
    } else if (next === 'Aerial' && (mode === 'Street' || pitch < 0.3)) {
      pitch = 0.6
      r = 195
    }
    mode = next
    dirty = true
  }
  function toggleMap() {
    view(mode === 'Map' ? saved.mode : 'Map')
  }
  function zoom(f: number) {
    if (mode === 'Map') r = clamp(r * f, 50, fit())
    else if (flying && mode === 'Aerial') altitude = clamp(altitude * f, height(x, z) + 1.8, 4500)
    else if (mode === 'Street') streetFov = clamp(streetFov * f, 30, 95)
    else r = clamp(r * f, 18, Math.max(10500, 6200 / camera.aspect))
    dirty = true
  }
  function draw() {
    const street = mode === 'Street', dist = street || flying ? 0 : r, level = height(x, z), horizontal = dist * Math.cos(pitch), dx = Math.sin(yaw), dz = -Math.cos(yaw)
    if (street && !flying) {
      const n = closest(true)
      eye = n.distance < 16 ? at(n.path.list, n.s).y : 0
    }
    if (flying) altitude = clamp(altitude, level + 1.77, 4500)
    camera.position.set(x - dx * horizontal, flying ? altitude : level + (street ? 1.77 + eye : dist * Math.sin(pitch)), z - dz * horizontal)
    camera.rotation.order = 'YXZ'
    camera.rotation.set(-pitch, -yaw, 0)
    camera.fov = street ? streetFov : 49
    camera.updateProjectionMatrix()
    marker.hidden = mode !== 'Map'
    if (mode === 'Map') {
      camera.updateMatrixWorld()
      const p = position.clone().project(camera)
      marker.style.left = `${50 * (1 + p.x)}%`
      marker.style.top = `${50 * (1 - p.y)}%`
      marker.style.transform = `translate(-50%,-50%) rotate(${saved.yaw}rad)`
    }
    const range = flying ? Math.max(altitude * 1.5, 190) : r
    land.sky.position.copy(camera.position)
    fog.density = land.mat.uniforms.mist.value = mode === 'Map' ? 0 : Math.min(0.00078, 0.26 / range)
    for (const o of scene.children) {
      if (!(o instanceof T.Mesh)) continue
      const key = o.userData.layer
      if (key) {
        const sphere = o.geometry.boundingSphere, dist = sphere.center.distanceTo(camera.position) - sphere.radius
        const detail = ['white', 'yellow', 'metal', 'wall', 'dirt', 'wear', 'tire'].includes(key)
        o.visible = dist < (detail ? 680 : Math.max(range * 4, 1700)) || (!detail && mode === 'Map')
      } else if (o.userData.terrain) o.visible = mode === 'Map' || o.position.distanceTo(camera.position) < Math.max(2100, range * 4.8)
    }
    city.update(camera.position, range)
    renderer.render(scene, camera)
    canvas.dataset.stats = `${renderer.info.render.calls} calls, ${(renderer.info.render.triangles / 1e6).toFixed(2)} M triangles`
    // Name tags: nearest establishments only, so a wide view is never buried in text.
    const reach = overlay === 'off' ? 0 : mode === 'Map' ? (r < 3200 ? 1e9 : 0) : Math.max(650, range * 3.2)
    const shown = new Set<(typeof labels)[number]>(), taken: number[][] = [], wide = innerWidth > 730
    if (reach > 0)
      for (const tag of labels.map((tag) => ({ tag, far: tag.at.distanceTo(camera.position) })).sort((a, b) => a.far - b.far)) {
        if (tag.far > reach) break
        probe.copy(tag.tag.at).project(camera)
        if (probe.z >= 1 || Math.abs(probe.x) > 1.02 || Math.abs(probe.y) > 1.02) continue
        const px = (probe.x + 1) * 0.5 * innerWidth, py = (1 - probe.y) * 0.5 * innerHeight, half = 20 + 3.3 * tag.tag.name.length + (wide ? 3 * tag.tag.label.length + 4 : 0)
        if (taken.some((t) => Math.abs(t[0] - px) < t[2] + half && Math.abs(t[1] - py) < 27)) continue
        taken.push([px, py, half])
        tag.tag.el.style.left = `${px}px`
        tag.tag.el.style.top = `${py}px`
        shown.add(tag.tag)
      }
    for (const tag of labels) tag.el.hidden = !shown.has(tag)
    const name = places.reduce((best, p) => {
      const a = site(p[1]), b = site(best[1])
      return Math.hypot(x - a.x, z - a.z) < Math.hypot(x - b.x, z - b.z) ? p : best
    })[0]
    area = mode === 'Map' ? 'Isla Mujeres' : name
    update(mode, area)
    compass.style.transform = `rotate(${-yaw}rad)`
    const w = mini.width, h = mini.height, k = mode === 'Map' ? 0.029 : 0.42
    ctx.fillStyle = '#153a49'
    ctx.fillRect(0, 0, w, h)
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.scale(k, k)
    ctx.translate(-x, -z)
    ctx.globalAlpha = 0.18
    ctx.drawImage(map, -2211, -3580, 4423, 7161)
    ctx.globalAlpha = 1
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const p of paths) {
      if (Math.abs(x - p.r.a.x) > p.len + w / k || Math.abs(z - p.r.a.z) > p.len + h / k) continue
      ctx.strokeStyle = p.r.type <= 1 ? '#dfe9e8' : '#98acb2'
      ctx.lineWidth = Math.max(1.5 / k, p.r.type <= 1 ? 11 : 5)
      ctx.beginPath()
      for (const q of p.list) ctx.lineTo(q.x, q.z)
      ctx.stroke()
    }
    for (const s of labels) {
      if (Math.abs(x - s.x) > w / k || Math.abs(z - s.z) > h / k) continue
      ctx.fillStyle = s.color
      ctx.beginPath()
      ctx.arc(s.x, s.z, 5 / k, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    if (mode !== 'Map') {
      ctx.save()
      ctx.translate(w / 2, h / 2)
      ctx.rotate(yaw)
      ctx.beginPath()
      ctx.arc(0, 0, 43, 0, Math.PI * 2)
      ctx.fillStyle = '#2efbc32f'
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(0, -22)
      ctx.lineTo(16, 17)
      ctx.lineTo(0, 10)
      ctx.lineTo(-16, 17)
      ctx.closePath()
      ctx.fillStyle = '#46f9c5'
      ctx.strokeStyle = '#092d30'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.fill()
      ctx.restore()
    }
  }
  const pointers = new Map<number, [number, number]>()
  let moved = 0, prevPinch = 0
  function pan(a: number, b: number) {
    x = clamp(x + a * Math.cos(yaw) + b * Math.sin(yaw), -2200, 2200)
    z = clamp(z + a * Math.sin(yaw) - b * Math.cos(yaw), -3500, 3500)
    dirty = true
  }
  const opt = { signal }
  window.addEventListener('resize', resize, opt)
  window.addEventListener('blur', () => keys.clear(), opt)
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase()
    if (e.repeat || document.querySelector('.backdrop') || (e.target instanceof HTMLElement && e.target.closest('input,textarea'))) return
    if (k === 'escape') {
      unlock()
      if (mode === 'Map') view(saved.mode)
      return
    }
    if (k === 'm' || k === '3') {
      toggleMap()
      return
    }
    if (k === '1') view('Aerial')
    if (k === '2') view('Street')
    if (k === 'home') go(0)
    keys.add(k)
  }, opt)
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), opt)
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    const delta = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1), -200, 200)
    if (mode === 'Map') {
      const before = r
      zoom(Math.exp(delta * 0.0025))
      const scale = ((before - r) * 0.91) / innerHeight
      pan((e.clientX - innerWidth / 2) * scale, (innerHeight / 2 - e.clientY) * scale)
      return
    }
    multiplier = clamp(multiplier * Math.exp(-delta * 0.002), 0.15, 5)
    hud.textContent = `Speed  ${multiplier.toFixed(2)}×`
    hud.hidden = false
    clearTimeout(timer)
    timer = window.setTimeout(() => (hud.hidden = true), 1300)
  }, { signal, passive: false })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt)
  canvas.addEventListener('click', async (e) => {
    if (mode === 'Map' || document.pointerLockElement || moved > 4 || (e as PointerEvent).pointerType === 'touch') return
    try {
      await canvas.requestPointerLock()
    } catch {
      /* Browsers can deny relock immediately after Esc. Drag remains available. */
    }
  }, opt)
  document.addEventListener('pointerlockchange', () => {
    pointers.clear()
    keys.clear()
    dirty = true
    if (document.pointerLockElement === canvas) {
      if (mode === 'Map') unlock()
      else fly()
    }
  }, opt)
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas || mode === 'Map') return
    yaw += e.movementX * 0.0022
    pitch = clamp(pitch + e.movementY * 0.0022, -1.55, 1.5707)
    dirty = true
  }, opt)
  canvas.addEventListener('pointerdown', (e) => {
    if (document.pointerLockElement) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    moved = 0
    prevPinch = 0
  }, opt)
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId)
    if (!last) {
      if (e.pointerType !== 'touch') inspect(e)
      return
    }
    tip.hidden = true
    const a = e.clientX - last[0], b = e.clientY - last[1]
    moved += Math.abs(a) + Math.abs(b)
    pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.size === 2) {
      const [u, v] = Array.from(pointers.values()), d = Math.hypot(u[0] - v[0], u[1] - v[1])
      if (prevPinch && d > 0) {
        zoom(prevPinch / d)
        const scale = mode === 'Street' ? 0.05 : (r * 0.455) / innerHeight
        pan(-a * scale, (b * scale) / (mode === 'Street' ? 1 : Math.max(0.2, Math.sin(pitch))))
      }
      prevPinch = d
      moved = 20
      return
    }
    if (mode === 'Map' || (mode === 'Aerial' && (e.buttons === 2 || e.shiftKey))) {
      const k = (r * 0.91) / innerHeight
      pan(-a * k, (b * k) / Math.sin(pitch))
    } else {
      yaw -= a * 0.005
      pitch = clamp(pitch + b * 0.004, mode === 'Street' ? -0.95 : 0.13, 1.566)
      dirty = true
    }
  }, opt)
  canvas.addEventListener('pointerup', (e) => {
    pointers.delete(e.pointerId)
    if (e.pointerType === 'touch' && moved < 6) inspect(e)
  }, opt)
  canvas.addEventListener('pointerleave', () => (tip.hidden = true), opt)
  window.addEventListener('hashchange', linked, opt)
  canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId), opt)
  let then = performance.now()
  function loop(now: number) {
    if (signal.aborted) return
    const dt = Math.min(0.07, (now - then) / 1000)
    then = now
    const key = (a: string, b: string) => +(keys.has(a) || keys.has(b)), a = key('d', 'arrowright') - key('a', 'arrowleft'), b = key('w', 'arrowup') - key('s', 'arrowdown'), vertical = +keys.has('e') - +keys.has('q')
    const base = mode === 'Street' ? 8 : clamp(r * 0.56, 16, 150)
    const speed = dt * (mode === 'Map' ? r * 0.55 : Math.min(480, base * multiplier * (keys.has('shift') ? 3 : 1)))
    if (vertical && mode !== 'Map') {
      fly()
      altitude += vertical * speed
      dirty = true
    }
    if (a || b) pan(speed * a, speed * b)
    if (dirty) {
      draw()
      dirty = false
    }
    requestAnimationFrame(loop)
  }
  resize()
  if (!linked()) go(0)
  loop(then)
  signal.addEventListener('abort', () => {
    unlock()
    clearTimeout(timer)
    for (const tag of labels) tag.el.remove()
    scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose()
        for (const material of [o.material].flat()) material.dispose()
      }
    })
    land.dispose()
    renderer.dispose()
  })
  return {
    toggleMap, view, zoom, go, fly: flyTo,
    north() {
      yaw = 0
      dirty = true
    },
    reset() {
      go(0)
    },
    overlay(next: Overlay) {
      overlay = next
      city.tint(next === 'zones')
      dirty = true
    },
  } satisfies Control
}
