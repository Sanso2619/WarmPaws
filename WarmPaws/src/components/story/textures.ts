import * as THREE from 'three'

// Deterministic pseudo-random helper so procedural textures look organic and stable.
function seededRandom(seed: number): () => number {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

/** Procedural tawny-chestnut & charcoal brindle short-hair coat texture. */
export function createCoatTextures(): {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
} {
  const size = 512
  const colorCanvas = document.createElement('canvas')
  colorCanvas.width = size
  colorCanvas.height = size
  const cCtx = colorCanvas.getContext('2d')!

  const bumpCanvas = document.createElement('canvas')
  bumpCanvas.width = size
  bumpCanvas.height = size
  const bCtx = bumpCanvas.getContext('2d')!

  // Base warm tawny-brown Indian street dog coat
  const baseGrad = cCtx.createLinearGradient(0, 0, 0, size)
  baseGrad.addColorStop(0, '#6e4f38')
  baseGrad.addColorStop(0.5, '#8a6547')
  baseGrad.addColorStop(1, '#583e2b')
  cCtx.fillStyle = baseGrad
  cCtx.fillRect(0, 0, size, size)

  bCtx.fillStyle = '#808080'
  bCtx.fillRect(0, 0, size, size)

  const rand = seededRandom(42)

  // Soft mottled coat shading patches
  for (let i = 0; i < 120; i++) {
    const x = rand() * size
    const y = rand() * size
    const r = 18 + rand() * 58
    const dark = rand() > 0.45
    const grad = cCtx.createRadialGradient(x, y, 2, x, y, r)
    grad.addColorStop(0, dark ? 'rgba(42, 30, 22, 0.24)' : 'rgba(186, 148, 108, 0.18)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    cCtx.fillStyle = grad
    cCtx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  // Fine directional fur strands
  for (let i = 0; i < 9500; i++) {
    const x = rand() * size
    const y = rand() * size
    const len = 6 + rand() * 14
    const angle = (rand() - 0.5) * 0.35 + Math.PI * 0.12
    const shade = rand()
    cCtx.strokeStyle =
      shade > 0.72
        ? 'rgba(205, 174, 138, 0.22)'
        : shade > 0.35
          ? 'rgba(92, 65, 44, 0.28)'
          : 'rgba(34, 24, 18, 0.3)'
    cCtx.lineWidth = 0.7 + rand() * 1.1
    cCtx.beginPath()
    cCtx.moveTo(x, y)
    cCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len)
    cCtx.stroke()

    const bVal = Math.floor(95 + shade * 110)
    bCtx.strokeStyle = `rgba(${bVal},${bVal},${bVal},0.35)`
    bCtx.lineWidth = 0.9
    bCtx.beginPath()
    bCtx.moveTo(x, y)
    bCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len)
    bCtx.stroke()
  }

  const map = new THREE.CanvasTexture(colorCanvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(2, 2)

  const bumpMap = new THREE.CanvasTexture(bumpCanvas)
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(2, 2)

  return { map, bumpMap }
}

/** Procedural snow micro-grain bump and diffuse variation texture. */
export function createSnowTextures(): {
  map: THREE.CanvasTexture
  bumpMap: THREE.CanvasTexture
} {
  const size = 512
  const cCanvas = document.createElement('canvas')
  cCanvas.width = size
  cCanvas.height = size
  const cCtx = cCanvas.getContext('2d')!

  const bCanvas = document.createElement('canvas')
  bCanvas.width = size
  bCanvas.height = size
  const bCtx = bCanvas.getContext('2d')!

  cCtx.fillStyle = '#dde7ee'
  cCtx.fillRect(0, 0, size, size)
  bCtx.fillStyle = '#808080'
  bCtx.fillRect(0, 0, size, size)

  const rand = seededRandom(1337)

  // Soft wind-sculpted ripples
  for (let i = 0; i < 65; i++) {
    const x = rand() * size
    const y = rand() * size
    const rx = 40 + rand() * 110
    const ry = 14 + rand() * 34
    const grad = cCtx.createRadialGradient(x, y, 2, x, y, rx)
    const bright = rand() > 0.45
    grad.addColorStop(0, bright ? 'rgba(248, 252, 255, 0.28)' : 'rgba(168, 192, 210, 0.22)')
    grad.addColorStop(1, 'rgba(220,232,240,0)')
    cCtx.save()
    cCtx.translate(x, y)
    cCtx.scale(1, ry / rx)
    cCtx.fillStyle = grad
    cCtx.beginPath()
    cCtx.arc(0, 0, rx, 0, Math.PI * 2)
    cCtx.fill()
    cCtx.restore()

    const bGrad = bCtx.createRadialGradient(x, y, 2, x, y, rx)
    bGrad.addColorStop(0, bright ? 'rgba(205,205,205,0.22)' : 'rgba(65,65,65,0.22)')
    bGrad.addColorStop(1, 'rgba(128,128,128,0)')
    bCtx.save()
    bCtx.translate(x, y)
    bCtx.scale(1, ry / rx)
    bCtx.fillStyle = bGrad
    bCtx.beginPath()
    bCtx.arc(0, 0, rx, 0, Math.PI * 2)
    bCtx.fill()
    bCtx.restore()
  }

  // Tiny snow crystal sparkles
  for (let i = 0; i < 5000; i++) {
    const x = rand() * size
    const y = rand() * size
    const alpha = 0.08 + rand() * 0.22
    cCtx.fillStyle = rand() > 0.3 ? `rgba(255,255,255,${alpha})` : `rgba(155,180,200,${alpha})`
    cCtx.fillRect(x, y, 1.5, 1.5)
    const v = rand() > 0.5 ? 215 : 85
    bCtx.fillStyle = `rgba(${v},${v},${v},0.35)`
    bCtx.fillRect(x, y, 2, 2)
  }

  const map = new THREE.CanvasTexture(cCanvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(6, 6)

  const bumpMap = new THREE.CanvasTexture(bCanvas)
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping
  bumpMap.repeat.set(6, 6)

  return { map, bumpMap }
}

/** Recessed realistic canine pawprint alpha/color decal for snow trail. */
export function createPawprintTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, size, size)

  const drawPad = (x: number, y: number, rx: number, ry: number, rot = 0) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rot)
    // Soft snow rim shadow inside depression
    const grad = ctx.createRadialGradient(0, -ry * 0.12, rx * 0.15, 0, 0, Math.max(rx, ry) * 1.15)
    grad.addColorStop(0, 'rgba(62, 86, 108, 0.85)')
    grad.addColorStop(0.55, 'rgba(92, 120, 144, 0.65)')
    grad.addColorStop(0.88, 'rgba(130, 158, 180, 0.25)')
    grad.addColorStop(1, 'rgba(180, 200, 215, 0)')
    ctx.fillStyle = grad
    ctx.scale(1, ry / rx)
    ctx.beginPath()
    ctx.arc(0, 0, rx * 1.15, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // Main metacarpal pad (slightly triangular heart shape)
  drawPad(128, 162, 42, 34, 0)
  drawPad(108, 174, 24, 20, -0.3)
  drawPad(148, 174, 24, 20, 0.3)

  // Four toe pads arranged naturally
  drawPad(72, 114, 18, 24, -0.45)
  drawPad(108, 78, 18, 26, -0.14)
  drawPad(148, 78, 18, 26, 0.14)
  drawPad(184, 114, 18, 24, 0.45)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Soft radial sprite for snowflakes and drifting visible breath vapor. */
export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62)
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
  grad.addColorStop(0.35, 'rgba(235, 245, 252, 0.58)')
  grad.addColorStop(0.7, 'rgba(210, 228, 240, 0.16)')
  grad.addColorStop(1, 'rgba(200, 220, 235, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Weathered dark timber grain texture for the shelter alcove. */
export function createWoodTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#3b2e24'
  ctx.fillRect(0, 0, size, size)

  const rand = seededRandom(88)
  for (let y = 0; y < size; y += 2) {
    const shade = Math.floor(38 + rand() * 32)
    ctx.fillStyle = `rgba(${shade + 22}, ${shade + 8}, ${shade - 4}, 0.55)`
    ctx.fillRect(0, y, size, 1.8)
  }
  for (let i = 0; i < 6; i++) {
    const y = (i / 6) * size
    ctx.fillStyle = 'rgba(18, 13, 9, 0.65)'
    ctx.fillRect(0, y, size, 2.5)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1.5, 1.5)
  return tex
}

/** Shared deterministic terrain elevation function used by snow mesh, pawprints, shelter, and animal. */
export function terrainHeight(x: number, z: number): number {
  const gentleRoll =
    Math.sin(x * 0.24 + 0.4) * Math.cos(z * 0.22 - 0.3) * 0.16 +
    Math.sin(x * 0.55 - z * 0.4) * 0.045
  // Keep a slightly flatter resting depression right around the dog and shelter (0,0) to (-2.2,-1.2)
  const distFromCenter = Math.hypot(x + 0.3, z + 0.1)
  const flatten = THREE.MathUtils.smoothstep(distFromCenter, 1.2, 4.2)
  const backDrift = z < -4 ? Math.min(1.6, (-4 - z) * 0.14) : 0
  return gentleRoll * flatten + backDrift
}
