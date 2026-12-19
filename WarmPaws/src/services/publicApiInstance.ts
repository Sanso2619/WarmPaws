import { env } from '@/config/env'
import { createConfiguredPublicApi } from '@/services/publicApi'

/** Shared public API singleton configured from VITE_API_BASE_URL. */
export const publicApi = createConfiguredPublicApi(env.apiBaseUrl, env.apiTimeoutMs)
