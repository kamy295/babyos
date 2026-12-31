import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export class SupabaseClientConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupabaseClientConfigError";
  }
}

export type SupabaseClientConfig = {
  url: string;
  publishableKey: string;
};

let cachedClient: SupabaseClient | null = null;

export function readSupabaseClientConfig(
  env: {
    VITE_SUPABASE_URL?: string;
    VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  } = import.meta.env,
): SupabaseClientConfig {
  const url = env.VITE_SUPABASE_URL?.trim();
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    throw new SupabaseClientConfigError(
      "Authentication is not configured for this environment.",
    );
  }

  return { url, publishableKey };
}

export function createBrowserSupabaseClient(
  config: SupabaseClientConfig,
): SupabaseClient {
  return createClient(config.url, config.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

export function getSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    cachedClient = createBrowserSupabaseClient(readSupabaseClientConfig());
  }

  return cachedClient;
}
