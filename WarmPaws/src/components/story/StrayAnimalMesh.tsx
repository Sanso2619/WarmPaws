import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { createCoatTextures, createSoftParticleTexture, terrainHeight } from '@/components/story/textures'

interface StrayAnimalMeshProps {
  progressRef: React.MutableRefObject<number>
}

interface BreathParticle {
  age: number
  life: number
  active: boolean
  origin: THREE.Vector3
  velocity: THREE.Vector3
  scale: number
}

const BREATH_COUNT = 18

/**
 * Anatomically sculpted resting stray dog (Indian pariah / short-hair coat).
 * Uses MeshPhysicalMaterial sheen + procedural directional coat texture so
 * dusk moonlight and warm rescue lantern light catch the fur edge naturally.
 *
 * Asset drop-in note: to substitute a licensed rigged GLB later, load it with
 * useGLTF('/models/stray-dog.glb') inside a Suspense boundary at this anchor.
 */
export function StrayAnimalMesh({ progressRef }: StrayAnimalMeshProps) {
  const rootRef = useRef<THREE.Group>(null)
  const chestRef = useRef<THREE.Group>(null)
  const headPivotRef = useRef<THREE.Group>(null)
  const earLeftRef = useRef<THREE.Mesh>(null)
  const earRightRef = useRef<THREE.Mesh>(null)
  const tailRef = useRef<THREE.Group>(null)
  const noseAnchorRef = useRef<THREE.Object3D>(null)
  const breathRefs = useRef<(THREE.Sprite | null)[]>([])

  const groundY = useMemo(() => terrainHeight(0.15, 0.2), [])

  const resources = useMemo(() => {
    const coat = createCoatTextures()
    const breathTex = createSoftParticleTexture()

    const furMaterial = new THREE.MeshPhysicalMaterial({
      map: coat.map,
      bumpMap: coat.bumpMap,
      bumpScale: 0.032,
      color: new THREE.Color('#b89474'),
      roughness: 0.88,
      metalness: 0.0,
      sheen: 0.72,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color('#dce8f0'),
    })

    const darkFurMaterial = new THREE.MeshPhysicalMaterial({
      map: coat.map,
      bumpMap: coat.bumpMap,
      bumpScale: 0.025,
      color: new THREE.Color('#5a4332'),
      roughness: 0.9,
      sheen: 0.55,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color('#c8dce8'),
    })

    const creamFurMaterial = new THREE.MeshPhysicalMaterial({
      map: coat.map,
      bumpMap: coat.bumpMap,
      bumpScale: 0.02,
      color: new THREE.Color('#d2bfa4'),
      roughness: 0.92,
      sheen: 0.45,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#edf4f8'),
    })

    const noseMaterial = new THREE.MeshStandardMaterial({
      color: '#1b1a19',
      roughness: 0.22,
      metalness: 0.05,
    })

    const eyeMaterial = new THREE.MeshStandardMaterial({
      color: '#1e1510',
      roughness: 0.08,
      metalness: 0.15,
    })

    // Curved sculpted spine/torso using TubeGeometry with smooth variable feel
    const spineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.52, 0.24, -0.18),
      new THREE.Vector3(-0.22, 0.34, -0.02),
      new THREE.Vector3(0.18, 0.36, 0.08),
      new THREE.Vector3(0.46, 0.34, -0.02),
    ])
    const torsoGeo = new THREE.TubeGeometry(spineCurve, 28, 0.24, 18, false)
    // Taper hips & shoulders subtly for realistic canine ribcage
    const pos = torsoGeo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const ribFactor = Math.exp(-Math.pow((x - 0.16) / 0.42, 2))
      const waistPinch = Math.exp(-Math.pow((x + 0.25) / 0.25, 2))
      const scaleY = 0.88 + ribFactor * 0.26 - waistPinch * 0.08
      const scaleZ = 0.92 + ribFactor * 0.18 - waistPinch * 0.06
      pos.setXYZ(i, x, 0.28 + (y - 0.28) * scaleY, z * scaleZ)
    }
    torsoGeo.computeVertexNormals()

    // Gently curled bushy tail
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.58, 0.16, -0.2),
      new THREE.Vector3(-0.76, 0.13, 0.06),
      new THREE.Vector3(-0.62, 0.1, 0.34),
      new THREE.Vector3(-0.34, 0.09, 0.46),
    ])
    const tailGeo = new THREE.TubeGeometry(tailCurve, 24, 0.065, 12, false)
    tailGeo.computeVertexNormals()

    // Soft sculpted folded canine ear shape
    const earGeo = new THREE.ConeGeometry(0.082, 0.2, 12)
    earGeo.scale(0.55, 1, 0.92)
    earGeo.computeVertexNormals()

    const breathMaterials = Array.from({ length: BREATH_COUNT }, () =>
      new THREE.SpriteMaterial({
        map: breathTex,
        color: new THREE.Color('#e8f2f8'),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    )

    return {
      coat,
      breathTex,
      furMaterial,
      darkFurMaterial,
      creamFurMaterial,
      noseMaterial,
      eyeMaterial,
      torsoGeo,
      tailGeo,
      earGeo,
      breathMaterials,
    }
  }, [])

  // Pre-allocate mutable breath particle pool (zero GC in useFrame)
  const breathPool = useRef<BreathParticle[]>(
    Array.from({ length: BREATH_COUNT }, (_, i) => ({
      age: (i / BREATH_COUNT) * 2.4,
      life: 1.9 + (i % 4) * 0.28,
      active: false,
      origin: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      scale: 0.08,
    })),
  )
  const spawnTimer = useRef(0)
  const nextSpawnIndex = useRef(0)
  const worldNose = useRef(new THREE.Vector3())
  const tmpColorCold = useRef(new THREE.Color('#dce8f0'))
  const tmpColorWarm = useRef(new THREE.Color('#f4d8b5'))

  useEffect(() => {
    return () => {
      resources.coat.map.dispose()
      resources.coat.bumpMap.dispose()
      resources.breathTex.dispose()
      resources.furMaterial.dispose()
      resources.darkFurMaterial.dispose()
      resources.creamFurMaterial.dispose()
      resources.noseMaterial.dispose()
      resources.eyeMaterial.dispose()
      resources.torsoGeo.dispose()
      resources.tailGeo.dispose()
      resources.earGeo.dispose()
      resources.breathMaterials.forEach((m) => m.dispose())
    }
  }, [resources])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = state.clock.elapsedTime
    const p = progressRef.current

    // Cold intensity peaks during chapters I–II, softens in rescue/shelter/dawn
    const coldAmount = 1 - THREE.MathUtils.smoothstep(p, 0.48, 0.88)
    const alertAmount = THREE.MathUtils.smoothstep(p, 0.36, 0.72)
    const warmAmount = THREE.MathUtils.smoothstep(p, 0.55, 0.92)

    // Smooth sheen shifts from icy moonlight blue to warm golden-amber rim
    resources.furMaterial.sheenColor.lerpColors(tmpColorCold.current, tmpColorWarm.current, warmAmount)
    resources.darkFurMaterial.sheenColor.lerpColors(tmpColorCold.current, tmpColorWarm.current, warmAmount)

    // Subtle organic breathing cycle (slightly faster when cold)
    const breathFreq = THREE.MathUtils.lerp(1.35, 1.85, coldAmount)
    const breathWave = Math.sin(t * breathFreq)
    const exhalePhase = Math.cos(t * breathFreq) // > 0 during exhale

    // Fine shivering micro-tremor only when exposed in the cold
    const shiver = coldAmount > 0.2 ? Math.sin(t * 28.0) * 0.0045 * coldAmount : 0

    if (chestRef.current) {
      chestRef.current.scale.y = 1 + breathWave * 0.042
      chestRef.current.scale.z = 1 + breathWave * 0.032
      chestRef.current.position.x = shiver
    }

    // Head lifts gently and turns toward the approaching lantern & dawn horizon
    if (headPivotRef.current) {
      const targetPitch = THREE.MathUtils.lerp(-0.22, 0.08, alertAmount) + breathWave * 0.018
      const targetYaw = THREE.MathUtils.lerp(-0.42, 0.14, alertAmount) + Math.sin(t * 0.42) * 0.04
      headPivotRef.current.rotation.z = THREE.MathUtils.lerp(
        headPivotRef.current.rotation.z,
        targetPitch,
        dt * 3,
      )
      headPivotRef.current.rotation.y = THREE.MathUtils.lerp(
        headPivotRef.current.rotation.y,
        targetYaw,
        dt * 2.5,
      )
    }

    // Subtle ear twitch when listening for approaching volunteer
    if (earLeftRef.current && earRightRef.current) {
      const twitch = Math.pow(Math.max(0, Math.sin(t * 0.9 + 1.1)), 18) * 0.12
      earLeftRef.current.rotation.z = 0.25 + twitch
      earRightRef.current.rotation.z = -0.25 - alertAmount * 0.08
    }

    // Tail relaxes slowly during shelter & dawn
    if (tailRef.current) {
      tailRef.current.rotation.y = Math.sin(t * (1.2 + warmAmount * 0.9)) * (0.018 + warmAmount * 0.05)
    }

    // Spawn visible cold breath puffs synced with exhale phase
    if (noseAnchorRef.current) {
      noseAnchorRef.current.getWorldPosition(worldNose.current)
      spawnTimer.current += dt
      const emitInterval = coldAmount > 0.15 ? 0.11 : 0.28
      if (exhalePhase > 0.18 && coldAmount > 0.12 && spawnTimer.current >= emitInterval) {
        spawnTimer.current = 0
        const particle = breathPool.current[nextSpawnIndex.current]
        nextSpawnIndex.current = (nextSpawnIndex.current + 1) % BREATH_COUNT
        particle.active = true
        particle.age = 0
        particle.life = 1.65 + Math.random() * 0.55
        particle.origin.copy(worldNose.current)
        // Slight outward puff drifting with winter crosswind (+X, +Y, +Z)
        particle.velocity.set(
          0.18 + Math.random() * 0.1,
          0.16 + Math.random() * 0.09,
          0.14 + Math.random() * 0.12,
        )
        particle.scale = 0.075 + Math.random() * 0.035
      }
    }

    // Update active breath sprites in world space (parented to scene via root inverse)
    const root = rootRef.current
    if (!root) return
    const windDrift = THREE.MathUtils.lerp(0.08, 0.26, THREE.MathUtils.smoothstep(p, 0.1, 0.45))

    for (let i = 0; i < BREATH_COUNT; i++) {
      const sp = breathRefs.current[i]
      const pt = breathPool.current[i]
      if (!sp) continue
      if (!pt.active) {
        sp.material.opacity = 0
        continue
      }
      pt.age += dt
      const u = pt.age / pt.life
      if (u >= 1) {
        pt.active = false
        sp.material.opacity = 0
        continue
      }
      // Convert world coordinates back into root local space so sprites drift freely
      const wx = pt.origin.x + (pt.velocity.x + windDrift) * pt.age + Math.sin(pt.age * 2.5 + i) * 0.03
      const wy = pt.origin.y + pt.velocity.y * pt.age + u * 0.14
      const wz = pt.origin.z + pt.velocity.z * pt.age
      sp.position.set(wx - root.position.x, wy - root.position.y, wz - root.position.z)

      const s = pt.scale * (1 + u * 3.1)
      sp.scale.set(s, s, 1)

      const fadeIn = THREE.MathUtils.smoothstep(u, 0, 0.16)
      const fadeOut = 1 - THREE.MathUtils.smoothstep(u, 0.35, 1)
      sp.material.opacity = fadeIn * fadeOut * 0.36 * Math.max(0.18, coldAmount)
    }
  })

  return (
    <group ref={rootRef} position={[0.15, groundY, 0.2]} rotation={[0, -0.35, 0]}>
      {/* Warm soft ground contact shadow directly underneath curled dog */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0.04]} receiveShadow>
        <circleGeometry args={[0.92, 32]} />
        <meshBasicMaterial color="#1a2630" transparent opacity={0.34} depthWrite={false} />
      </mesh>

      {/* Breathing body group */}
      <group ref={chestRef}>
        {/* Main sculpted ribcage/torso */}
        <mesh geometry={resources.torsoGeo} material={resources.furMaterial} castShadow receiveShadow />

        {/* Soft rounded belly / flank tucked low into snow */}
        <mesh position={[-0.02, 0.2, 0.06]} scale={[1.28, 0.62, 0.92]} material={resources.creamFurMaterial} castShadow receiveShadow>
          <sphereGeometry args={[0.31, 24, 18]} />
        </mesh>

        {/* Muscular left hind thigh & tucked leg */}
        <mesh position={[-0.44, 0.24, 0.18]} rotation={[0.15, 0.35, 0.2]} scale={[1.15, 0.78, 0.72]} material={resources.furMaterial} castShadow receiveShadow>
          <sphereGeometry args={[0.26, 22, 16]} />
        </mesh>
        <mesh position={[-0.24, 0.1, 0.36]} rotation={[0, 0.5, Math.PI / 2]} scale={[0.9, 1.35, 0.75]} material={resources.creamFurMaterial} castShadow receiveShadow>
          <capsuleGeometry args={[0.062, 0.22, 8, 12]} />
        </mesh>

        {/* Broad front shoulder */}
        <mesh position={[0.38, 0.31, 0.04]} scale={[0.96, 1.04, 0.94]} material={resources.furMaterial} castShadow receiveShadow>
          <sphereGeometry args={[0.24, 22, 18]} />
        </mesh>

        {/* Lighter chest ruff */}
        <mesh position={[0.48, 0.27, 0.12]} scale={[0.78, 0.85, 0.8]} material={resources.creamFurMaterial} castShadow receiveShadow>
          <sphereGeometry args={[0.17, 18, 14]} />
        </mesh>

        {/* Tucked front paws resting forward in the snow */}
        <mesh position={[0.58, 0.075, 0.22]} rotation={[0, 0.32, Math.PI / 2]} material={resources.furMaterial} castShadow receiveShadow>
          <capsuleGeometry args={[0.056, 0.32, 8, 12]} />
        </mesh>
        <mesh position={[0.74, 0.062, 0.27]} scale={[1.22, 0.68, 0.95]} material={resources.creamFurMaterial} castShadow receiveShadow>
          <sphereGeometry args={[0.068, 14, 12]} />
        </mesh>

        <mesh position={[0.52, 0.07, -0.02]} rotation={[0, -0.18, Math.PI / 2]} material={resources.darkFurMaterial} castShadow receiveShadow>
          <capsuleGeometry args={[0.054, 0.3, 8, 12]} />
        </mesh>
        <mesh position={[0.68, 0.06, -0.05]} scale={[1.2, 0.68, 0.95]} material={resources.creamFurMaterial} castShadow receiveShadow>
          <sphereGeometry args={[0.066, 14, 12]} />
        </mesh>

        {/* Bushy curled tail resting along the side */}
        <group ref={tailRef}>
          <mesh geometry={resources.tailGeo} material={resources.darkFurMaterial} castShadow receiveShadow />
          <mesh position={[-0.31, 0.09, 0.47]} scale={[1.35, 0.72, 0.85]} material={resources.creamFurMaterial} castShadow>
            <sphereGeometry args={[0.062, 12, 10]} />
          </mesh>
        </group>

        {/* Neck bridging torso and head */}
        <mesh position={[0.52, 0.44, 0.06]} rotation={[0.08, -0.12, -0.58]} material={resources.furMaterial} castShadow receiveShadow>
          <capsuleGeometry args={[0.135, 0.22, 10, 16]} />
        </mesh>

        {/* Head pivot (raises gently toward lantern light & dawn) */}
        <group ref={headPivotRef} position={[0.61, 0.56, 0.08]}>
          {/* Cranium */}
          <mesh scale={[1.15, 0.96, 0.92]} material={resources.furMaterial} castShadow receiveShadow>
            <sphereGeometry args={[0.165, 22, 18]} />
          </mesh>

          {/* Subtle dark mask over forehead/brow */}
          <mesh position={[0.07, 0.03, 0]} scale={[0.92, 0.76, 0.8]} material={resources.darkFurMaterial} castShadow>
            <sphereGeometry args={[0.128, 18, 14]} />
          </mesh>

          {/* Tapered muzzle */}
          <mesh position={[0.2, -0.035, 0]} rotation={[0, 0, Math.PI / 2 - 0.14]} scale={[0.85, 1.0, 0.95]} material={resources.darkFurMaterial} castShadow receiveShadow>
            <cylinderGeometry args={[0.048, 0.092, 0.23, 18]} />
          </mesh>

          {/* Lower jaw subtle chin */}
          <mesh position={[0.18, -0.085, 0]} rotation={[0, 0, Math.PI / 2 - 0.08]} scale={[0.55, 1, 0.78]} material={resources.creamFurMaterial}>
            <capsuleGeometry args={[0.04, 0.14, 6, 10]} />
          </mesh>

          {/* Wet dark nose */}
          <mesh position={[0.315, -0.02, 0]} scale={[0.88, 0.72, 1.05]} material={resources.noseMaterial}>
            <sphereGeometry args={[0.036, 14, 12]} />
          </mesh>

          {/* Anchor point for visible cold breath puffs */}
          <object3D ref={noseAnchorRef} position={[0.35, -0.02, 0.01]} />

          {/* Expressive dark eyes with subtle wet catchlight */}
          <mesh position={[0.125, 0.038, 0.088]} material={resources.eyeMaterial}>
            <sphereGeometry args={[0.022, 12, 12]} />
          </mesh>
          <mesh position={[0.125, 0.038, -0.088]} material={resources.eyeMaterial}>
            <sphereGeometry args={[0.022, 12, 12]} />
          </mesh>

          {/* Soft folded/semi-pricked ears (classic Indian pariah silhouette) */}
          <mesh
            ref={earLeftRef}
            geometry={resources.earGeo}
            material={resources.darkFurMaterial}
            position={[-0.03, 0.155, 0.11]}
            rotation={[0.45, -0.25, 0.25]}
            castShadow
          />
          <mesh
            ref={earRightRef}
            geometry={resources.earGeo}
            material={resources.darkFurMaterial}
            position={[-0.03, 0.155, -0.11]}
            rotation={[-0.45, 0.25, -0.25]}
            castShadow
          />
        </group>
      </group>

      {/* Visible cold breath vapor sprite pool */}
      {Array.from({ length: BREATH_COUNT }, (_, i) => (
        <sprite key={i} ref={(el) => { breathRefs.current[i] = el }} material={resources.breathMaterials[i]} />
      ))}
    </group>
  )
}
