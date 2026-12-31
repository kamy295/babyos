import { describe, expect, it, vi } from "vitest";

const createClientMock = vi.hoisted(() =>
  vi.fn(() => ({ auth: { getSession: vi.fn() } })),
);

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

import {
  SupabaseClientConfigError,
  createBrowserSupabaseClient,
  readSupabaseClientConfig,
} from "./supabaseClient";

describe("supabaseClient", () => {
  it("reads trimmed VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY", () => {
    expect(
      readSupabaseClientConfig({
        VITE_SUPABASE_URL: "  https://example.supabase.co  ",
        VITE_SUPABASE_PUBLISHABLE_KEY: "  sb_publishable_test  ",
      }),
    ).toEqual({
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_test",
    });
  });

  it("throws a safe configuration error when env vars are missing", () => {
    expect(() =>
      readSupabaseClientConfig({
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_secret_value",
      }),
    ).toThrow(SupabaseClientConfigError);

    try {
      readSupabaseClientConfig({
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_secret_value",
      });
    } catch (error) {
      expect((error as Error).message).not.toContain(
        "sb_publishable_secret_value",
      );
    }
  });

  it("creates a browser client with SDK-managed persistent sessions and auto-refresh", () => {
    createBrowserSupabaseClient({
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_test",
    });

    expect(createClientMock).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "sb_publishable_test",
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      },
    );
  });
});
