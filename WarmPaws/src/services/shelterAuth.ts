import { createContext, createElement, useContext, useState, type ReactNode } from 'react'
import { readJson, writeJson } from '@/lib/storage'

// Controlled shelter session & registration adapter.
// Designed so a production identity provider (e.g. Amazon Cognito) can replace
// signIn / signUp without changing route guards or shelter views.
// Local browser registration is strictly for single-browser evaluation and is
// NOT production authentication or cross-device security.

const SESSION_KEY = 'warmpaws:shelter-session-v1'
const ACCOUNTS_STORAGE_KEY = 'shelter-accounts-v1'

export interface ShelterSession {
  shelterName: string
  organisationCode: string
  signedInAt: string
}

interface StoredShelterAccount {
  shelterName: string
  organisationCode: string
  passphraseDigest: string
  createdAt: string
}

export const DEMO_SHELTER_ACCESS = {
  code: 'WP-SHELTER-01',
  passphrase: 'warm',
  shelterName: 'Northside Animal Care Collective',
} as const

// Lightweight non-reversible digest so raw passphrases are not written verbatim
// into localStorage during local evaluation. Production auth must run server-side.
function digestPassphrase(value: string): string {
  const input = `warmpaws:${value.trim()}`
  let h1 = 0xdeadbeef ^ input.length
  let h2 = 0x41c6ce57 ^ input.length
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

function readSession(): ShelterSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ShelterSession>
    if (typeof parsed.shelterName === 'string' && typeof parsed.organisationCode === 'string') {
      return {
        shelterName: parsed.shelterName,
        organisationCode: parsed.organisationCode,
        signedInAt: parsed.signedInAt ?? new Date().toISOString(),
      }
    }
    return null
  } catch {
    return null
  }
}

function readAccounts(): StoredShelterAccount[] {
  const saved = readJson<StoredShelterAccount[]>(ACCOUNTS_STORAGE_KEY, [])
  return Array.isArray(saved) ? saved : []
}

function persistSession(next: ShelterSession): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage errors.
  }
}

export interface SignUpInput {
  shelterName: string
  code: string
  passphrase: string
}

interface ShelterAuthValue {
  session: ShelterSession | null
  isAuthenticated: boolean
  registeredSheltersCount: number
  signIn: (code: string, passphrase: string) => { ok: boolean; error?: string }
  signUp: (input: SignUpInput) => { ok: boolean; error?: string }
  signOut: () => void
}

const ShelterAuthContext = createContext<ShelterAuthValue | null>(null)

export function ShelterAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<ShelterSession | null>(() =>
    typeof window === 'undefined' ? null : readSession(),
  )
  const [accounts, setAccounts] = useState<StoredShelterAccount[]>(() =>
    typeof window === 'undefined' ? [] : readAccounts(),
  )

  const signIn = (code: string, passphrase: string) => {
    const trimmedCode = code.trim().toUpperCase()
    const rawPass = passphrase.trim()

    if (!trimmedCode || !rawPass) {
      return { ok: false, error: 'Enter both your organisation code and passphrase.' }
    }

    // 1. Check registered shelter accounts first
    const matchedAccount = accounts.find((acc) => acc.organisationCode === trimmedCode)
    if (matchedAccount) {
      if (matchedAccount.passphraseDigest !== digestPassphrase(rawPass)) {
        return {
          ok: false,
          error: 'Incorrect passphrase for that organisation code. Please try again.',
        }
      }
      const next: ShelterSession = {
        shelterName: matchedAccount.shelterName,
        organisationCode: matchedAccount.organisationCode,
        signedInAt: new Date().toISOString(),
      }
      persistSession(next)
      setSession(next)
      return { ok: true }
    }

    // 2. Fallback to built-in sample shelter access when matching
    if (
      trimmedCode === DEMO_SHELTER_ACCESS.code &&
      rawPass.toLowerCase() === DEMO_SHELTER_ACCESS.passphrase
    ) {
      const next: ShelterSession = {
        shelterName: DEMO_SHELTER_ACCESS.shelterName,
        organisationCode: trimmedCode,
        signedInAt: new Date().toISOString(),
      }
      persistSession(next)
      setSession(next)
      return { ok: true }
    }

    return {
      ok: false,
      error: 'Those shelter credentials were not recognised. Register your organisation if you are new.',
    }
  }

  const signUp = (input: SignUpInput) => {
    const shelterName = input.shelterName.trim()
    const code = input.code.trim().toUpperCase()
    const passphrase = input.passphrase.trim()

    if (shelterName.length < 2) {
      return { ok: false, error: 'Enter your shelter or organisation name.' }
    }
    if (!/^[A-Z0-9-]{4,24}$/.test(code)) {
      return {
        ok: false,
        error: 'Organisation code must be 4–24 characters using letters, numbers, or hyphens.',
      }
    }
    if (passphrase.length < 4) {
      return { ok: false, error: 'Choose a passphrase with at least 4 characters.' }
    }
    if (
      code === DEMO_SHELTER_ACCESS.code ||
      accounts.some((acc) => acc.organisationCode === code)
    ) {
      return {
        ok: false,
        error: 'That organisation code is already registered. Try signing in or pick another code.',
      }
    }

    const newAccount: StoredShelterAccount = {
      shelterName,
      organisationCode: code,
      passphraseDigest: digestPassphrase(passphrase),
      createdAt: new Date().toISOString(),
    }

    const updatedAccounts = [...accounts, newAccount]
    setAccounts(updatedAccounts)
    writeJson(ACCOUNTS_STORAGE_KEY, updatedAccounts)

    const next: ShelterSession = {
      shelterName,
      organisationCode: code,
      signedInAt: newAccount.createdAt,
    }
    persistSession(next)
    setSession(next)
    return { ok: true }
  }

  const signOut = () => {
    try {
      window.sessionStorage.removeItem(SESSION_KEY)
    } catch {
      // Ignore storage errors.
    }
    setSession(null)
  }

  const value: ShelterAuthValue = {
    session,
    isAuthenticated: session !== null,
    registeredSheltersCount: accounts.length,
    signIn,
    signUp,
    signOut,
  }

  return createElement(ShelterAuthContext.Provider, { value }, children)
}

export function useShelterAuth(): ShelterAuthValue {
  const ctx = useContext(ShelterAuthContext)
  if (!ctx) {
    throw new Error('useShelterAuth must be used inside ShelterAuthProvider')
  }
  return ctx
}
