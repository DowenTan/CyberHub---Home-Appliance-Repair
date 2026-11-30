import 'react-native-url-polyfill/auto'
import 'expo-sqlite/localStorage/install'

import { createClient } from '@supabase/supabase-js'

const supabaseUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL!

const supabasePublishableKey =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!

let passwordClientId = 0
// Separate memory-only sessions must never share the application's storage key.
export function createPasswordClient() {
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `password-check-${++passwordClientId}` },
    global: { fetch: (input, init) => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
    } },
  })
}

export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey,
  {
    global: {
      fetch: (input, init) => {
        const controller = new AbortController()
        const abort = () => controller.abort()
        if (init?.signal?.aborted) controller.abort()
        init?.signal?.addEventListener('abort', abort, { once: true })
        const timer = setTimeout(abort, 15000)
        return fetch(input, { ...init, signal: controller.signal }).finally(() => {
          clearTimeout(timer)
          init?.signal?.removeEventListener('abort', abort)
        })
      },
    },
    auth: {
      experimental: { passkey: true },
      storage: localStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  }
)
