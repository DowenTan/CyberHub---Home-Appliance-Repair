import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  'https://vmyqaamoejjkwfahbpxr.supabase.co';

// Browser client strictly uses publishable/anon key only.
// Service role or secret keys must NEVER be referenced or fallbacked in client source.
const SUPABASE_ANON_KEY =
  (typeof import.meta !== 'undefined' &&
    (import.meta.env?.VITE_SUPABASE_ANON_KEY || import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY)) ||
  'sb_publishable_KDpo2abLv6ZYQjzwYX2eew_tcquPdeT';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

export async function verifyCurrentPassword(user, password) {
  const verifier = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
      storageKey: 'cyberhub-verify-' + crypto.randomUUID() },
  });
  const { data, error } = await verifier.auth.signInWithPassword({ email: user.email, password });
  if (error) throw error;
  try {
    if (data.user?.id !== user.id) throw new Error('Could not verify the signed-in account.');
  } finally {
    await verifier.auth.signOut({ scope: 'local' });
  }
}
