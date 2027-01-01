const { getBabyEvents, getFamilyNotes } = vi.hoisted(() => ({
  getBabyEvents: vi.fn(),
  getFamilyNotes: vi.fn(),
}));

vi.mock("../repositories/notes.repository", () => ({ getFamilyNotes }));
vi.mock("../repositories/events.repository", () => ({ getBabyEvents }));

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GEMINI_MAX_ATTEMPTS,
  GEMINI_REQUEST_TIMEOUT_MS,
  GEMINI_TOTAL_DEADLINE_MS,
  generateWithRetry,
} from "./ai";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("generateWithRetry", () => {
  it("exports the expected default timeout, deadline, and attempt limits", () => {
    expect(GEMINI_REQUEST_TIMEOUT_MS).toBe(15_000);
    expect(GEMINI_TOTAL_DEADLINE_MS).toBe(30_000);
    expect(GEMINI_MAX_ATTEMPTS).toBe(3);
  });

  it("retries a transient 503 error and succeeds", async () => {
    vi.useFakeTimers();

    const operation = vi
      .fn<(signal: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce("success");

    const result = generateWithRetry(operation, { random: () => 1 });

    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe("success");
    expect(operation).toHaveBeenCalledTimes(2);
    expect(operation.mock.calls[0]?.[0]).toBeInstanceOf(AbortSignal);
    expect(operation.mock.calls[1]?.[0]).toBeInstanceOf(AbortSignal);
  });

  it("does not retry a non-retryable 400 error", async () => {
    const error = Object.assign(new Error("Bad request"), {
      status: 400,
    });

    const operation = vi.fn().mockRejectedValue(error);

    await expect(generateWithRetry(operation)).rejects.toBe(error);

    expect(operation).toHaveBeenCalledOnce();
  });

  it("does not retry when Gemini quota is exceeded", async () => {
    const error = Object.assign(new Error("Quota exceeded for this API"), {
      status: 429,
    });

    const operation = vi.fn().mockRejectedValue(error);

    await expect(generateWithRetry(operation)).rejects.toBe(error);

    expect(operation).toHaveBeenCalledOnce();
  });

  it("does not retry RESOURCE_EXHAUSTED errors even with retryable status", async () => {
    const error = Object.assign(new Error("RESOURCE_EXHAUSTED: limit reached"), {
      status: 429,
    });

    const operation = vi.fn().mockRejectedValue(error);

    await expect(generateWithRetry(operation)).rejects.toBe(error);

    expect(operation).toHaveBeenCalledOnce();
  });

  it("stops after three attempts with exponential backoff delays when random returns 1", async () => {
    vi.useFakeTimers();

    const error = Object.assign(new Error("Service unavailable"), {
      status: 503,
    });

    const operation = vi.fn().mockRejectedValue(error);

    const result = generateWithRetry(operation, { random: () => 1 });
    const rejection = expect(result).rejects.toBe(error);

    // Initial attempt happens immediately.
    expect(operation).toHaveBeenCalledTimes(1);

    // First retry after 1 second.
    await vi.advanceTimersByTimeAsync(999);
    expect(operation).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(operation).toHaveBeenCalledTimes(2);

    // No retry before the second delay completes.
    await vi.advanceTimersByTimeAsync(1999);
    expect(operation).toHaveBeenCalledTimes(2);

    // Third and final attempt after another 2 seconds.
    await vi.advanceTimersByTimeAsync(1);

    await rejection;
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("applies jitter to exponential backoff delays", async () => {
    vi.useFakeTimers();

    const error = Object.assign(new Error("Too many requests"), {
      status: 429,
    });
    const operation = vi.fn().mockRejectedValue(error);

    // random() = 0 -> half of exponential base (500ms, then 1000ms).
    const result = generateWithRetry(operation, { random: () => 0 });
    const rejection = expect(result).rejects.toBe(error);

    expect(operation).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(499);
    expect(operation).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(operation).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(999);
    expect(operation).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);

    await rejection;
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("aborts a hung attempt at the per-attempt timeout and retries if deadline allows", async () => {
    vi.useFakeTimers();

    let firstSignal: AbortSignal | undefined;
    const operation = vi.fn((signal: AbortSignal) => {
      if (operation.mock.calls.length === 1) {
        firstSignal = signal;
        return new Promise<string>(() => {
          // Intentionally never settles.
        });
      }
      return Promise.resolve("recovered");
    });

    const promise = generateWithRetry(operation, { random: () => 1 });

    expect(operation).toHaveBeenCalledTimes(1);
    expect(firstSignal?.aborted).toBe(false);

    // Per-attempt timeout fires at 15,000ms and aborts the first request.
    await vi.advanceTimersByTimeAsync(GEMINI_REQUEST_TIMEOUT_MS);
    expect(firstSignal?.aborted).toBe(true);
    expect(operation).toHaveBeenCalledTimes(1);

    // Retry waits 1,000ms (with random = 1) before starting attempt 2.
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toBe("recovered");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("enforces the overall deadline across hung attempts and retry waits", async () => {
    vi.useFakeTimers();

    const signals: AbortSignal[] = [];
    const operation = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>(() => {
        // Intentionally never settles.
      });
    });

    const promise = generateWithRetry(operation, { random: () => 1 });
    const rejection = expect(promise).rejects.toThrow(
      `overall deadline of ${GEMINI_TOTAL_DEADLINE_MS}ms`,
    );

    // Attempt 1 times out at 15,000ms -> backoff 1,000ms -> attempt 2 starts at 16,000ms.
    await vi.advanceTimersByTimeAsync(GEMINI_REQUEST_TIMEOUT_MS);
    expect(signals[0]?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(operation).toHaveBeenCalledTimes(2);
    expect(signals[1]?.aborted).toBe(false);

    // Overall deadline fires at 30,000ms total (14,000ms into attempt 2).
    await vi.advanceTimersByTimeAsync(13_999);
    expect(signals[1]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[1]?.aborted).toBe(true);

    await rejection;
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("cancels a retry wait when the overall deadline expires before the backoff completes", async () => {
    vi.useFakeTimers();

    const operation = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      throw Object.assign(new Error("Temporary outage"), { status: 503 });
    });

    const promise = generateWithRetry(operation, {
      attemptTimeoutMs: 500,
      totalDeadlineMs: 800,
      baseDelayMs: 1_000,
      random: () => 1,
    });
    const rejection = expect(promise).rejects.toThrow(
      "overall deadline of 800ms",
    );

    // Attempt 1 fails at 250ms and enters a 1,000ms retry wait.
    await vi.advanceTimersByTimeAsync(250);
    expect(operation).toHaveBeenCalledTimes(1);

    // Remaining deadline is 550ms; retry wait is cancelled at 800ms total.
    await vi.advanceTimersByTimeAsync(550);
    await rejection;
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
