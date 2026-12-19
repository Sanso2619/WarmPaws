/// <reference types="vite/client" />

// Typed view of the VITE_* variables documented in .env.example.
// All values are strings (or undefined when unset); parse them in src/config/env.ts.
interface ImportMetaEnv {
  readonly VITE_DATA_MODE?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_MAP_TILE_URL?: string
  readonly VITE_MAP_TILE_ATTRIBUTION?: string
  readonly VITE_MAP_DEFAULT_LAT?: string
  readonly VITE_MAP_DEFAULT_LNG?: string
  readonly VITE_MAP_DEFAULT_ZOOM?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
