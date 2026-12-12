import { BLOCKS, buildLegs, hoverInfo, MAP_DOMAINS, type Block, type BlockId, type MapDomain, type Pt } from './socmap'
import type { MotionTier } from './motion'

type Paint = string | CanvasGradient
type Ramp = string | string[]
type Region = { p: Pt[]; mid: Pt; id: BlockId; u: Block; active: boolean }
// Group the narrow IPs for the overview only. Each tile keeps its own hit target.
const ISP = new Set<BlockId>(['rawf', 'color', 'yuvsc', 'mlsc', 'mtnr', 'msnr', 'mcsc'])
type Ray = { p: Pt[]; col: string; distances: number[]; length: number; speed: number; start: number; extra: boolean }

const palettes = [
  ['#39f8e4', '#1ebcff', '#5574fc'],
  ['#95a6ff', '#9055ff', '#ff84da'],
  ['#5ae9ff', '#6287ff', '#af67ff'],
  ['#75ffd5', '#23c98b', '#3fc3c6'],
  ['#ffbc69', '#ff8576', '#bb7bf9'],
  ['#f4aaff', '#b174ff', '#42bcff'],
]

/** The package and IPs are painted only on resize / domain change. Light trails
 * have their own layer so the motion governor can pause them without a redraw. */
export function mountChip(plane: HTMLCanvasElement, light: HTMLCanvasElement, tip: HTMLElement, domain: MapDomain) {
  const stage = plane.parentElement!
  const hero = stage.closest('.hx-hero')
  const ctx = plane.getContext('2d')!,
    overlay = light.getContext('2d')!
  if (!ctx || !overlay) return null
  let width = 0,
    height = 0,
    center: Pt = [0, 0],
    unit = 1,
    links: Ray[] = [],
    wave: Ray[] = [],
    fires: [Pt, string, number][] = [],
    blocks: Region[] = []
  let raf = 0,
    seed = 26,
    elapsed = 0,
    hovered = -1,
    motion: MotionTier = 'still'
  const legs = buildLegs(domain)
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const blend = (c: string, alpha: number) =>
    c +
    Math.round(Math.max(0, Math.min(1, alpha)) * 255)
      .toString(16)
      .padStart(2, '0')
  const project = (x: number, y: number, z = 0): Pt => {
    const a = x * 0.846 + y * 0.533,
      b = y * 0.846 - x * 0.533,
      k = 1 / (1 - b / 1920)
    return [center[0] + unit * a * k, center[1] + unit * (b * 0.545 - z * 0.916) * k]
  }
  function path(arr: Pt[], color: Paint, stroke = 0, closed = false, g = ctx) {
    g.beginPath()
    for (const [x, y] of arr) g.lineTo(x, y)
    if (closed) g.closePath()
    if (stroke) {
      g.lineWidth = stroke
      g.strokeStyle = color
      g.stroke()
    } else {
      g.fillStyle = color
      g.fill()
    }
  }
  function dot(p: Pt, r: number, col: string, g = ctx) {
    g.beginPath()
    g.arc(...p, r, 0, Math.PI * 2)
    g.fillStyle = col
    g.fill()
  }
  function bloom([x, y]: Pt, r: number, col: string, op = 0.6, g = ctx) {
    const grad = g.createRadialGradient(x, y, 0, x, y, r)
    for (const [k, a] of [
      [0, op],
      [0.12, 0.63 * op],
      [0.48, 0.18 * op],
      [1, 0],
    ])
      grad.addColorStop(k, blend(col, a))
    g.fillStyle = grad
    g.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  function grad(p: Pt, q: Pt, colors: string[], g = ctx) {
    const c = g.createLinearGradient(...p, ...q)
    colors.forEach((k, i) => c.addColorStop(i / (colors.length - 1), k))
    return c
  }
  function box(x: number, y: number, w: number, h: number, z: number, r = 0) {
    return [
      [x + r, y],
      [x + w - r, y],
      [x + w, y + r],
      [x + w, y + h - r],
      [x + w - r, y + h],
      [x + r, y + h],
      [x, y + h - r],
      [x, y + r],
    ].map(([a, b]) => project(a, b, z))
  }
  const face = (x: number, y: number, w: number, h: number, z: number, fill: Ramp | null, edge: Ramp | null, r = 0, s = 0.8) => {
    const p = box(x, y, w, h, z, r)
    if (fill) path(p, Array.isArray(fill) ? grad(p[0], p[4], fill) : fill)
    if (edge) path(p, Array.isArray(edge) ? grad(p[1], p[5], edge) : edge, s * unit, true)
  }
  function slab(x: number, y: number, w: number, h: number, z: number, d: number, top: Ramp, side: string[], edge: Ramp, r = 5) {
    const p = box(x, y, w, h, z, r),
      b = box(x, y, w, h, z - d, r)
    for (const i of [4, 5, 6, 7]) {
      const a = [p[i], p[(i + 1) % 8], b[(i + 1) % 8], b[i]]
      path(a, grad(p[i], b[i], side))
      if (i === 6) path(a, '#01051f60')
    }
    face(x, y, w, h, z, top, edge, r, 1.15)
  }
  function lane(p: Pt[], col: string, width = 1.5, amount = 0.65) {
    const g = grad(p[0], p[p.length - 1], [blend(col, 0.018), blend(col, amount * 0.29), blend(col, amount), blend(col, 0.24)])
    path(p, g, width * unit)
  }
  function route(p: Pt[], col: string, w: number, opacity = 1) {
    for (const [size, al] of [
      [16, 0.044],
      [8, 0.09],
      [4, 0.24],
      [1, 0.9],
    ])
      path(p, blend(col, opacity * al), w * size * unit)
    path(p, blend('#e4ffff', opacity * 0.75), 0.46 * w * unit)
  }
  function lengthInfo(p: Pt[], col: string, slow: boolean, extra: boolean) {
    const distances = [0]
    for (let j = 1; j < p.length; j++)
      distances.push(distances[distances.length - 1] + Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]))
    return {
      p,
      col,
      distances,
      length: distances[distances.length - 1],
      speed: (slow ? 42 : 95) * (rand() * 0.6 + 0.9) * unit,
      start: rand(),
      extra,
    }
  }
  function drawPackage() {
    if (!stage.clientWidth || !stage.clientHeight) return
    width = stage.clientWidth
    height = stage.clientHeight
    // Bound both layers on high-DPI and maximized displays.
    const ratio = Math.min(2, Math.max(1.5, window.devicePixelRatio), Math.sqrt(4_000_000 / (width * height)))
    for (const canvas of [plane, light]) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
    }
    hovered = -1
    tip.hidden = true
    for (const g of [ctx, overlay]) {
      g.scale(ratio, ratio)
      g.lineCap = 'round'
      g.lineJoin = 'round'
    }
    // Fit the projected package more tightly in the hero. In the stacked layout
    // the route caption sits below the die, while the traces still fill the canvas.
    const stacked = hero && getComputedStyle(hero).flexDirection === 'column'
    const available = stacked ? height - 26 : height
    center = [width * 0.5, available * 0.496]
    unit = hero ? Math.min(width / 592, available / 312) : Math.min(width / 678, height / 369)
    seed = 18670
    links = []
    fires = []
    blocks = []
    wave = []
    const [a, b, c] = palettes[MAP_DOMAINS.indexOf(domain)]
    const flare = (x: number, y: number, r: number, col: string, alpha: number) => bloom(project(x, y, 0), r * unit, col, alpha)
    flare(10, -40, 430, b, 0.28)
    flare(-145, 55, 235, a, 0.245)
    flare(110, 70, 254, c, 0.43)
    for (let i = -21; i <= 21; i++)
      for (let j = -21; j <= 21; j++) {
        const xy = project(i * 26, j * 26, -8)
        dot(xy, 0.72, blend('#73b4ff', 0.07 + rand() * 0.3))
        if ((i + 2) % 5 === 0 && (j + 2) % 5 === 0) {
          for (const k of [-1, 1])
            path([project(i * 26 - 4, j * 26 + k * 4, -8), project(i * 26 + 4, j * 26 - k * 4, -8)], '#82a9ff44', 0.6)
        }
      }
    for (let i = -20; i <= 20; i++)
      for (const h of [0, 1])
        path(
          [
            h ? project(-610, i * 52, -10) : project(i * 52, -610, -10),
            h ? project(610, i * 52, -10) : project(i * 52, 610, -10),
          ],
          '#6591da18',
          0.62,
        )
    for (let k = 0; k < 4; k++) {
      const edgePoint = (j: number, t: number, z = -2) =>
        [() => project(t, -j, z), () => project(j, t, z), () => project(t, j, z), () => project(-j, t, z)][k]()
      const w = k % 2 ? 210 : 167,
        sz = k % 2 ? 158 : 198
      for (let i = -32; i <= 32; i++) {
        const t = i * (sz / 34),
          band = Math.floor(i / 6)
        const start = w - 12,
          m = w + 39 + (Math.abs(band) % 3) * 35 + (i % 6) * 2.4
        const finish = m + 32 + Math.abs(band) * 11,
          delta = Math.sign(i || 1) * (finish - m)
        const end = finish + 60 + rand() * 356,
          col = [a, b, c][Math.abs(band + k) % 3]
        const p = [edgePoint(start, t), edgePoint(m, t), edgePoint(finish, t + delta), edgePoint(end, t + delta)]
        const hot = rand() > 0.86
        lane(p, col, hot ? 1.65 : rand() * 0.9 + 0.25, hot ? 0.87 : 0.22 + rand() * 0.32)
        if (rand() < 0.6) dot(p[2], (rand() * 1.9 + 0.45) * unit, blend(col, hot ? 0.83 : 0.36))
        if (hot) {
          const p2 = [edgePoint(w + 4, t), ...p.slice(1)]
          lane(p2, col, 10, 0.14)
          lane(p2, col, 0.72, 1)
          links.push(lengthInfo(rand() > 0.5 ? p2 : p2.reverse(), col, false, true))
        }
      }
      for (let i = 0; i < 60; i++) {
        const r = w + 55 + rand() * 240,
          t = (rand() - 0.5) * 460,
          p = edgePoint(r, t)
        dot(p, (0.3 + rand() * 1.2) * unit, blend('#baddff', rand() * 0.48 + 0.12))
        if (i % 7 === 0) {
          bloom(p, 8 * unit, i % 2 ? a : c, 0.36)
          fires.push([p, i % 2 ? a : c, rand() * 8])
        }
      }
    }
    // Package substrate, contact ring, gold connectors and laminated glass
    for (let i = 0; i < 4; i++)
      face(-217 - i * 8, -172 - i * 8, 434 + i * 16, 344 + i * 16, -3, null, blend(b, 0.44 - i * 0.098), 9, 1)
    face(-218, -173, 436, 346, 0, '#030a1aef', null, 11)
    slab(
      -209,
      -163,
      418,
      326,
      9,
      8,
      ['#173d61', '#0e263c', '#050924'],
      ['#244374', '#041124', '#070e26', '#162843'],
      ['#184772', c, b],
      10,
    )
    slab(-207, -161, 414, 322, 13, 4, ['#1b6d90', '#101b42'], ['#061839', b, '#08153d'], [a, b, c], 10)
    slab(
      -206,
      -160,
      412,
      320,
      23,
      10,
      ['#173758', '#0d1c39', '#203662'],
      ['#203e61', '#111d31', '#020b24'],
      ['#518bb0', '#9cd3f7', '#2780be'],
      9,
    )
    face(-201, -155, 402, 310, 23, null, '#5b81a988', 8)
    for (let k = 0; k < 2; k++)
      for (let j = 0; j < 93; j++) {
        const t = (j - 46) * (k ? 4.15 : 3.17)
        const pin = (z: number) => (k ? project(t, 160, z) : project(-206, t, z))
        const material = rand() > 0.86 ? '#b4edff' : rand() > 0.34 ? '#4776a0' : '#234575'
        path([pin(20), pin(15)], material, (j % 4 === 0 ? 1.9 : 1.25) * unit)
        for (const side of [1, -1]) {
          const x = k ? t : side * 197,
            y = k ? side * 152 : t
          const col = rand() > 0.51 ? '#eca765' : '#f6d599'
          face(x - (k ? 1.15 : 3.8), y - (k ? 3.3 : 1.1), k ? 2.3 : 7.6, k ? 6.6 : 2.2, 23.4, [col, '#835643', col], null)
        }
      }
    for (let j = 0; j < 3; j++) {
      const w = 192 - j * 3,
        h = 147 - j * 3,
        z = 29 + j * 5
      slab(
        -w,
        -h,
        w * 2,
        h * 2,
        z,
        4.9,
        ['#102345', '#0a1631', '#101f46'],
        ['#142d57', blend([a, b, c][j], 0.78), '#010e28'],
        [b, '#dbfaff', a],
        6,
      )
    }
    const rim = [project(-186, -134, 40), project(-186, 135, 40), project(-181, 141, 40), project(180, 141, 40)]
    route(rim, b, 1.6, 0.8)
    for (const p of [rim[0], rim[2], rim[3], project(184, -134, 40)]) {
      bloom(p, 34 * unit, b, 0.72)
      bloom(p, 11 * unit, '#8cffff', 0.77)
      dot(p, 1.65 * unit, '#fff')
      const x = p[0],
        y = p[1]
      path(
        [
          [x - unit * 37, y],
          [x + unit * 37, y],
        ],
        grad([x - unit * 37, y], [x + unit * 37, y], ['#b8faff00', '#beffffcc', '#fffaff00']),
        1,
      )
    }
    for (let j = 0; j < 14; j++)
      face(
        -181 + j * 0.76,
        -136 + j * 0.76,
        362 - j * 1.52,
        272 - j * 1.52,
        40,
        null,
        blend(j % 2 ? '#88afff' : '#6ed5ff', rand() * 0.38),
        4,
        0.4,
      )
    // Die regions follow the app's simplified map. Rectangles are projected independently.
    const code = {
      cpu: 'CPU',
      gpu: 'GPU',
      npu: 'NPU',
      ufs: 'UFS',
      modem: 'CP',
      rawf: 'RAW',
      csis: 'CSIS',
      color: 'ISP',
      yuvsc: 'YUV',
      mlsc: 'MLSC',
      mtnr: 'MTNR',
      msnr: 'MSNR',
      mcsc: 'MCSC',
      gdc: 'GDC',
      mem: 'LLC',
      mfc: 'MFC',
      dpu: 'DPU',
      g2d: 'G2D',
      abox: 'ABOX',
    }
    const on = new Set(legs.flatMap((leg) => [leg.a, leg.b]))
    const ink = { sw: '#ffbe70', rt: a, m2m: b, mem: '#6aaaff', post: '#bf8eff', out: c }
    const mapPoint = (x: number, y: number): Pt => [(x - 560) * 0.373, (y - 323) * 0.497]
    for (let i = 0; i < 128; i++) {
      const x = rand() * 322 - 161,
        y = rand() * 242 - 121,
        t = rand() * 18
      path(
        [project(x, y, 41), project(x + t * 0.5, y, 41), project(x + t * 0.5, y + t * 0.4, 41)],
        blend(b, rand() * 0.6),
        0.7 * unit,
      )
    }
    for (const [id, u] of Object.entries(BLOCKS) as [BlockId, Block][]) {
      const [x, y] = mapPoint(u.x, u.y),
        w = u.w * 0.373,
        h = u.h * 0.497,
        active = on.has(id),
        col = active ? ink[u.k] : '#6390c6',
        z = active ? 48 : 44
      const p = box(x, y, w, h, z, 2),
        mid = project(x + w / 2, y + h / 2, z)
      const style = active ? [blend(col, 0.38), '#0b2750', blend(col, 0.55)] : ['#172c49', '#101e39', '#233354']
      slab(
        x,
        y,
        w,
        h,
        z,
        z - 41,
        style,
        ['#345282', blend(col, 0.46), '#000b1c'],
        active ? [col, '#f4ffff', col] : '#5180aa',
        2.3,
      )
      face(x + 1.6, y + 1.6, w - 3.2, h - 3.2, z + 0.4, null, blend(col, 0.75), 1, 0.56)
      const nx = Math.floor(w / 6),
        ny = Math.floor(h / 7)
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          const sx = (w - 6) / nx,
            sy = (h - 6) / ny
          const color = rand() > 0.88 ? '#e8f7ff' : col
          face(
            x + 3 + i * sx,
            y + 3 + j * sy,
            sx - 1,
            sy - 1,
            z + 0.6,
            blend(color, 0.045 + rand() * (active ? 0.49 : 0.27)),
            null,
          )
        }
      if (w > 37) {
        const cols = w > 74 ? 4 : 2
        for (let j = 0; j < cols; j++)
          face(x + 3 + ((w - 5) * j) / cols, y + 3, (w - 5) / cols - 1, h - 6, z + 0.92, null, blend(col, 0.65), 0, 0.86)
      }
      if (active) {
        bloom(mid, 0.72 * Math.max(w, h) * unit, col, 0.2)
        route([p[6], p[7], p[0], p[1]], col, 0.95, 0.72)
      }
      blocks.push({ p, mid, id, u, active })
    }
    for (const { k: key, pts } of legs) {
      const p = pts.map(([x, y]) => project(...mapPoint(x, y), 49)),
        col = ink[key]
      route(p, col, 1.58, 0.85)
      if (p.length > 1) wave.push(lengthInfo(p, col, true, false))
      for (const xy of [p[0], p[p.length - 1]]) {
        dot(xy, 1.24 * unit, '#e8ffff')
        bloom(xy, 6 * unit, col, 0.62)
      }
    }
    for (const { u, mid, id, active } of blocks) {
      // Anchor the shared ISP label on RGBP, at the centre of the processing row.
      const isp = id === 'color'
      if (u.w < 114 && !isp) continue
      const label = code[id]
      if (unit < 0.66) continue
      ctx.save()
      ctx.translate(...mid)
      ctx.transform(0.93, -0.321, 0.44, 0.8, 0, 0)
      const font = unit * (isp || u.w >= 165 ? 15 : 12)
      ctx.font = 'bold ' + font + 'px Consolas,monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.shadowColor = '#020815'
      ctx.shadowBlur = 6 * unit
      ctx.lineWidth = 2.4 * unit
      ctx.strokeStyle = '#061934aa'
      ctx.strokeText(label, 0, 0)
      ctx.fillStyle = active ? '#ffffff' : '#a3bdde'
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }

    ctx.globalCompositeOperation = 'screen'
    for (const [x, y, col, str] of [
      [-178, -110, a, 0.8],
      [22, -126, b, 0.68],
      [172, 78, c, 0.83],
      [-127, 134, b, 0.78],
      [-22, 29, a, 0.5],
    ] as const) {
      const p = project(x, y, 45)
      bloom(p, 86 * unit, col, 0.36 * str)
      ctx.save()
      ctx.translate(...p)
      ctx.rotate(-0.312)
      ctx.scale(1, 0.047)
      bloom([0, 0], 66 * unit, col, str * 0.8)
      ctx.restore()
    }
    ctx.globalCompositeOperation = 'source-over'
    for (let i = 0; i < 45; i++) {
      const x = rand() * 344 - 172,
        y = rand() * 258 - 129,
        z = rand() * 76 + 50,
        p = project(x, y, z)
      const t = i % 3 ? b : a
      dot(p, rand() * unit, blend('#d5f4ff', 0.4))
      if (i % 7 === 0) {
        path([p, project(x, y, 49)], grad(p, project(x, y, 49), [blend(t, 0.7), blend(t, 0)]), 0.68 * unit)
        bloom(p, 5 * unit, t, 0.7)
        fires.push([p, t, rand() * 6])
      }
    }
    motionUpdate()
  }

  function position(ray: Ray, d: number): Pt {
    const { p, distances } = ray
    for (let k = 1; k < p.length; k++)
      if (distances[k] >= d) {
        const f = (d - distances[k - 1]) / (distances[k] - distances[k - 1] || 1)
        return p[k].map((c, i) => p[k - 1][i] + f * (c - p[k - 1][i])) as Pt
      }
    return p[p.length - 1]
  }
  function animate(t: number) {
    overlay.clearRect(0, 0, width, height)
    overlay.globalCompositeOperation = 'lighter'
    for (const ray of motion === 'lite' ? wave : [...links, ...wave]) {
      const { length, col, extra } = ray
      if (length < 6 * unit) continue
      const d = (t * ray.speed + ray.start * length) % (length + unit * 42)
      if (d > length) continue
      const pt = position(ray, d),
        start = Math.max(0, d - (extra ? 60 : 24) * unit),
        tail = position(ray, start)
      const streak = [tail, ...ray.p.filter((_, k) => ray.distances[k] > start && ray.distances[k] < d), pt]
      path(streak, grad(tail, pt, [blend(col, 0), blend(col, 0.85), '#ffffff']), 1.7 * unit, false, overlay)
      bloom(pt, unit * (extra ? 12 : 10), col, 0.83, overlay)
      dot(pt, 1.45 * unit, '#e6ffff', overlay)
    }
    if (motion !== 'lite')
      for (const [p, col, offset] of fires) {
        const v = 0.5 + 0.5 * Math.cos(t * 1.8 + offset)
        bloom(p, 12 * unit, col, v * 0.65, overlay)
        dot(p, (0.5 + v) * unit, blend('#fffaff', v), overlay)
      }
    overlay.globalCompositeOperation = 'source-over'
    if (hovered >= 0 && blocks[hovered]) path(blocks[hovered].p, '#fff', unit * 1.9, true, overlay)
  }
  let prev = 0
  function frame(now: number) {
    if (now - prev >= 1000 / (motion === 'lite' ? 15 : 30) - 1) {
      elapsed += Math.min(80, now - prev) / 1000
      prev = now
      animate(elapsed)
    }
    raf = requestAnimationFrame(frame)
  }
  function motionUpdate() {
    cancelAnimationFrame(raf)
    prev = performance.now()
    animate(elapsed)
    if (motion !== 'still' && width && height) raf = requestAnimationFrame(frame)
  }
  let timeout = 0
  const observer = new ResizeObserver(() => {
    clearTimeout(timeout)
    if (stage.clientWidth === width && stage.clientHeight === height) return
    timeout = window.setTimeout(drawPackage, 60)
  })
  observer.observe(stage)
  function clearTip() {
    hovered = -1
    tip.hidden = true
    animate(elapsed)
  }
  plane.onpointerleave = clearTip
  plane.onpointermove = (e) => {
    const r = plane.getBoundingClientRect(),
      x = ((e.clientX - r.x) * width) / r.width,
      y = ((e.clientY - r.y) * height) / r.height
    const hit = blocks.findIndex((b) => {
      let inside = false
      for (let i = 0, j = b.p.length - 1; i < b.p.length; j = i++) {
        const [a, h] = b.p[i],
          [c, k] = b.p[j]
        if (h > y !== k > y && x < ((c - a) * (y - h)) / (k - h) + a) inside = !inside
      }
      return inside
    })
    if (hit === hovered) return
    if (hit < 0) {
      clearTip()
      return
    }
    hovered = hit
    const item = blocks[hit]
    const info = hoverInfo(domain, item.id)
    const isp = domain === 'camera' && ISP.has(item.id)
    tip.textContent = (isp ? 'ISP · ' : '') + info.name + ' · ' + info.detail + '\n' + info.order
    tip.hidden = false
    tip.style.left = Math.max(0, Math.min(width - tip.offsetWidth, item.mid[0] - tip.offsetWidth / 2)) + 'px'
    const anchor = isp ? center[1] - 52 * unit : item.mid[1] - 20
    tip.style.top = Math.max(6, anchor - tip.offsetHeight) + 'px'
    animate(elapsed)
  }

  drawPackage()
  return {
    setTier(t: MotionTier) {
      motion = t
      motionUpdate()
    },
    destroy() {
      observer.disconnect()
      clearTimeout(timeout)
      cancelAnimationFrame(raf)
      plane.onpointerleave = null
      plane.onpointermove = null
      tip.hidden = true
    },
  }
}
