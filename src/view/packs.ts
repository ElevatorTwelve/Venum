/*
 * The chunks of the game's data. Each data/<name>.js calls venumPack() with its files in
 * base64, and is added to the page as a script when something needs it: that works from a
 * file opened off the disk, where fetch does not. tools/build.mjs writes them.
 */
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** Name and size in bytes of every chunk the build wrote. */
declare const __PACKS__: Record<string, number>
export const PACKS: Record<string, number> = typeof __PACKS__ === 'undefined' ? {} : __PACKS__

export class PackError extends Error {
  file: string
  constructor(name: string) {
    super(`Cannot read data/${name}.js`)
    this.file = `data/${name}.js`
  }
}

export class Pack {
  private files: Record<string, string>
  constructor(files: Record<string, string>) {
    this.files = files
  }

  has(file: string) {
    return file in this.files
  }

  private read(file: string) {
    const data = this.files[file]
    if (data === undefined) throw new Error('No ' + file + ' in this pack')
    return data
  }

  bytes(file: string) {
    const raw = atob(this.read(file))
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return out
  }

  json<V>(file: string): V {
    return JSON.parse(new TextDecoder().decode(this.bytes(file)))
  }

  /** A gzipped glb. */
  async model(file: string) {
    const stream = new Blob([this.bytes(file)]).stream().pipeThrough(new DecompressionStream('gzip'))
    const data = await new Response(stream).arrayBuffer()
    return (await new GLTFLoader().parseAsync(data, '')).scene
  }

  async image(file: string) {
    const img = new Image()
    img.src = `data:image/${file.slice(file.lastIndexOf('.') + 1)};base64,` + this.read(file)
    await img.decode()
    return img
  }

  /**
   * A tiling texture. `flip` is for three's own geometry, whose V runs up; glTF's runs down.
   * A map wider than `limit` is reduced before it ever reaches the card.
   */
  async map(file: string, { anisotropy = 8, color = false, flip = false, limit = Infinity } = {}) {
    const img = await this.image(file)
    let source: HTMLImageElement | ImageBitmap = img
    if (img.width > limit)
      source = await createImageBitmap(img, {
        resizeWidth: limit,
        resizeHeight: Math.round((img.height * limit) / img.width),
        resizeQuality: 'high',
        imageOrientation: flip ? 'flipY' : 'none',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      })
    const map = new T.Texture(source)
    map.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace
    map.wrapS = map.wrapT = T.RepeatWrapping
    // A bitmap cannot be flipped on its way to the card: it was turned over as it was made.
    map.flipY = flip && source === img
    map.anisotropy = anisotropy
    map.needsUpdate = true
    map.userData.shared = true
    return map
  }
}

const loaded = new Map<string, Promise<Pack>>()
const arrived = new Map<string, Record<string, string>>()

/** Read data/<name>.js, once until it is dropped. */
export function loadPack(name: string) {
  let pack = loaded.get(name)
  if (!pack) {
    Object.assign(window, {
      venumPack: (name: string, files: Record<string, string>) => arrived.set(name, files),
    })
    pack = new Promise<Pack>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = `data/${name}.js`
      const fail = () => {
        loaded.delete(name)
        script.remove()
        reject(new PackError(name))
      }
      script.onerror = fail
      script.onload = () => {
        const files = arrived.get(name)
        arrived.delete(name)
        if (!files) return fail()
        script.remove()
        resolve(new Pack(files))
      }
      document.head.append(script)
    })
    loaded.set(name, pack)
  }
  return pack
}

/** Let go of a chunk's text. */
export function dropPack(name: string) {
  loaded.delete(name)
}
