import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type UserSupabaseClient = SupabaseClient;

export class SupabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupabaseConfigError";
  }
}

export function createUserSupabaseClient(
  accessToken: string,
): UserSupabaseClient {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!supabaseUrl || !supabasePublishableKey) {
    throw new SupabaseConfigError(
      "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY environment variables.",
    );
  }

  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
