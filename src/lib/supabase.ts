import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Normalize Supabase URL in case NEXT_PUBLIC_SUPABASE_URL includes `/rest/v1/`.
 * `@supabase/supabase-js` appends `/rest/v1` automatically.
 */
export function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!rawUrl || !anonKey) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(normalizeSupabaseUrl(rawUrl), anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return cachedClient;
}
