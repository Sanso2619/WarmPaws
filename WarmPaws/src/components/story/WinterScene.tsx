import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { StrayAnimalMesh } from '@/components/story/StrayAnimalMesh'
import { WinterEnvironment } from '@/components/story/WinterEnvironment'

interface WinterSceneProps {
  progressRef: React.MutableRefObject<number>
}

interface CameraShot {
  t: number
  pos: THREE.Vector3
  target: THREE.Vector3
}

// Carefully composed filmic camera shots keeping the animal cleanly balanced
// opposite the active editorial copy on desktop screens.
const SHOTS: CameraShot[] = [
  // I · The Cold — establishing dusk frame, animal slightly right-of-center
  { t: 0.0, pos: new THREE.Vector3(2.8, 1.55, 4.3), target: new THREE.Vector3(-0.35, 0.42, 0.05) },
  // II · The Risk — lower intimate angle highlighting breath, wind, and pawprints
  { t: 0.28, pos: new THREE.Vector3(1.55, 0.88, 2.35), target: new THREE.Vector3(0.45, 0.44, 0.12) },
  // III · The Intervention — pull across the snow trail toward approaching warm lantern
  { t: 0.54, pos: new THREE.Vector3(3.35, 1.45, 3.65), target: new THREE.Vector3(0.15, 0.46, 0.05) },
  // IV · The Shelter — swing left/3-4 to reveal timber shelter alcove, blanket & hanging lantern
  { t: 0.78, pos: new THREE.Vector3(-0.6, 1.52, 3.9), target: new THREE.Vector3(-1.05, 0.62, -0.55) },
  // V · Morning — gentle elevated dawn pullback framing both animal & warm shelter
  { t: 1.0, pos: new THREE.Vector3(2.15, 2.15, 5.4), target: new THREE.Vector3(-0.75, 0.58, -0.35) },
]

function sampleCamera(t: number, outPos: THREE.Vector3, outTarget: THREE.Vector3): void {
  const clamped = Math.min(1, Math.max(0, t))
  let a = SHOTS[0]
  let b = SHOTS[SHOTS.length - 1]
  for (let i = 0; i < SHOTS.length - 1; i++) {
    if (clamped >= SHOTS[i].t && clamped <= SHOTS[i + 1].t) {
      a = SHOTS[i]
      b = SHOTS[i + 1]
      break
    }
  }
  const span = Math.max(0.0001, b.t - a.t)
  const localT = (clamped - a.t) / span
  const eased = localT * localT * (3 - 2 * localT) // smoothstep
  outPos.lerpVectors(a.pos, b.pos, eased)
  outTarget.lerpVectors(a.target, b.target, eased)
}

function SceneRig({ progressRef }: { progressRef: React.MutableRefObject<number> }) {
  const { camera } = useThree()
  const fogRef = useRef<THREE.FogExp2>(null)
  const keyLightRef = useRef<THREE.DirectionalLight>(null)
  const hemiLightRef = useRef<THREE.HemisphereLight>(null)
  const pointerRef = useRef({ x: 0, y: 0 })

  const tmpPosRef = useRef(new THREE.Vector3())
  const tmpTargetRef = useRef(new THREE.Vector3())
  const smoothTargetRef = useRef(new THREE.Vector3(-0.35, 0.42, 0.05))
  const colors = useMemo(
    () => ({
      fogDusk: new THREE.Color('#273e4e'),
      fogRisk: new THREE.Color('#1f3240'),
      fogDawn: new THREE.Color('#9e8872'),
      keyMoon: new THREE.Color('#b6d4eb'),
      keyDawn: new THREE.Color('#ffcf9c'),
      hemiSkyDusk: new THREE.Color('#6f96b3'),
      hemiSkyDawn: new THREE.Color('#d8c4a8'),
      hemiGroundCold: new THREE.Color('#202f38'),
      hemiGroundWarm: new THREE.Color('#4d3e30'),
    }),
    [],
  )

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / window.innerWidth - 0.5) * 2
      pointerRef.current.y = (e.clientY / window.innerHeight - 0.5) * 2
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05)
    const p = progressRef.current
    const tmpPos = tmpPosRef.current
    const tmpTarget = tmpTargetRef.current
    const smoothTarget = smoothTargetRef.current

    sampleCamera(p, tmpPos, tmpTarget)
    // Gentle organic mouse parallax
    tmpPos.x += pointerRef.current.x * 0.28
    tmpPos.y -= pointerRef.current.y * 0.14

    camera.position.lerp(tmpPos, 1 - Math.exp(-4.2 * dt))
    smoothTarget.lerp(tmpTarget, 1 - Math.exp(-4.8 * dt))
    camera.lookAt(smoothTarget)

    // Atmospheric lighting & fog shifts
    const riskBlend = THREE.MathUtils.smoothstep(p, 0.08, 0.36) * (1 - THREE.MathUtils.smoothstep(p, 0.42, 0.68))
    const dawnBlend = THREE.MathUtils.smoothstep(p, 0.64, 0.96)

    if (fogRef.current) {
      fogRef.current.color.copy(colors.fogDusk).lerp(colors.fogRisk, riskBlend).lerp(colors.fogDawn, dawnBlend)
      fogRef.current.density = THREE.MathUtils.lerp(0.068, 0.086, riskBlend) * THREE.MathUtils.lerp(1, 0.62, dawnBlend)
    }

    if (keyLightRef.current) {
      keyLightRef.current.color.copy(colors.keyMoon).lerp(colors.keyDawn, dawnBlend)
      keyLightRef.current.intensity = THREE.MathUtils.lerp(1.45, 2.3, dawnBlend)
      keyLightRef.current.position.set(
        THREE.MathUtils.lerp(6, -5.5, dawnBlend),
        THREE.MathUtils.lerp(8.5, 5.2, dawnBlend),
        THREE.MathUtils.lerp(4.5, -6.5, dawnBlend),
      )
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.color.copy(colors.hemiSkyDusk).lerp(colors.hemiSkyDawn, dawnBlend)
      hemiLightRef.current.groundColor.copy(colors.hemiGroundCold).lerp(colors.hemiGroundWarm, dawnBlend)
      hemiLightRef.current.intensity = THREE.MathUtils.lerp(0.68, 0.95, dawnBlend)
    }
  })

  return (
    <>
      <fogExp2 ref={fogRef} attach="fog" args={['#273e4e', 0.068]} />
      <hemisphereLight ref={hemiLightRef} args={['#6f96b3', '#202f38', 0.68]} />
      <directionalLight
        ref={keyLightRef}
        position={[6, 8.5, 4.5]}
        intensity={1.45}
        color="#b6d4eb"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={1}
        shadow-camera-far={28}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0005}
      />
      {/* Subtle cool rim back-light separating dark coat from winter background */}
      <directionalLight position={[-4.5, 4.2, -5.0]} intensity={0.85} color="#8fb5cf" />

      <WinterEnvironment progressRef={progressRef} />
      <StrayAnimalMesh progressRef={progressRef} />
    </>
  )
}

interface ErrorBoundaryState {
  hasError: boolean
}

class CanvasErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) return this.props.fallback
    return this.props.children
  }
}

function StaticWinterFallback() {
  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{
        background:
          'radial-gradient(ellipse at 32% 68%, rgba(226,141,72,0.22) 0%, rgba(26,46,58,0) 48%), linear-gradient(180deg, #0d1a24 0%, #1d3242 52%, #5e7e94 84%, #dce7ef 100%)',
      }}
      aria-hidden="true"
    >
      <div
        className="absolute inset-x-0 bottom-0 h-2/5"
        style={{
          background: 'linear-gradient(180deg, rgba(212,226,236,0.08) 0%, rgba(235,242,247,0.88) 100%)',
        }}
      />
      <p className="absolute bottom-4 left-6 text-xs text-ivory-100/70">
        Interactive 3D view paused (reduced motion or WebGL unavailable).
      </p>
    </div>
  )
}

export function WinterScene({ progressRef }: WinterSceneProps) {
  const [contextLost, setContextLost] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  if (reducedMotion || contextLost) {
    return <StaticWinterFallback />
  }

  return (
    <CanvasErrorBoundary fallback={<StaticWinterFallback />}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 38, near: 0.1, far: 90, position: [2.8, 1.55, 4.3] }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.06,
        }}
        onCreated={({ gl }) => {
          const canvas = gl.domElement
          canvas.addEventListener('webglcontextlost', (e) => {
            e.preventDefault()
            setContextLost(true)
          })
        }}
      >
        <SceneRig progressRef={progressRef} />
      </Canvas>
    </CanvasErrorBoundary>
  )
}
