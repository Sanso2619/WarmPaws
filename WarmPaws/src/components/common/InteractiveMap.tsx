import { useMemo } from 'react'
import L from 'leaflet'
import { Circle, MapContainer, Marker, Popup, TileLayer, useMapEvents } from 'react-leaflet'
import { env } from '@/config/env'
import type { Coordinates, UrgencyLevel } from '@/services/types'

export interface MapPin {
  id: string
  position: Coordinates
  title: string
  subtitle?: string
  tone?: 'rescue' | 'forest' | 'ice' | 'charcoal'
}

export interface MapRiskCircle {
  id: string
  center: Coordinates
  radiusM: number
  level: UrgencyLevel
  label: string
  score: number
}

interface InteractiveMapProps {
  center: Coordinates
  zoom?: number
  heightClass?: string
  pins?: MapPin[]
  circles?: MapRiskCircle[]
  selectedPosition?: Coordinates | null
  onSelectPosition?: (coords: Coordinates) => void
  caption?: string
}

const PIN_COLORS = {
  rescue: '#c44f1e',
  forest: '#1f3b32',
  ice: '#42697f',
  charcoal: '#1a1e1d',
} as const

function makePinIcon(color: string, active = false): L.DivIcon {
  const size = active ? 22 : 16
  return L.divIcon({
    className: '',
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid #fcfbf7;box-shadow:0 3px 10px rgba(18,21,20,0.35);"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 2],
  })
}

const CIRCLE_COLORS: Record<UrgencyLevel, string> = {
  critical: '#c44f1e',
  high: '#d6622f',
  moderate: '#42697f',
  low: '#2b4f43',
}

function ClickHandler({ onSelect }: { onSelect?: (coords: Coordinates) => void }) {
  useMapEvents({
    click(e) {
      if (onSelect) {
        onSelect({
          lat: Number(e.latlng.lat.toFixed(5)),
          lng: Number(e.latlng.lng.toFixed(5)),
        })
      }
    },
  })
  return null
}

export function InteractiveMap({
  center,
  zoom = 12,
  heightClass = 'h-72',
  pins = [],
  circles = [],
  selectedPosition = null,
  onSelectPosition,
  caption,
}: InteractiveMapProps) {
  const icons = useMemo(
    () => ({
      rescue: makePinIcon(PIN_COLORS.rescue),
      forest: makePinIcon(PIN_COLORS.forest),
      ice: makePinIcon(PIN_COLORS.ice),
      charcoal: makePinIcon(PIN_COLORS.charcoal),
      selected: makePinIcon(PIN_COLORS.rescue, true),
    }),
    [],
  )

  return (
    <div className="overflow-hidden rounded-lg border hairline-rule bg-ice-50">
      <div className={`relative w-full ${heightClass}`}>
        <MapContainer
          center={[center.lat, center.lng]}
          zoom={zoom}
          scrollWheelZoom={false}
          className="h-full w-full"
        >
          <TileLayer url={env.map.tileUrl} attribution={env.map.attribution} />
          <ClickHandler onSelect={onSelectPosition} />

          {circles.map((circle) => (
            <Circle
              key={circle.id}
              center={[circle.center.lat, circle.center.lng]}
              radius={circle.radiusM}
              pathOptions={{
                color: CIRCLE_COLORS[circle.level],
                weight: 1.5,
                fillColor: CIRCLE_COLORS[circle.level],
                fillOpacity: 0.18,
              }}
            >
              <Popup>
                <div className="text-xs">
                  <div className="font-semibold text-charcoal-900">{circle.label}</div>
                  <div className="mt-0.5 text-charcoal-700">
                    Winter-risk score: <strong>{circle.score}/100</strong> ({circle.level})
                  </div>
                </div>
              </Popup>
            </Circle>
          ))}

          {pins.map((pin) => (
            <Marker
              key={pin.id}
              position={[pin.position.lat, pin.position.lng]}
              icon={icons[pin.tone ?? 'forest']}
            >
              <Popup>
                <div className="text-xs">
                  <div className="font-semibold text-charcoal-900">{pin.title}</div>
                  {pin.subtitle && <div className="mt-0.5 text-charcoal-700">{pin.subtitle}</div>}
                </div>
              </Popup>
            </Marker>
          ))}

          {selectedPosition && (
            <Marker position={[selectedPosition.lat, selectedPosition.lng]} icon={icons.selected}>
              <Popup>
                <div className="text-xs font-medium text-charcoal-900">Selected pin location</div>
              </Popup>
            </Marker>
          )}
        </MapContainer>
      </div>
      {caption && (
        <div className="flex items-center justify-between gap-2 border-t hairline-rule bg-ivory-50 px-3 py-2 text-[11px] text-charcoal-500">
          <span>{caption}</span>
          <span>Tile source via VITE_MAP_TILE_URL (Amazon Location ready)</span>
        </div>
      )}
    </div>
  )
}
