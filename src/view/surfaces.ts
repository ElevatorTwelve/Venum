import * as T from 'three'
import { randomSource } from '../util.ts'
import { texture } from './assets.ts'
import type { SurfaceMaps } from './pbr.ts'

type Context = CanvasRenderingContext2D
export const CYAN = '#08edff'
export const CORAL = '#ff4925'

function bar(c: Context, color: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}

function stripes(c: Context, x: number, y: number, n: number, gap: number, color: string) {
  c.save()
  c.translate(x, y)
  c.transform(1, 0, -0.42, 1, 0, 0)
  for (let i = 0; i < n; i++) bar(c, color, i * gap, 0, gap * 0.55, gap * 1.9)
  c.restore()
}

export function roadMap(base: string) {
  const random = randomSource(3012)
  return texture(1024, 1024, (c, w, h) => {
    bar(c, base, 0, 0, w, h)
    // Joint lines, recessed rails and faded lane paint. Each repeat spans 24 metres.
    for (let i = 0; i < 8; i++) {
      const x = i * 128
      for (let j = 0; j < 4; j++) {
        const y = j * 256
        bar(c, `rgba(1,11,21,${random() * 0.15})`, x, y, 128, 256)
        bar(c, '#00000088', x, y, 128, 2)
        bar(c, '#efffff44', x, y + 2, 128, 1)
        bar(c, '#00000077', x, y, 2, 256)
        bar(c, '#ffffff27', x + 2, y, 1, 256)
        for (const u of [7, 121])
          for (const v of [8, 248]) {
            bar(c, '#0007', x + u - 2, y + v - 2, 4, 4)
            bar(c, '#fff5', x + u - 1, y + v + 1, 3, 1)
          }
        if (i === 1 || i === 6) {
          bar(c, '#121c2899', x + 16, y + 11, 96, 10)
          for (let v = 0; v < 12; v++) bar(c, '#a0a5ac70', x + 20 + v * 7.5, y + 11, 1, 10)
        }
      }
    }
    for (let j = 0; j < 2; j++) {
      c.save()
      if (j) {
        c.translate(w, 0)
        c.scale(-1, 1)
      }
      bar(c, '#0f151ced', 0, 0, 78, h)
      bar(c, '#abb8ba', 79, 0, 3, h)
      bar(c, '#c2cacc', 88, 0, 9, h)
      bar(c, '#1a232ec4', 116, 0, 10, h)
      bar(c, '#121a23a5', 351, 0, 4, h)
      bar(c, '#0008', 359, 0, 3, h)
      bar(c, '#ffffff55', 363, 0, 2, h)
      bar(c, '#c5d3d8a6', 338, 24, 5, 138)
      bar(c, '#c5d3d8a6', 338, 536, 5, 138)
      for (let y = 0; y < h; y += 128) {
        bar(c, y % 256 ? '#efede2' : CORAL, 11, y, 46, 126)
        bar(c, '#ffffff77', 67, y + 8, 4, 36)
        bar(c, '#0006', 140, y, 13, 3)
      }
      stripes(c, 182, 434, 9, 10, '#fff6')
      for (let i = 0; i < 450; i++) {
        const x = random() * 380 + 92,
          y = random() * h
        bar(c, '#05080d17', x, y, random() * 3 + 1, random() * 110)
      }
      c.restore()
    }
    for (let y = 0; y < h; y += 512) {
      bar(c, '#e0e5dd95', 504, y + 189, 4, 100)
      bar(c, '#e0e5dd95', 516, y + 189, 4, 100)
    }
    const shade = c.createLinearGradient(0, 0, w, 0)
    shade.addColorStop(0, '#000b')
    shade.addColorStop(0.2, '#0000')
    shade.addColorStop(0.8, '#0000')
    shade.addColorStop(1, '#000b')
    c.fillStyle = shade
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 24000; i++) {
      bar(c, i % 2 ? '#fff1' : '#0002', random() * w, random() * h, random() * 2, random() * 6)
    }
  })
}

export function wallMap(panel: string) {
  return texture(1024, 128, (c, w, h) => {
    bar(c, '#131b22', 0, 0, w, h)
    for (let x = 0; x < w; x += 256) {
      bar(c, panel, x + 4, 3, 248, 121)
      bar(c, '#09121988', x + 6, 13, 244, 85)
      bar(c, '#ccdadd7a', x + 4, 6, 248, 3)
      bar(c, '#0e1621', x + 6, 17, 172, 74)
      bar(c, '#65747d', x + 6, 15, 2, 75)
      bar(c, '#a2adad', x + 191, 32, 38, 4)
      bar(c, CORAL, x + 191, 44, 26, 4)
      stripes(c, x + 202, 61, 6, 6, '#b5bfbf')
      for (let y = 0; y < 6; y++) bar(c, '#5f6873', x + 17, 31 + y * 9, 128, 3)
      bar(c, '#dfeaeb', x + 136, 105, 84, 4)
    }
  })
}

export function arrowMap(color: string, count: number, direction = 1) {
  return texture(512, 128, (c, w, h) => {
    if (direction < 0) {
      c.translate(w, 0)
      c.scale(-1, 1)
    }
    c.fillStyle = color
    c.shadowBlur = 20
    c.shadowColor = color
    const width = w / count
    for (let i = 0; i < count; i++) {
      const x = width * (i + 0.08)
      c.beginPath()
      for (const [a, b] of [
        [0, 0.08],
        [0.43, 0.08],
        [0.85, 0.5],
        [0.43, 0.92],
        [0, 0.92],
        [0.42, 0.5],
      ]) {
        c.lineTo(x + width * a, h * b)
      }
      c.fill()
    }
  })
}

export function padMap(boost: boolean, color = boost ? CYAN : '#ff6425', outline = false) {
  return texture(256, 512, (c, w, h) => {
    if (outline) {
      c.strokeStyle = color
      c.lineWidth = 7
      c.strokeRect(6, 6, w - 12, h - 12)
      c.lineWidth = 14
      c.beginPath()
      c.moveTo(72, boost ? 280 : 256)
      c.lineTo(128, boost ? 232 : 180)
      c.lineTo(184, boost ? 280 : 256)
      if (!boost) {
        c.lineTo(128, 332)
        c.closePath()
      }
      c.stroke()
      return
    }
    bar(c, '#061724dd', 0, 0, w, h)
    bar(c, color, 0, 0, 9, h)
    bar(c, color, w - 9, 0, 9, h)
    c.shadowColor = c.strokeStyle = color
    c.shadowBlur = 24
    c.lineWidth = 36
    if (boost) {
      for (let i = 0; i < 4; i++) {
        c.beginPath()
        c.moveTo(24, 118 + i * 116)
        c.lineTo(128, 49 + i * 116)
        c.lineTo(232, 118 + i * 116)
        c.stroke()
      }
    } else {
      c.beginPath()
      c.moveTo(128, 69)
      c.lineTo(226, 256)
      c.lineTo(128, 443)
      c.lineTo(30, 256)
      c.closePath()
      c.stroke()
      c.fillStyle = '#ffeac7'
      c.beginPath()
      c.ellipse(128, 256, 23, 49, 0, 0, Math.PI * 2)
      c.fill()
    }
  })
}

export function banner(label: string, accent = CORAL) {
  return texture(1024, 160, (c, w, h) => {
    bar(c, '#0a1019', 0, 0, w, h)
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'italic 800 116px Barlow, sans-serif'
    c.fillStyle = '#fbfcff'
    c.fillText(label, w / 2, 77, 686)
    for (const x of [55, 866]) stripes(c, x, 45, 4, 33, accent)
    bar(c, '#e4ffff', 0, 0, w, 4)
    bar(c, accent, 0, h - 6, w, 6)
  })
}

export function facade(seed: number, accent: string) {
  const random = randomSource(seed)
  return texture(512, 1024, (c, w, h) => {
    bar(c, '#12202c', 0, 0, w, h)
    for (let y = 0; y < h; y += 16) {
      bar(c, random() > 0.5 ? '#263645' : '#1c2d3d', 0, y, w, 2)
      const light = random()
      for (let x = 0; x < w; x += 16) {
        const lit = random() < light * 0.55
        const color = random() < 0.25 ? '#ffbd76' : random() < 0.15 ? accent : '#9dcbec'
        if (lit) {
          c.globalAlpha = random() * 0.81 + 0.18
          bar(c, color, x + 2, y + 5, 12, 7)
          c.globalAlpha = 1
        } else {
          bar(c, random() < 0.4 ? '#071222' : '#1e3040', x + 2, y + 5, 12, 8)
        }
        bar(c, '#02091475', x + 9, y + 4, 1, 9)
      }
    }
    for (let x = 0; x < w; x += 128) {
      bar(c, '#091220', x, 0, 8, h)
      bar(c, '#42576a', x + 8, 0, 2, h)
    }
    for (let y = 0; y < h; y += 256) {
      bar(c, '#17202a', 0, y, w, 18)
      if (random() < 0.5) bar(c, accent, 6, y + 5, 390, 4)
    }
    bar(c, '#131c27', w - 65, 0, 60, h)
    bar(c, accent, w - 52, 61, 6, 697)
    bar(c, accent, w - 38, 61, 2, 386)
  })
}

export function neonAd(title: string, line: string, color: string) {
  return texture(1024, 256, (c, w, h) => {
    bar(c, '#091726', 0, 0, w, h)
    bar(c, color, 0, 0, 12, h)
    bar(c, color, 0, h - 5, w, 5)
    stripes(c, 119, 48, 3, 75, color)
    c.font = 'italic 800 135px Barlow, sans-serif'
    c.shadowColor = color
    c.shadowBlur = 28
    c.fillStyle = '#fff'
    c.fillText(title, 337, 140, 640)
    c.shadowBlur = 0
    c.fillStyle = color
    c.font = 'bold 52px Play, sans-serif'
    c.fillText(line, 340, 207, 617)
    for (let i = 0; i < h; i += 5) bar(c, '#06122070', 0, i, w, 1)
  })
}

export function asphaltDetail(map: T.Texture, repeat: number) {
  const t = map.clone()
  t.userData.shared = false
  t.repeat.set(repeat, repeat)
  return t
}

/** Arrowheads pointing along the road. */
export function chevronMap(color: string) {
  return texture(256, 256, c => {
    c.shadowColor = c.strokeStyle = color
    c.shadowBlur = 18
    c.lineWidth = 46
    c.beginPath()
    c.moveTo(24, 184)
    c.lineTo(128, 62)
    c.lineTo(232, 184)
    c.stroke()
  })
}

export function hazardMap(light: string, dark = '#14161c') {
  return texture(256, 128, (c, w, h) => {
    bar(c, dark, 0, 0, w, h)
    c.fillStyle = light
    for (let x = -h; x < w + h; x += 64) {
      c.beginPath()
      c.moveTo(x, h)
      c.lineTo(x + 32, h)
      c.lineTo(x + 32 + h, 0)
      c.lineTo(x + h, 0)
      c.fill()
    }
  })
}

export function crossMap(color: string, backing = '#0b3b2c9c') {
  return texture(256, 256, (c, w, h) => {
    bar(c, backing, 0, 0, w, h)
    bar(c, color, 0, 0, 6, h)
    bar(c, color, w - 6, 0, 6, h)
    c.shadowColor = color
    c.shadowBlur = 26
    bar(c, color, 102, 56, 52, 144)
    bar(c, color, 56, 102, 144, 52)
  })
}

/** Fades from the foot of a light curtain to nothing at the top. */
export function curtainMap(color: string) {
  return texture(64, 16, (c, w, h) => {
    const fade = c.createLinearGradient(0, 0, w, 0)
    fade.addColorStop(0, color)
    fade.addColorStop(1, '#000')
    c.fillStyle = fade
    c.fillRect(0, 0, w, h)
  })
}

/** Ragged puddles. White is wet, used as an alpha map. */
export function puddleMap() {
  const random = randomSource(58)
  return texture(256, 512, (c, w, h) => {
    bar(c, '#000', 0, 0, w, h)
    for (let i = 0; i < 90; i++) {
      c.fillStyle = i % 3 ? '#fff' : '#999'
      c.beginPath()
      c.ellipse(
        random() * w,
        random() * h,
        12 + random() * 42,
        18 + random() * 68,
        random() * 3,
        0,
        Math.PI * 2,
      )
      c.fill()
    }
  })
}

export type Power = 'shield' | 'laser' | 'gun' | 'speed' | 'mine'
/** One badge per power-up, in the order of the race's POWERS list. */
export const POWER_ICONS: [Power, string][] = [
  ['shield', '#2ff4ff'],
  ['laser', '#ff3b52'],
  ['gun', '#ffc531'],
  ['speed', '#7dff4a'],
  ['mine', '#d66bff'],
]

export function powerMap(kind: Power, color: string) {
  return texture(256, 256, c => {
    c.fillStyle = '#07121fe6'
    c.strokeStyle = color
    c.lineWidth = 14
    c.shadowColor = color
    c.shadowBlur = 20
    c.beginPath()
    c.arc(128, 128, 108, 0, Math.PI * 2)
    c.fill()
    c.stroke()
    c.lineWidth = 18
    c.fillStyle = color
    const path = (points: number[][], close = false) => {
      c.beginPath()
      for (const [x, y] of points) c.lineTo(x, y)
      if (close) c.closePath()
      c.stroke()
    }
    if (kind === 'shield') {
      path(
        [
          [128, 54],
          [190, 80],
          [178, 156],
          [128, 204],
          [78, 156],
          [66, 80],
        ],
        true,
      )
    } else if (kind === 'laser') {
      path([
        [62, 194],
        [194, 62],
      ])
      path([
        [62, 134],
        [98, 98],
      ])
      path([
        [122, 194],
        [194, 122],
      ])
    } else if (kind === 'gun') {
      for (const x of [76, 128, 180]) {
        c.fillRect(x - 13, 92, 26, 100)
        c.beginPath()
        c.arc(x, 92, 13, Math.PI, 0)
        c.fill()
      }
    } else if (kind === 'speed') {
      for (const y of [74, 132]) {
        path([
          [74, y + 50],
          [128, y],
          [182, y + 50],
        ])
      }
    } else {
      c.beginPath()
      c.arc(128, 128, 38, 0, Math.PI * 2)
      c.fill()
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        path([
          [128 + Math.cos(a) * 40, 128 + Math.sin(a) * 40],
          [128 + Math.cos(a) * 80, 128 + Math.sin(a) * 80],
        ])
      }
    }
  })
}

/**
 * Give a material a tiling set, keeping its shader patches. `across` and `along` are the metres
 * that one repeat of the material's own UVs covers. Without a set nothing changes, so callers
 * need not ask whether the assets hold one. Call before the first frame.
 */
export function dressSurface(material: T.MeshStandardMaterial, set: SurfaceMaps | undefined, across: number, along: number) {
  if (!set) return material
  const tiled = (source: T.Texture) => {
    const t = source.clone()
    t.userData.shared = false
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.repeat.set(across / set.metres, along / set.metres)
    t.needsUpdate = true
    return t
  }
  material.map = tiled(set.map)
  material.normalMap = tiled(set.normalMap)
  material.roughnessMap = material.metalnessMap = tiled(set.orm)
  return material
}
