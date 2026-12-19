import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import { Crosshair, Compass, MapPinOff } from 'lucide-react'
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { env } from '@/config/env'
import { isValidCoordinates } from '@/services/geo'
import type { Coordinates, UrgencyLevel } from '@/services/types'

export type MapPinTone = 'rescue' | 'forest' | 'ice' | 'charcoal'

export interface MapPin {
  id: string
  position?: Coordinates | null
  title: string
  subtitle?: string
  timestampLabel?: string
  tone?: MapPinTone
  isSimulated?: boolean
}

export interface MapRiskCircle {
  id: string
  center?: Coordinates | null
  radiusM: number
  level: UrgencyLevel
  label: string
  score: number
  isSimulated?: boolean
}

export interface MapFocusRequest {
  center: Coordinates
  zoom: number
  seq: number
}

interface InteractiveMapProps {
  initialCenter?: Coordinates | null
  initialZoom?: number
  focusRequest?: MapFocusRequest | null
  heightClass?: string
  pins?: MapPin[]
  circles?: MapRiskCircle[]
  userLocation?: Coordinates | null
  selectedPosition?: Coordinates | null
  selectedLabel?: string
  onSelectPosition?: (coords: Coordinates) => void
  onRequestRecenter?: () => void
  recenterLoading?: boolean
  onViewSampleArea?: () => void
  showSampleLegend?: boolean
  caption?: string
}

const PIN_COLORS: Record<MapPinTone, string> = {
  rescue: '#c44f1e',
  forest: '#1f3b32',
  ice: '#42697f',
  charcoal: '#1a1e1d',
}

function makePinIcon(color: string, isSimulated = false): L.DivIcon {
  if (isSimulated) {
    return L.divIcon({
      className: '',
      html: `<span style="display:block;width:16px;height:16px;border-radius:9999px;background:#fcfbf7;border:2.5px dashed ${color};box-shadow:0 2px 8px rgba(18,21,20,0.25);"></span>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      popupAnchor: [0, -10],
    })
  }
  return L.divIcon({
    className: '',
    html: `<span style="display:block;width:16px;height:16px;border-radius:9999px;background:${color};border:2.5px solid #fcfbf7;box-shadow:0 3px 10px rgba(18,21,20,0.34);"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -10],
  })
}

function makeUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<span style="position:relative;display:block;width:18px;height:18px;">
      <span class="wp-user-loc-pulse" style="position:absolute;left:50%;top:50%;width:18px;height:18px;border-radius:9999px;background:rgba(44,116,184,0.42);"></span>
      <span style="position:relative;display:block;width:14px;height:14px;margin:2px;border-radius:9999px;background:#2563eb;border:2.5px solid #fcfbf7;box-shadow:0 2px 8px rgba(37,99,235,0.45);"></span>
    </span>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    popupAnchor: [0, -10],
  })
}

function makeSelectedAnimalIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#c44f1e;border:3px solid #fcfbf7;box-shadow:0 4px 14px rgba(18,21,20,0.38);">
      <span style="width:8px;height:8px;border-radius:9999px;background:#fcfbf7;"></span>
    </span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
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
      if (onSelect && isValidCoordinates(e.latlng)) {
        onSelect({
          lat: Number(e.latlng.lat.toFixed(5)),
          lng: Number(e.latlng.lng.toFixed(5)),
        })
      }
    },
  })
  return null
}

function MapCameraController({ focusRequest }: { focusRequest?: MapFocusRequest | null }) {
  const map = useMap()
  const lastSeqRef = useRef<number | null>(null)

  useEffect(() => {
    if (
      !focusRequest ||
      focusRequest.seq === lastSeqRef.current ||
      !isValidCoordinates(focusRequest.center)
    ) {
      return
    }
    lastSeqRef.current = focusRequest.seq
    const safeZoom = Number.isFinite(focusRequest.zoom) ? focusRequest.zoom : 12
    map.flyTo([focusRequest.center.lat, focusRequest.center.lng], safeZoom, {
      duration: 0.7,
    })
  }, [focusRequest, map])

  return null
}

export function InteractiveMap({
  initialCenter,
  initialZoom = env.map.defaultZoom,
  focusRequest = null,
  heightClass = 'h-72',
  pins = [],
  circles = [],
  userLocation = null,
  selectedPosition = null,
  selectedLabel = 'Selected location (drag to adjust)',
  onSelectPosition,
  onRequestRecenter,
  recenterLoading = false,
  onViewSampleArea,
  showSampleLegend = false,
  caption,
}: InteractiveMapProps) {
  const icons = useMemo(
    () => ({
      real: {
        rescue: makePinIcon(PIN_COLORS.rescue, false),
        forest: makePinIcon(PIN_COLORS.forest, false),
        ice: makePinIcon(PIN_COLORS.ice, false),
        charcoal: makePinIcon(PIN_COLORS.charcoal, false),
      },
      demo: {
        rescue: makePinIcon(PIN_COLORS.rescue, true),
        forest: makePinIcon(PIN_COLORS.forest, true),
        ice: makePinIcon(PIN_COLORS.ice, true),
        charcoal: makePinIcon(PIN_COLORS.charcoal, true),
      },
      user: makeUserLocationIcon(),
      selected: makeSelectedAnimalIcon(),
    }),
    [],
  )

  const safeCenter = isValidCoordinates(initialCenter)
    ? initialCenter
    : isValidCoordinates(env.map.defaultCenter)
      ? env.map.defaultCenter
      : null

  const safeZoom = Number.isFinite(initialZoom) && initialZoom > 0 ? initialZoom : 5

  const validPins = pins.filter(
    (pin): pin is MapPin & { position: Coordinates } => isValidCoordinates(pin.position),
  )
  const validCircles = circles.filter(
    (circle): circle is MapRiskCircle & { center: Coordinates } =>
      isValidCoordinates(circle.center) && Number.isFinite(circle.radiusM) && circle.radiusM > 0,
  )
  const safeUserLocation = isValidCoordinates(userLocation) ? userLocation : null
  const safeSelectedPosition = isValidCoordinates(selectedPosition) ? selectedPosition : null

  if (!safeCenter) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border hairline-rule bg-ice-50 px-6 text-center text-sm text-charcoal-600 ${heightClass}`}
      >
        <MapPinOff className="h-5 w-5 text-ice-600" aria-hidden="true" />
        <p className="m-0 font-medium text-charcoal-800">Map coordinates unavailable</p>
        <p className="m-0 max-w-xs text-xs text-charcoal-500">
          Allow location access or select an area to load the map.
        </p>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-xl border hairline-rule bg-ice-50">
      <div className={`relative w-full ${heightClass}`}>
        <MapContainer
          center={[safeCenter.lat, safeCenter.lng]}
          zoom={safeZoom}
          scrollWheelZoom={false}
          className="h-full w-full"
        >
          <TileLayer url={env.map.tileUrl} attribution={env.map.attribution} />
          <ClickHandler onSelect={onSelectPosition} />
          <MapCameraController focusRequest={focusRequest} />

          {validCircles.map((circle) => (
            <Circle
              key={circle.id}
              center={[circle.center.lat, circle.center.lng]}
              radius={circle.radiusM}
              pathOptions={{
                color: CIRCLE_COLORS[circle.level],
                weight: 1.5,
                dashArray: circle.isSimulated ? '5 4' : undefined,
                fillColor: CIRCLE_COLORS[circle.level],
                fillOpacity: 0.16,
              }}
            >
              <Popup>
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-charcoal-900">{circle.label}</div>
                  {circle.isSimulated && (
                    <span className="inline-block rounded bg-ivory-200 px-1.5 py-0.5 text-[10px] font-medium text-charcoal-700">
                      Sample area
                    </span>
                  )}
                  <div className="text-charcoal-700">
                    Winter-risk index: <strong>{circle.score}/100</strong> ({circle.level})
                  </div>
                </div>
              </Popup>
            </Circle>
          ))}

          {validPins.map((pin) => {
            const tone = pin.tone ?? 'forest'
            const icon = pin.isSimulated ? icons.demo[tone] : icons.real[tone]
            return (
              <Marker
                key={pin.id}
                position={[pin.position.lat, pin.position.lng]}
                icon={icon}
              >
                <Popup>
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-charcoal-900">{pin.title}</div>
                    {pin.isSimulated && (
                      <span className="inline-block rounded bg-ivory-200 px-1.5 py-0.5 text-[10px] font-medium text-charcoal-700">
                        Sample entry
                      </span>
                    )}
                    {pin.subtitle && <div className="text-charcoal-700">{pin.subtitle}</div>}
                    {pin.timestampLabel && (
                      <div className="text-[11px] text-charcoal-500">{pin.timestampLabel}</div>
                    )}
                  </div>
                </Popup>
              </Marker>
            )
          })}

          {safeUserLocation && (
            <Marker position={[safeUserLocation.lat, safeUserLocation.lng]} icon={icons.user}>
              <Popup>
                <div className="space-y-0.5 text-xs">
                  <div className="font-semibold text-charcoal-900">Your current location</div>
                </div>
              </Popup>
            </Marker>
          )}

          {safeSelectedPosition && (
            <Marker
              position={[safeSelectedPosition.lat, safeSelectedPosition.lng]}
              icon={icons.selected}
              draggable={Boolean(onSelectPosition)}
              eventHandlers={
                onSelectPosition
                  ? {
                      dragend(e) {
                        const marker = e.target as L.Marker
                        const pos = marker.getLatLng()
                        if (isValidCoordinates(pos)) {
                          onSelectPosition({
                            lat: Number(pos.lat.toFixed(5)),
                            lng: Number(pos.lng.toFixed(5)),
                          })
                        }
                      },
                    }
                  : undefined
              }
            >
              <Popup>
                <div className="text-xs font-medium text-charcoal-900">{selectedLabel}</div>
              </Popup>
            </Marker>
          )}
        </MapContainer>

        {(onRequestRecenter || onViewSampleArea) && (
          <div className="pointer-events-none absolute right-3 top-3 z-[400] flex flex-col items-end gap-2">
            {onRequestRecenter && (
              <button
                type="button"
                onClick={onRequestRecenter}
                disabled={recenterLoading}
                className="pointer-events-auto inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-charcoal-900/15 bg-ivory-50/95 px-3.5 py-1.5 text-xs font-semibold text-charcoal-900 shadow-sm transition-colors hover:bg-ivory-100 disabled:opacity-60"
              >
                <Crosshair className="h-3.5 w-3.5 text-forest-800" aria-hidden="true" />
                {recenterLoading ? 'Locating…' : safeUserLocation ? 'Recenter to me' : 'Use my location'}
              </button>
            )}
            {onViewSampleArea && (
              <button
                type="button"
                onClick={onViewSampleArea}
                className="pointer-events-auto inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-charcoal-900/15 bg-ivory-50/95 px-3.5 py-1.5 text-xs font-medium text-charcoal-700 shadow-sm transition-colors hover:bg-ivory-100"
              >
                <Compass className="h-3.5 w-3.5 text-ice-600" aria-hidden="true" />
                View sample area
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t hairline-rule bg-ivory-50 px-3.5 py-2.5 text-xs text-charcoal-600">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          {safeUserLocation && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-blue-100" aria-hidden="true" />
              You
            </span>
          )}
          {safeSelectedPosition && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rescue-600 ring-2 ring-rescue-200" aria-hidden="true" />
              Selected pin
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rescue-600" aria-hidden="true" />
            Reported
          </span>
          {showSampleLegend && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-rescue-600 bg-ivory-50" aria-hidden="true" />
              Sample data
            </span>
          )}
        </div>
        {caption && <span className="text-charcoal-500">{caption}</span>}
      </div>
    </div>
  )
}
