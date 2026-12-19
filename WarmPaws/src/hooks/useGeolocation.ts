import { useCallback, useEffect, useRef, useState } from 'react'
import type { Coordinates } from '@/services/types'

export type GeolocationStatus =
  | 'idle'
  | 'loading'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported'

export interface GeolocationState {
  status: GeolocationStatus
  coords: Coordinates | null
  accuracyM: number | null
  message: string | null
  updatedAt: string | null
}

const STORAGE_KEY = 'warmpaws:last-user-location'

function readCachedLocation(): GeolocationState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {
        status: 'idle',
        coords: null,
        accuracyM: null,
        message: null,
        updatedAt: null,
      }
    }
    const parsed = JSON.parse(raw) as Partial<GeolocationState>
    if (
      parsed.status === 'granted' &&
      parsed.coords &&
      typeof parsed.coords.lat === 'number' &&
      typeof parsed.coords.lng === 'number'
    ) {
      return {
        status: 'granted',
        coords: parsed.coords,
        accuracyM: typeof parsed.accuracyM === 'number' ? parsed.accuracyM : null,
        message: 'Using your location granted earlier in this browser session.',
        updatedAt: parsed.updatedAt ?? null,
      }
    }
  } catch {
    // Ignore storage read issues.
  }
  return {
    status: 'idle',
    coords: null,
    accuracyM: null,
    message: null,
    updatedAt: null,
  }
}

/**
 * Single-shot browser Geolocation hook.
 * - Never repeatedly prompts on every render.
 * - Never falls back silently to Delhi or invents coordinates.
 * - Caches granted session coordinates in sessionStorage so navigating
 *   between Rescue / Shelter / Protect / Predict preserves the user's area.
 */
export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>(() =>
    typeof window === 'undefined'
      ? { status: 'idle', coords: null, accuracyM: null, message: null, updatedAt: null }
      : readCachedLocation(),
  )
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const requestLocation = useCallback((onSuccess?: (coords: Coordinates) => void) => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setState({
        status: 'unsupported',
        coords: null,
        accuracyM: null,
        message:
          'Your browser does not support location access. Pan the map and click to choose an area manually.',
        updatedAt: null,
      })
      return
    }

    setState((prev) => ({
      ...prev,
      status: 'loading',
      message: 'Waiting for browser location permission…',
    }))

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!mountedRef.current) return
        const coords: Coordinates = {
          lat: Number(position.coords.latitude.toFixed(5)),
          lng: Number(position.coords.longitude.toFixed(5)),
        }
        const next: GeolocationState = {
          status: 'granted',
          coords,
          accuracyM: Math.round(position.coords.accuracy),
          message: 'Location found. You can still move the map or place a pin anywhere else.',
          updatedAt: new Date().toISOString(),
        }
        try {
          window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
        } catch {
          // Ignore storage quota issues.
        }
        setState(next)
        onSuccess?.(coords)
      },
      (error) => {
        if (!mountedRef.current) return
        if (error.code === error.PERMISSION_DENIED) {
          setState({
            status: 'denied',
            coords: null,
            accuracyM: null,
            message:
              'Location permission was declined. You can continue normally and click the map to choose any location manually.',
            updatedAt: null,
          })
        } else if (error.code === error.TIMEOUT) {
          setState({
            status: 'timeout',
            coords: null,
            accuracyM: null,
            message:
              'Location request timed out. Try again or click the map to place your pin manually.',
            updatedAt: null,
          })
        } else {
          setState({
            status: 'unavailable',
            coords: null,
            accuracyM: null,
            message:
              'Your current location could not be determined right now. Choose an area manually on the map.',
            updatedAt: null,
          })
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 9000,
        maximumAge: 60000,
      },
    )
  }, [])

  const clearLocation = useCallback(() => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      // Ignore storage errors.
    }
    setState({
      status: 'idle',
      coords: null,
      accuracyM: null,
      message: null,
      updatedAt: null,
    })
  }, [])

  return {
    ...state,
    requestLocation,
    clearLocation,
  }
}
