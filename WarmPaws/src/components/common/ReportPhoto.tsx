import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { loadPhotoBlob } from '@/lib/photoStore'

interface ReportPhotoProps {
  imageRef?: string
  fallbackUrl?: string
  alt: string
  className?: string
  emptyLabel?: string
}

/**
 * Displays the photograph attached to a rescue report across both the public
 * tracking page and the protected shelter portal. Loads the binary image from
 * IndexedDB using `imageRef` (never from localStorage) and cleans up object URLs.
 */
export function ReportPhoto({
  imageRef,
  fallbackUrl,
  alt,
  className = 'h-48 w-full object-cover',
  emptyLabel = 'No photograph provided',
}: ReportPhotoProps) {
  const [loadedState, setLoadedState] = useState<{
    key: string
    url: string | null
  } | null>(null)

  useEffect(() => {
    if (fallbackUrl || !imageRef) return undefined
    let cancelled = false
    let createdObjectUrl: string | null = null

    loadPhotoBlob(imageRef).then((blob) => {
      if (cancelled) return
      if (blob) {
        createdObjectUrl = URL.createObjectURL(blob)
        setLoadedState({ key: imageRef, url: createdObjectUrl })
      } else {
        setLoadedState({ key: imageRef, url: null })
      }
    })

    return () => {
      cancelled = true
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl)
    }
  }, [imageRef, fallbackUrl])

  const loading = Boolean(imageRef && !fallbackUrl && loadedState?.key !== imageRef)
  const resolvedUrl = fallbackUrl ?? (loadedState && loadedState.key === imageRef ? loadedState.url : null)

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center bg-ivory-200/70 text-xs text-charcoal-500 ${className}`}
        aria-busy="true"
      >
        Loading photograph…
      </div>
    )
  }

  if (!resolvedUrl) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 bg-ivory-200/60 px-3 text-center text-xs text-charcoal-500 ${className}`}
      >
        <ImageOff className="h-4 w-4 opacity-60" aria-hidden="true" />
        <span>{emptyLabel}</span>
      </div>
    )
  }

  return <img src={resolvedUrl} alt={alt} className={className} />
}
