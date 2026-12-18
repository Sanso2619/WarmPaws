import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  createPawprintTexture,
  createSnowTextures,
  createSoftParticleTexture,
  createWoodTexture,
  terrainHeight,
} from '@/components/story/textures'

interface WinterEnvironmentProps {
  progressRef: React.MutableRefObject<number>
}

const SNOW_COUNT = 1100

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPosition;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGlowColor;
  uniform float uGlowStrength;
  varying vec3 vWorldPosition;

  void main() {
    vec3 dir = normalize(vWorldPosition);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.45, 0.68, h));
    col = mix(col, uTopColor, smoothstep(0.62, 0.96, h));

    // Soft distant horizon glow behind the shelter / dawn clearing
    vec3 glowDir = normalize(vec3(-0.35, 0.14, -1.0));
    float sunGlow = pow(max(dot(dir, glowDir), 0.0), 6.0);
    col += uGlowColor * sunGlow * uGlowStrength;

    gl_FragColor = vec4(col, 1.0);
  }
`

interface PineSpec {
  pos: [number, number, number]
  scale: number
  rotY: number
}

const PINES: PineSpec[] = [
  { pos: [-7.4, 0, -6.2], scale: 1.35, rotY: 0.4 },
  { pos: [-5.1, 0, -8.5], scale: 1.15, rotY: 1.2 },
  { pos: [-2.4, 0, -10.8], scale: 1.48, rotY: 2.1 },
  { pos: [1.6, 0, -9.6], scale: 1.22, rotY: 0.8 },
  { pos: [4.8, 0, -7.8], scale: 1.42, rotY: 1.9 },
  { pos: [7.6, 0, -5.8], scale: 1.18, rotY: 0.2 },
  { pos: [-9.2, 0, -2.5], scale: 1.05, rotY: 2.7 },
  { pos: [8.8, 0, -1.4], scale: 1.12, rotY: 1.5 },
]

export function WinterEnvironment({ progressRef }: WinterEnvironmentProps) {
  const skyMeshRef = useRef<THREE.Mesh>(null)
  const snowPointsRef = useRef<THREE.Points>(null)
  const rescueBeaconRef = useRef<THREE.Group>(null)
  const rescueLightRef = useRef<THREE.PointLight>(null)
  const shelterLightRef = useRef<THREE.PointLight>(null)
  const lanternBulbRef = useRef<THREE.MeshStandardMaterial>(null)

  const resources = useMemo(() => {
    const snowTex = createSnowTextures()
    const pawTex = createPawprintTexture()
    const flakeTex = createSoftParticleTexture()
    const woodTex = createWoodTexture()

    // Sculpted snow terrain plane
    const terrainGeo = new THREE.PlaneGeometry(46, 46, 96, 96)
    terrainGeo.rotateX(-Math.PI / 2)
    const tPos = terrainGeo.attributes.position
    for (let i = 0; i < tPos.count; i++) {
      const x = tPos.getX(i)
      const z = tPos.getZ(i)
      tPos.setY(i, terrainHeight(x, z))
    }
    terrainGeo.computeVertexNormals()

    // Sky shader material
    const skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color('#0c1721') },
        uMidColor: { value: new THREE.Color('#1f3445') },
        uHorizonColor: { value: new THREE.Color('#5a7a90') },
        uGlowColor: { value: new THREE.Color('#d99352') },
        uGlowStrength: { value: 0.08 },
      },
    })

    // Curved trail of recessed pawprints approaching the resting dog
    const pawprints: Array<{ pos: [number, number, number]; rotY: number; scale: number; opacity: number }> = []
    const pawCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(4.6, 0, 3.8),
      new THREE.Vector3(3.2, 0, 2.5),
      new THREE.Vector3(1.9, 0, 1.45),
      new THREE.Vector3(0.95, 0, 0.72),
    ])
    const steps = 12
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1)
      const pt = pawCurve.getPointAt(t)
      const tan = pawCurve.getTangentAt(t)
      const side = i % 2 === 0 ? 1 : -1
      const perpX = -tan.z * 0.14 * side
      const perpZ = tan.x * 0.14 * side
      const px = pt.x + perpX
      const pz = pt.z + perpZ
      const py = terrainHeight(px, pz) + 0.014
      pawprints.push({
        pos: [px, py, pz],
        rotY: Math.atan2(tan.x, tan.z) + Math.PI,
        scale: 0.24,
        opacity: 0.42 + t * 0.32,
      })
    }

    // Deterministic snowfall particles buffer (pure inside useMemo)
    const positions = new Float32Array(SNOW_COUNT * 3)
    const speeds = new Float32Array(SNOW_COUNT)
    const phases = new Float32Array(SNOW_COUNT)
    let seed = 2026
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    for (let i = 0; i < SNOW_COUNT; i++) {
      positions[i * 3] = (nextRand() - 0.5) * 26
      positions[i * 3 + 1] = nextRand() * 11
      positions[i * 3 + 2] = (nextRand() - 0.5) * 24 - 2
      speeds[i] = 0.45 + nextRand() * 0.95
      phases[i] = nextRand() * Math.PI * 2
    }
    const snowGeo = new THREE.BufferGeometry()
    snowGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))

    return {
      snowTex,
      pawTex,
      flakeTex,
      woodTex,
      terrainGeo,
      skyMaterial,
      pawprints,
      snowGeo,
      speeds,
      phases,
    }
  }, [])

  // Reusable colors for smooth per-frame interpolation (zero allocations)
  const palette = useMemo(
    () => ({
      duskTop: new THREE.Color('#0c1721'),
      duskMid: new THREE.Color('#1f3445'),
      duskHorizon: new THREE.Color('#5a7a90'),
      riskTop: new THREE.Color('#0b151d'),
      riskMid: new THREE.Color('#1a2b38'),
      riskHorizon: new THREE.Color('#476275'),
      dawnTop: new THREE.Color('#1e322e'),
      dawnMid: new THREE.Color('#5a5b58'),
      dawnHorizon: new THREE.Color('#dfb98c'),
      rescueGlow: new THREE.Color('#e28d48'),
      dawnGlow: new THREE.Color('#f7cfa0'),
      tmp: new THREE.Color(),
    }),
    [],
  )

  useEffect(() => {
    return () => {
      resources.snowTex.map.dispose()
      resources.snowTex.bumpMap.dispose()
      resources.pawTex.dispose()
      resources.flakeTex.dispose()
      resources.woodTex.dispose()
      resources.terrainGeo.dispose()
      resources.skyMaterial.dispose()
      resources.snowGeo.dispose()
    }
  }, [resources])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    const p = progressRef.current

    // Transition sky smoothly across story chapters
    const riskBlend = THREE.MathUtils.smoothstep(p, 0.08, 0.36) * (1 - THREE.MathUtils.smoothstep(p, 0.42, 0.68))
    const dawnBlend = THREE.MathUtils.smoothstep(p, 0.62, 0.96)

    const skyMat = skyMeshRef.current?.material
    if (skyMat instanceof THREE.ShaderMaterial) {
      const { uniforms } = skyMat
      uniforms.uTopColor.value.copy(palette.duskTop).lerp(palette.riskTop, riskBlend).lerp(palette.dawnTop, dawnBlend)
      uniforms.uMidColor.value.copy(palette.duskMid).lerp(palette.riskMid, riskBlend).lerp(palette.dawnMid, dawnBlend)
      uniforms.uHorizonColor.value
        .copy(palette.duskHorizon)
        .lerp(palette.riskHorizon, riskBlend)
        .lerp(palette.dawnHorizon, dawnBlend)
      uniforms.uGlowColor.value.copy(palette.rescueGlow).lerp(palette.dawnGlow, dawnBlend)
      uniforms.uGlowStrength.value = 0.06 + dawnBlend * 0.68
    }

    // Multi-depth snowfall turbulence
    if (snowPointsRef.current) {
      const attr = snowPointsRef.current.geometry.attributes.position as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      const windIntensity =
        THREE.MathUtils.lerp(0.65, 2.1, riskBlend) * THREE.MathUtils.lerp(1, 0.42, dawnBlend)
      const fallMultiplier =
        THREE.MathUtils.lerp(1.0, 1.45, riskBlend) * THREE.MathUtils.lerp(1, 0.55, dawnBlend)

      for (let i = 0; i < SNOW_COUNT; i++) {
        const idx = i * 3
        const spd = resources.speeds[i]
        const ph = resources.phases[i]
        arr[idx] += (Math.sin(t * 0.55 + ph) * 0.22 + windIntensity * 0.48) * dt
        arr[idx + 1] -= spd * fallMultiplier * dt
        arr[idx + 2] += Math.cos(t * 0.4 + ph) * 0.14 * dt

        if (arr[idx + 1] < -0.2) {
          arr[idx + 1] = 10.6
          arr[idx] = (Math.random() - 0.5) * 26
          arr[idx + 2] = (Math.random() - 0.5) * 24 - 2
        }
        if (arr[idx] > 13.5) arr[idx] = -13.5
      }
      attr.needsUpdate = true
    }

    // Approaching volunteer rescue lantern during Chapter III (0.38 -> 0.75)
    const rescueIn = THREE.MathUtils.smoothstep(p, 0.36, 0.56)
    const rescueOut = 1 - THREE.MathUtils.smoothstep(p, 0.72, 0.92)
    const rescuePresence = rescueIn * rescueOut

    if (rescueBeaconRef.current && rescueLightRef.current) {
      const bx = THREE.MathUtils.lerp(4.6, 1.45, THREE.MathUtils.smoothstep(p, 0.36, 0.68))
      const bz = THREE.MathUtils.lerp(3.2, 1.15, THREE.MathUtils.smoothstep(p, 0.36, 0.68))
      const by = terrainHeight(bx, bz) + 0.92 + Math.sin(t * 3.1) * 0.04
      rescueBeaconRef.current.position.set(bx, by, bz)
      rescueBeaconRef.current.visible = rescuePresence > 0.01
      rescueLightRef.current.intensity = rescuePresence * (11.5 + Math.sin(t * 5.2) * 0.6)
    }

    // Hanging shelter lantern warms up from Intervention → Shelter → Dawn
    const shelterGlow = THREE.MathUtils.smoothstep(p, 0.48, 0.76)
    if (shelterLightRef.current) {
      shelterLightRef.current.intensity = 1.6 + shelterGlow * (13.5 + Math.sin(t * 2.4) * 0.4)
    }
    if (lanternBulbRef.current) {
      lanternBulbRef.current.emissiveIntensity = 0.6 + shelterGlow * 2.6
    }
  })

  const shelterY = useMemo(() => terrainHeight(-1.85, -1.05), [])

  return (
    <group>
      {/* Procedural sky dome */}
      <mesh ref={skyMeshRef} material={resources.skyMaterial}>
        <sphereGeometry args={[38, 32, 24]} />
      </mesh>

      {/* Vertex-displaced snow ground */}
      <mesh geometry={resources.terrainGeo} receiveShadow>
        <meshStandardMaterial
          map={resources.snowTex.map}
          bumpMap={resources.snowTex.bumpMap}
          bumpScale={0.055}
          color="#dce7f0"
          roughness={0.86}
          metalness={0.02}
        />
      </mesh>

      {/* Recessed pawprint trail leading to the resting stray dog */}
      {resources.pawprints.map((paw, idx) => (
        <mesh key={idx} position={paw.pos} rotation={[-Math.PI / 2, 0, paw.rotY]} receiveShadow>
          <planeGeometry args={[paw.scale, paw.scale * 1.15]} />
          <meshStandardMaterial
            map={resources.pawTex}
            transparent
            opacity={paw.opacity}
            roughness={0.95}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Weathered timber community shelter alcove */}
      <group position={[-1.85, shelterY, -1.05]} rotation={[0, 0.42, 0]}>
        {/* Raised insulated timber floor platform */}
        <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.3, 0.16, 1.75]} />
          <meshStandardMaterial map={resources.woodTex} roughness={0.88} />
        </mesh>

        {/* Forest-green wool blanket + subtle rescue-orange thermal border inside shelter */}
        <mesh position={[0.18, 0.19, 0.12]} rotation={[0, -0.1, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.38, 0.06, 1.05]} />
          <meshStandardMaterial color="#1f3b32" roughness={0.95} />
        </mesh>
        <mesh position={[0.18, 0.175, 0.12]} rotation={[0, -0.1, 0]} receiveShadow>
          <boxGeometry args={[1.46, 0.035, 1.12]} />
          <meshStandardMaterial color="#c44f1e" roughness={0.82} />
        </mesh>

        {/* Back & side windbreak walls */}
        <mesh position={[0, 0.88, -0.82]} castShadow receiveShadow>
          <boxGeometry args={[2.28, 1.5, 0.12]} />
          <meshStandardMaterial map={resources.woodTex} roughness={0.9} />
        </mesh>
        <mesh position={[-1.08, 0.82, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.12, 1.38, 1.72]} />
          <meshStandardMaterial map={resources.woodTex} roughness={0.9} />
        </mesh>

        {/* Front corner support post */}
        <mesh position={[1.04, 0.84, 0.76]} castShadow receiveShadow>
          <boxGeometry args={[0.12, 1.48, 0.12]} />
          <meshStandardMaterial map={resources.woodTex} roughness={0.9} />
        </mesh>

        {/* Sloped overhang roof */}
        <mesh position={[0.04, 1.62, 0.04]} rotation={[0.14, 0, -0.05]} castShadow receiveShadow>
          <boxGeometry args={[2.68, 0.11, 2.22]} />
          <meshStandardMaterial color="#2b241e" roughness={0.85} />
        </mesh>
        {/* Fresh snow drift resting on top of the shelter roof */}
        <mesh position={[0.04, 1.71, 0.02]} rotation={[0.14, 0, -0.05]} receiveShadow>
          <boxGeometry args={[2.54, 0.1, 2.06]} />
          <meshStandardMaterial
            map={resources.snowTex.map}
            bumpMap={resources.snowTex.bumpMap}
            bumpScale={0.04}
            color="#e2edf5"
            roughness={0.88}
          />
        </mesh>

        {/* Hanging warm brass shelter lantern */}
        <group position={[0.88, 1.24, 0.62]}>
          <mesh position={[0, 0.16, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.28, 8]} />
            <meshStandardMaterial color="#2c2926" metalness={0.7} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.095, 0.11, 0.04, 12]} />
            <meshStandardMaterial color="#3b3228" metalness={0.65} roughness={0.45} />
          </mesh>
          <mesh position={[0, -0.08, 0]}>
            <cylinderGeometry args={[0.072, 0.068, 0.16, 12]} />
            <meshStandardMaterial
              ref={lanternBulbRef}
              color="#ffe4b8"
              emissive="#f59a45"
              emissiveIntensity={0.8}
              roughness={0.2}
            />
          </mesh>
          <pointLight
            ref={shelterLightRef}
            color="#ffb56b"
            intensity={2.0}
            distance={11}
            decay={1.9}
            castShadow
            shadow-mapSize-width={512}
            shadow-mapSize-height={512}
          />
        </group>

        {/* Warm small stainless water bowl */}
        <mesh position={[0.88, 0.22, -0.18]} castShadow>
          <cylinderGeometry args={[0.14, 0.11, 0.1, 18]} />
          <meshStandardMaterial color="#7b868c" metalness={0.65} roughness={0.35} />
        </mesh>
        <mesh position={[0.88, 0.265, -0.18]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.115, 16]} />
          <meshStandardMaterial color="#496e84" roughness={0.12} metalness={0.25} />
        </mesh>
      </group>

      {/* Low concrete curb / bollard suggesting an urban winter edge */}
      <mesh position={[2.8, terrainHeight(2.8, -2.6) + 0.14, -2.6]} rotation={[0, -0.28, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.6, 0.28, 0.5]} />
        <meshStandardMaterial color="#4d555b" roughness={0.94} />
      </mesh>
      <mesh position={[2.8, terrainHeight(2.8, -2.6) + 0.295, -2.6]} rotation={[0, -0.28, 0]} receiveShadow>
        <boxGeometry args={[4.5, 0.05, 0.44]} />
        <meshStandardMaterial color="#dbe7f0" roughness={0.88} />
      </mesh>

      {/* Approaching volunteer rescue lantern beacon (Chapter III) */}
      <group ref={rescueBeaconRef} visible={false}>
        <mesh>
          <sphereGeometry args={[0.09, 16, 16]} />
          <meshStandardMaterial
            color="#fff0d4"
            emissive="#e87a38"
            emissiveIntensity={2.8}
            toneMapped={false}
          />
        </mesh>
        <pointLight ref={rescueLightRef} color="#ffaa63" intensity={0} distance={10} decay={1.85} />
      </group>

      {/* Distant frost-dusted pine silhouettes framing the horizon */}
      {PINES.map((pine, idx) => {
        const y = terrainHeight(pine.pos[0], pine.pos[2])
        return (
          <group key={idx} position={[pine.pos[0], y, pine.pos[2]]} scale={pine.scale} rotation={[0, pine.rotY, 0]}>
            <mesh position={[0, 0.9, 0]} castShadow>
              <cylinderGeometry args={[0.14, 0.22, 1.8, 8]} />
              <meshStandardMaterial color="#2b211a" roughness={0.95} />
            </mesh>
            <mesh position={[0, 2.2, 0]} castShadow>
              <coneGeometry args={[1.25, 2.6, 9]} />
              <meshStandardMaterial color="#182b24" roughness={0.92} />
            </mesh>
            <mesh position={[0, 2.48, 0]}>
              <coneGeometry args={[0.92, 1.8, 9]} />
              <meshStandardMaterial color="#cddce7" roughness={0.9} />
            </mesh>
            <mesh position={[0, 3.6, 0]} castShadow>
              <coneGeometry args={[0.9, 2.1, 9]} />
              <meshStandardMaterial color="#1c332b" roughness={0.92} />
            </mesh>
            <mesh position={[0, 3.85, 0]}>
              <coneGeometry args={[0.64, 1.35, 9]} />
              <meshStandardMaterial color="#d8e6f0" roughness={0.9} />
            </mesh>
          </group>
        )
      })}

      {/* Wind-driven multi-depth snowfall */}
      <points ref={snowPointsRef} geometry={resources.snowGeo}>
        <pointsMaterial
          map={resources.flakeTex}
          color="#f2f7fc"
          size={0.14}
          transparent
          opacity={0.78}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  )
}
