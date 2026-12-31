import type { Session } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue } from "./authContext";
import type { MeResponse } from "./meApi";

// Minimal hook harness so we can execute the real AuthProvider lifecycle in
// Node Vitest without adding jsdom or @testing-library/react.
const hookHarness = vi.hoisted(() => {
  type Slot = {
    value?: unknown;
    deps?: readonly unknown[];
    cleanup?: (() => void) | void;
  };

  let slots: Slot[] = [];
  let cursor = 0;
  let pendingEffects: Array<{ index: number; effect: () => (() => void) | void }> = [];
  let stateSetCount = 0;
  let isUnmounted = false;
  let renderFn: (() => { props: { value: AuthContextValue } }) | null = null;
  let latestValue: AuthContextValue | null = null;

  function depsEqual(
    prev: readonly unknown[] | undefined,
    next: readonly unknown[] | undefined,
  ) {
    if (!prev || !next || prev.length !== next.length) return false;
    return prev.every((item, index) => Object.is(item, next[index]));
  }

  function render() {
    if (!renderFn || isUnmounted) return;
    cursor = 0;
    pendingEffects = [];
    const element = renderFn();
    latestValue = element.props.value;

    const toRun = [...pendingEffects];
    pendingEffects = [];
    for (const item of toRun) {
      const slot = slots[item.index];
      if (slot?.cleanup) {
        slot.cleanup();
      }
      const cleanup = item.effect();
      if (slots[item.index]) {
        slots[item.index]!.cleanup = cleanup;
      }
    }
  }

  return {
    reset() {
      slots = [];
      cursor = 0;
      pendingEffects = [];
      stateSetCount = 0;
      isUnmounted = false;
      renderFn = null;
      latestValue = null;
    },
    mount(fn: () => { props: { value: AuthContextValue } }) {
      renderFn = fn;
      render();
    },
    unmount() {
      isUnmounted = true;
      for (const slot of slots) {
        if (slot?.cleanup) {
          slot.cleanup();
          slot.cleanup = undefined;
        }
      }
    },
    rerender: render,
    getValue(): AuthContextValue {
      if (!latestValue) throw new Error("Provider has not rendered yet.");
      return latestValue;
    },
    getStateSetCount: () => stateSetCount,
    resetStateSetCount: () => {
      stateSetCount = 0;
    },
    useState<T>(initial: T | (() => T)) {
      const index = cursor++;
      if (!slots[index]) {
        slots[index] = {
          value: typeof initial === "function" ? (initial as () => T)() : initial,
        };
      }
      const setState = (next: T | ((prev: T) => T)) => {
        stateSetCount += 1;
        if (isUnmounted) return;
        const current = slots[index]!.value as T;
        const computed =
          typeof next === "function" ? (next as (prev: T) => T)(current) : next;
        if (!Object.is(current, computed)) {
          slots[index]!.value = computed;
          render();
        }
      };
      return [slots[index]!.value as T, setState] as const;
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!slots[index]) {
        slots[index] = { value: { current: initial } };
      }
      return slots[index]!.value as { current: T };
    },
    useMemo<T>(factory: () => T, deps: readonly unknown[]) {
      const index = cursor++;
      const slot = slots[index];
      if (!slot || !depsEqual(slot.deps, deps)) {
        slots[index] = { value: factory(), deps };
      }
      return slots[index]!.value as T;
    },
    useCallback<T extends (...args: never[]) => unknown>(
      fn: T,
      deps: readonly unknown[],
    ) {
      const index = cursor++;
      const slot = slots[index];
      if (!slot || !depsEqual(slot.deps, deps)) {
        slots[index] = { value: fn, deps };
      }
      return slots[index]!.value as T;
    },
    useEffect(effect: () => (() => void) | void, deps: readonly unknown[]) {
      const index = cursor++;
      const slot = slots[index];
      if (!slot || !depsEqual(slot.deps, deps)) {
        slots[index] = { ...slot, deps };
        pendingEffects.push({ index, effect });
      }
    },
  };
});

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: hookHarness.useState,
    useRef: hookHarness.useRef,
    useMemo: hookHarness.useMemo,
    useCallback: hookHarness.useCallback,
    useEffect: hookHarness.useEffect,
  };
});

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  unsubscribe: vi.fn(),
  fetchMe: vi.fn(),
  authChangeListener: null as
    | ((event: string, session: Session | null) => void)
    | null,
}));

vi.mock("../../lib/supabaseClient", () => ({
  SupabaseClientConfigError: class SupabaseClientConfigError extends Error {},
  getSupabaseClient: () => ({
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
    },
  }),
}));

vi.mock("./meApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./meApi")>();
  return {
    ...actual,
    fetchMe: mocks.fetchMe,
  };
});

import { AuthProvider } from "./AuthProvider";

function makeSession(userId = "user-1", accessToken = "token-1"): Session {
  return {
    access_token: accessToken,
    refresh_token: "refresh-1",
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: userId,
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: "2026-01-01T00:00:00.000Z",
      email: "parent@example.com",
      email_confirmed_at: "2026-01-01T00:00:00.000Z",
    },
  };
}

const sampleMe: MeResponse = {
  user: { id: "user-1", email: "parent@example.com", emailConfirmed: true },
  memberships: [{ familyId: "fam-1", familyName: "Family One", role: "owner" }],
  activeFamily: { id: "fam-1", name: "Family One", role: "owner" },
  babies: [{ id: "baby-1", name: "Aarav" }],
};

async function flushMicrotasks(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  hookHarness.reset();
  mocks.authChangeListener = null;
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.onAuthStateChange.mockImplementation((listener) => {
    mocks.authChangeListener = listener;
    return {
      data: {
        subscription: {
          unsubscribe: mocks.unsubscribe,
        },
      },
    };
  });
});

describe("AuthProvider lifecycle", () => {
  it("restores an existing Supabase session on initial mount and loads /api/me", async () => {
    const session = makeSession("user-1", "restored-token");
    mocks.getSession.mockResolvedValue({ data: { session }, error: null });
    mocks.fetchMe.mockResolvedValue(sampleMe);

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    expect(hookHarness.getValue().status).toBe("loading");

    await flushMicrotasks();

    expect(mocks.getSession).toHaveBeenCalledOnce();
    expect(mocks.fetchMe).toHaveBeenCalledWith(
      "restored-token",
      expect.objectContaining({ familyId: null }),
    );
    expect(hookHarness.getValue().status).toBe("ready");
    expect(hookHarness.getValue().activeFamily).toEqual(sampleMe.activeFamily);
    expect(hookHarness.getValue().activeBaby).toEqual(sampleMe.babies[0]);
  });

  it("handles a missing session without calling /api/me", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    await flushMicrotasks();

    expect(hookHarness.getValue().status).toBe("unauthenticated");
    expect(hookHarness.getValue().session).toBeNull();
    expect(hookHarness.getValue().me).toBeNull();
    expect(mocks.fetchMe).not.toHaveBeenCalled();
  });

  it("handles SIGNED_IN and SIGNED_OUT auth state events", async () => {
    mocks.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });
    mocks.fetchMe.mockResolvedValue(sampleMe);

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    await flushMicrotasks();
    expect(hookHarness.getValue().status).toBe("unauthenticated");

    mocks.authChangeListener?.("SIGNED_IN", makeSession("user-1", "jwt-new"));
    await flushMicrotasks();

    expect(mocks.fetchMe).toHaveBeenCalledWith(
      "jwt-new",
      expect.objectContaining({ familyId: null }),
    );
    expect(hookHarness.getValue().status).toBe("ready");
    expect(hookHarness.getValue().activeFamily?.id).toBe("fam-1");

    mocks.authChangeListener?.("SIGNED_OUT", null);
    await flushMicrotasks();

    expect(hookHarness.getValue().status).toBe("unauthenticated");
    expect(hookHarness.getValue().session).toBeNull();
    expect(hookHarness.getValue().me).toBeNull();
    expect(hookHarness.getValue().activeFamily).toBeNull();
    expect(hookHarness.getValue().activeBaby).toBeNull();
  });

  it("unsubscribes from onAuthStateChange and aborts active /api/me on unmount", async () => {
    let capturedSignal: AbortSignal | undefined;
    mocks.getSession.mockResolvedValue({
      data: { session: makeSession() },
      error: null,
    });
    mocks.fetchMe.mockImplementation((_token, options) => {
      capturedSignal = options?.signal;
      return new Promise(() => {});
    });

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    await flushMicrotasks();

    expect(capturedSignal?.aborted).toBe(false);

    hookHarness.unmount();

    expect(mocks.unsubscribe).toHaveBeenCalledOnce();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("ignores stale /api/me responses after SIGNED_OUT", async () => {
    let resolveMe!: (value: MeResponse) => void;
    let capturedSignal: AbortSignal | undefined;

    mocks.getSession.mockResolvedValue({
      data: { session: makeSession("user-1", "jwt-1") },
      error: null,
    });
    mocks.fetchMe.mockImplementation((_token, options) => {
      capturedSignal = options?.signal;
      return new Promise<MeResponse>((resolve) => {
        resolveMe = resolve;
      });
    });

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    await flushMicrotasks();

    mocks.authChangeListener?.("SIGNED_OUT", null);
    await flushMicrotasks();
    expect(capturedSignal?.aborted).toBe(true);
    expect(hookHarness.getValue().status).toBe("unauthenticated");

    resolveMe(sampleMe);
    await flushMicrotasks();

    expect(hookHarness.getValue().status).toBe("unauthenticated");
    expect(hookHarness.getValue().me).toBeNull();
    expect(hookHarness.getValue().activeFamily).toBeNull();
  });

  it("ignores stale /api/me responses resolving after unmount", async () => {
    let resolveMe!: (value: MeResponse) => void;

    mocks.getSession.mockResolvedValue({
      data: { session: makeSession("user-1", "jwt-1") },
      error: null,
    });
    mocks.fetchMe.mockImplementation(
      () =>
        new Promise<MeResponse>((resolve) => {
          resolveMe = resolve;
        }),
    );

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    await flushMicrotasks();

    hookHarness.unmount();
    hookHarness.resetStateSetCount();

    resolveMe(sampleMe);
    await flushMicrotasks();

    expect(hookHarness.getStateSetCount()).toBe(0);
  });

  it.each([
    {
      name: "getSession returns an error",
      setup: () =>
        mocks.getSession.mockResolvedValue({
          data: { session: null },
          error: { message: "Internal storage error secret-value" },
        }),
    },
    {
      name: "getSession rejects",
      setup: () =>
        mocks.getSession.mockRejectedValue(
          new Error("Network crash secret-value"),
        ),
    },
  ])("handles failed session restoration safely when $name", async ({ setup }) => {
    setup();

    hookHarness.mount(
      () =>
        AuthProvider({ children: null }) as unknown as {
          props: { value: AuthContextValue };
        },
    );
    await flushMicrotasks();

    expect(hookHarness.getValue().status).toBe("unauthenticated");
    expect(hookHarness.getValue().session).toBeNull();
    expect(hookHarness.getValue().errorMessage).toBe(
      "Unable to restore your session. Please sign in.",
    );
    expect(hookHarness.getValue().errorMessage).not.toContain("secret-value");
    expect(mocks.fetchMe).not.toHaveBeenCalled();
  });
});
