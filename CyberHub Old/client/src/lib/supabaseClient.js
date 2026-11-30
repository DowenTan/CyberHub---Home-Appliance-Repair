import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  'https://vmyqaamoejjkwfahbpxr.supabase.co';

// In browser environments, Supabase requires the publishable/anon key.
// Secret keys (sb_secret_...) are rejected by Supabase Edge API Gateway with HTTP 401 when called from a browser.
const SUPABASE_KEY =
  (typeof import.meta !== 'undefined' &&
    (import.meta.env?.VITE_SUPABASE_ANON_KEY ||
      import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
      import.meta.env?.VITE_SUPABASE_SERVICE_ROLE_KEY ||
      import.meta.env?.VITE_SUPABASE_SECRET_KEY)) ||
  'sb_publishable_KDpo2abLv6ZYQjzwYX2eew_tcquPdeT';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});
