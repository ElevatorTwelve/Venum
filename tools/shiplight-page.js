// The measuring kit of tools/shiplight.mjs, installed in artifacts/frames.html once it is ready.
// It reads window.lab (tools/frames.ts). Ships are told from scenery by drawing masks of who is
// where, and the hulls' white paint by drawing them under the low setting's plain key.
window.kit = (() => {
  const { T, world: w, race: r, renderer, opts } = lab
  const L = [.2126, .7152, .0722]
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
  const LIN = Float64Array.from({ length: 256 }, (_, i) => lin(i))
  const T0 = w.t0 ??= r.track.id * 10
  const near = { value: new T.Vector3() }
  const mk = (cls, id, mode, side) => {
    const m = new T.MeshNormalMaterial({ side, blending: T.NoBlending })
    m.toneMapped = false; m.fog = false
    m.onBeforeCompile = s => {
      s.uniforms.shipView = near
      s.vertexShader = 'varying vec3 vAt;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvAt=mvPosition.xyz;')
      s.fragmentShader = 'varying vec3 vAt;uniform vec3 shipView;\n' + s.fragmentShader.replace(/gl_FragColor\s*=[^;]*;/, '').replace(/}\s*$/,
        mode ? 'gl_FragColor=vec4(normalize(normal),1.);}' : `gl_FragColor=vec4(${cls}.,${id}.,length(vAt-shipView),1.);}`)
    }
    m.customProgramCacheKey = () => `mask${cls}_${id}_${mode}_${side}`
    return m
  }
  const cache = {}
  const mat = (c, i, mode, side) => cache[[c, i, mode, side]] ??= mk(c, i, mode, side)
  let target
  const shipOf = new Map(), lampish = new Set()
  w.vehicles.forEach((v, i) => v.body.traverse(o => { if (o.isMesh) { shipOf.set(o, i); if (['Ion', 'Hot', 'Light'].includes(o.material.name) || o.material.isMeshBasicMaterial) lampish.add(o) } }))
  const floors = new Set(w.track.floors)
  const read = () => { const { width: W, height: H } = target; const b = new Float32Array(W * H * 4); renderer.readRenderTargetPixels(target, 0, 0, W, H, b); return b }
  const buffers = () => {
    const c = renderer.domElement
    if (!target || target.width !== c.width) target = new T.WebGLRenderTarget(c.width, c.height, { type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter })
    const out = []
    const hidden = [], swapped = []
    near.value.copy(w.vehicles[0].body.getWorldPosition(new T.Vector3())).applyMatrix4(w.camera.matrixWorldInverse)
    const bg = w.scene.background, auto = renderer.shadowMap.enabled
    w.scene.traverseVisible(o => {
      if (o.isSprite || o.isPoints || o.isLine) return void hidden.push(o)
      if (!o.isMesh) return
      const m = o.material
      if (m.transparent || (m.isShaderMaterial && m.side === T.BackSide)) return void hidden.push(o)
      swapped.push([o, m])
    })
    for (const o of hidden) o.visible = false
    w.scene.background = null
    const prev = renderer.getClearColor(new T.Color()), pa = renderer.getClearAlpha()
    renderer.setClearColor(0, 0)
    for (const mode of [0, 1]) {
      for (const [o, m] of swapped) {
        const s = shipOf.get(o)
        const cls = s === undefined ? (floors.has(o) ? 3 : 4) : lampish.has(o) ? 2 : 1
        o.material = mat(cls, s ?? 0, mode, m.side)
      }
      renderer.setRenderTarget(target); renderer.clear(); renderer.render(w.scene, w.camera); out.push(read())
    }
    for (const [o, m] of swapped) o.material = m
    // Paint: the hulls alone, with the Low setting's neutral key in full, over its own shading.
    const holders = new Set()
    for (const [o] of swapped) {
      const s = shipOf.get(o)
      if (s === undefined) { o.layersWere = o.visible; o.visible = o.children.length ? o.visible : false; continue }
      const u = renderer.properties.get(o.material).uniforms
      if (u?.lowKey) holders.add(u.lowKey)
    }
    for (const h of holders) h.value = 1
    const fog = w.scene.fog.density; w.scene.fog.density = 0
    renderer.setRenderTarget(target); renderer.clear(); renderer.render(w.scene, w.camera); out.push(read())
    w.scene.fog.density = fog
    for (const h of holders) h.value = 0
    for (const [o] of swapped) if (o.layersWere !== undefined) { o.visible = o.layersWere; delete o.layersWere }
    for (const o of hidden) o.visible = true
    renderer.setRenderTarget(null); renderer.setClearColor(prev, pa); w.scene.background = bg
    return out
  }
  const canvasPixels = () => {
    const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
    const b = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b)
    return b
  }
  const acc = () => ({ h: new Uint32Array(256), n: 0, Y: 0, c: [0, 0, 0] })
  const add = (a, r, g, b) => { const l = Math.round(.2126 * r + .7152 * g + .0722 * b); a.h[l]++; a.n++; a.Y += .2126 * LIN[r] + .7152 * LIN[g] + .0722 * LIN[b]; a.c[0] += LIN[r]; a.c[1] += LIN[g]; a.c[2] += LIN[b] }
  const sum = a => {
    if (!a.n) return null
    const q = p => { let s = 0; for (let i = 0; i < 256; i++) if ((s += a.h[i]) >= p * a.n) return i; return 255 }
    const Y = a.Y / a.n, over = t => { let s = 0; for (let i = t; i < 256; i++) s += a.h[i]; return +(100 * s / a.n).toFixed(1) }
    const c = a.c.map(v => v / a.n)
    return { n: a.n, mean: +(a.h.reduce((s, v, i) => s + v * i, 0) / a.n).toFixed(1), med: q(.5), p10: q(.1), p90: q(.9), p95: q(.95), Y: +Y.toFixed(4), Ymed: +LIN[q(.5)].toFixed(4), clip: over(235), hi: over(200), rgb: c.map(v => +(v / Math.max(...c)).toFixed(2)) }
  }
  const measure = () => {
    const px = canvasPixels()
    const [id, nor, paint] = buffers()
    const k = { hull: acc(), white: acc(), rivals: acc(), rivalWhite: acc(), road: acc(), scene: acc(), near: acc(), all: acc() }
    for (let i = 0; i < px.length; i += 4) {
      const R = px[i], G = px[i + 1], B = px[i + 2], c = id[i], s = id[i + 1], d = id[i + 2]
      add(k.all, R, G, B)
      if (c === 1) {
        add(s ? k.rivals : k.hull, R, G, B)
        const nv = [nor[i], nor[i + 1], nor[i + 2]]
        const face = .5 + .5 * Math.max(0, (-.35 * nv[0] + .75 * nv[1] + .55 * nv[2]) / .9937)
        const a = [paint[i], paint[i + 1], paint[i + 2]].map(v => v / (.95 * face))
        if (Math.min(...a) > .4 && Math.max(...a) < 1.3) {
          add(s ? k.rivalWhite : k.white, R, G, B)
        }
      } else if (c !== 2) {
        add(k.scene, R, G, B)
        if (c === 3 && d < 20) add(k.road, R, G, B)
        if (c >= 3 && d < 60) add(k.near, R, G, B)
      }
    }
    const o = {}; for (const n in k) o[n] = sum(k[n])
    // Linear light before exposure, off the resolved frame: medians and log means.
    const hist = w.optics.buffers?.history[w.optics.count % 2]
    if (hist && hist.width === target.width) {
      const b = new Uint16Array(hist.width * hist.height * 4); renderer.readRenderTargetPixels(hist, 0, 0, hist.width, hist.height, b)
      const F = T.DataUtils.fromHalfFloat, bag = { hull: [], white: [], rivalWhite: [], road: [], near: [], scene: [] }
      for (let i = 0; i < b.length; i += 12) {
        const c = id[i], s = id[i + 1], d = id[i + 2]
        const l = .2126 * F(b[i]) + .7152 * F(b[i + 1]) + .0722 * F(b[i + 2])
        if (c === 1) {
          const nv = [nor[i], nor[i + 1], nor[i + 2]], face = .5 + .5 * Math.max(0, (-.35 * nv[0] + .75 * nv[1] + .55 * nv[2]) / .9937)
          const a = [paint[i], paint[i + 1], paint[i + 2]].map(v => v / (.95 * face)), wh = Math.min(...a) > .4 && Math.max(...a) < 1.3
          if (!s) bag.hull.push(l); if (wh) (s ? bag.rivalWhite : bag.white).push(l)
        } else if (c !== 2) { bag.scene.push(l); if (c === 3 && d < 20) bag.road.push(l); if (c >= 3 && d < 60) bag.near.push(l) }
      }
      o.hdr = {}
      for (const n in bag) { const v = bag[n]; if (!v.length) continue; v.sort((a, b) => a - b); o.hdr[n] = { med: +v[v.length >> 1].toFixed(4), mean: +(v.reduce((a, b) => a + b) / v.length).toFixed(4), log: +Math.exp(v.reduce((a, b) => a + Math.log(Math.max(b, .001)), 0) / v.length).toFixed(4) } }
    }
    // Exposure in force, with the eye's adaptation as post.ts clamps it.
    const level = w.optics.buffers?.level?.map(t => { const h = t.texture.type === T.HalfFloatType, b = h ? new Uint16Array(4) : new Float32Array(4); renderer.readRenderTargetPixels(t, 0, 0, 1, 1, b); return h ? T.DataUtils.fromHalfFloat(b[0]) : b[0] }) ?? []
    const L_ = level[w.optics.count % 2] || level[0]
    const look = w.theme.post
    o.level = L_ && +L_.toFixed(4)
    o.adapted = L_ && +Math.min(1.3, Math.max(.72, (look.key / L_) ** .45)).toFixed(3)
    o.gain = o.adapted && +(o.adapted * look.exposure).toFixed(3)
    return o
  }
  const draw = (dt, q = 'high') => w.draw(renderer, dt, opts, q)
  const place = (d, lane, speed = 95) => {
    const p = r.player; p.jump = -1; p.air = 0; p.distance = d; p.branch = -1; p.lane = lane; p.speed = speed
    r.pilots.slice(1, 4).forEach((o, i) => { o.distance = d + 14 + i * 13; o.branch = -1; o.lane = [-4, 4.5, 0][i]; o.speed = speed; o.jump = -1; o.air = 0 })
  }
  const home = r.pilots.map(p => [p.distance, p.lane, p.speed])
  const Cine = w.cine?.constructor
  const surround = () => { if (!w.near) return; w.near.step = 0; for (let i = 0; i < 7; i++) { w.tick = 0; w.surround(renderer) } w.tick = 0 }
  const put = view => {
    w.t = T0 + (w.lightning ? 4.6 : 1.3)
    if (view.cine !== undefined) {
      if (!w.cine) w.play(new Cine(r))
      const c = w.cine; r.pilots.forEach((p, i) => ([p.distance, p.lane, p.speed] = home[i]))
      c.t = Math.max(0, view.cine - 14 / 60)
    } else {
      if (w.cine) w.play()
      r.time = view.at === undefined ? -3 : 30
      r.pilots.forEach((p, i) => { [p.distance, p.lane, p.speed] = home[i]; p.jump = -1; p.air = 0 })
      if (view.at !== undefined) place(view.at * r.track.length, 0)
    }
    w.optics.reset()
  }
  const shoot = (view, n = 14, q = 'high') => {
    put(view); draw(.001, q); w.optics.reset()
    for (let i = 0; i < n; i++) {
      if (w.cine) w.cine.t += 1 / 60
      else if (view.at !== undefined) for (const p of r.pilots) p.distance += p.speed / 60
      draw(1 / 60, q)
    }
  }
  const png = () => renderer.domElement.toDataURL('image/png').split(',')[1]
  return { w, put, shoot, measure, png, surround }
})()
