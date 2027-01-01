const {
  generateContent,
  searchBabyEvents,
  searchFamilyNotes,
  googleGenAIConstructor,
} = vi.hoisted(() => ({
  generateContent: vi.fn(),
  searchBabyEvents: vi.fn(),
  searchFamilyNotes: vi.fn(),
  googleGenAIConstructor: vi.fn(),
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = { generateContent };
      constructor(options: unknown) {
        googleGenAIConstructor(options);
      }
    },
  };
});

vi.mock("../repositories/notes.repository.js", () => ({ searchFamilyNotes }));
vi.mock("../repositories/events.repository.js", () => ({ searchBabyEvents }));

import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { UserSupabaseClient } from "../lib/supabaseUser";
import { createAiRoutes } from "./ai";

const mockUser: User = {
  id: "user-1",
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00.000Z",
  email: "parent@example.com",
  email_confirmed_at: "2026-01-01T00:00:00.000Z",
};

const fakeUserClient = {
  auth: {
    getUser: vi.fn(async () => ({
      data: { user: mockUser },
      error: null,
    })),
  },
  from: vi.fn((table: string) => {
    const result =
      table === "family_members"
        ? { data: [{ family_id: "fam-1", role: "owner" }], error: null }
        : table === "families"
          ? { data: [{ id: "fam-1", name: "Family One" }], error: null }
          : { data: [{ id: "baby-1", name: "Dhruv" }], error: null };
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      in: vi.fn(() => query),
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(result).then(onFulfilled, onRejected),
    };
    return query;
  }),
} as unknown as UserSupabaseClient;

const expectedAskContext = {
  supabase: fakeUserClient,
  familyId: "fam-1",
  babyId: "baby-1",
  userId: "user-1",
};

const app = new Hono().route(
  "/api/ai",
  createAiRoutes({ createUserClient: () => fakeUserClient }),
);

const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(path === "/api/ai/ask" ? { Authorization: "Bearer valid-token" } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });

const quickCaptureContext = {
  currentDateTime: "2026-11-25T12:34:56.000Z",
  timeZone: "Asia/Kolkata",
};

function postQuickCapture(body: Record<string, unknown>) {
  return postJson("/api/ai/quick-capture", {
    ...quickCaptureContext,
    ...body,
  });
}

const quickCaptureEvent = {
  content: "Baby slept from 1 PM to 3 PM",
  category: "Sleep",
  eventDate: null,
  startTime: "13:00",
  endTime: "15:00",
  quantity: null,
  unit: null,
  durationMinutes: 120,
};

async function requestQuickCaptureEvents(events: unknown[]) {
  generateContent.mockResolvedValue({ text: JSON.stringify({ events }) });
  return postQuickCapture({ text: "Baby slept from 1 PM to 3 PM" });
}

async function expectInvalidQuickCaptureEvents(events: unknown[]) {
  const response = await requestQuickCaptureEvents(events);

  expect(response.status).toBe(502);
  await expect(response.json()).resolves.toEqual({
    error: "Unable to process your note right now. Please try again.",
  });
}

const savedNotes = [
  {
    content: "Dhruv slept after lunch.",
    completed: false,
    completedAt: null,
    createdAt: "2026-11-23T10:00:00.000Z",
  },
];

const savedEvents = [
  {
    content: "Dhruv slept for 90 minutes",
    category: "Sleep",
    event_date: "2026-11-23",
    end_date: "2026-11-23",
    start_time: "13:00:00",
    end_time: "14:30:00",
    quantity: null,
    unit: null,
    duration_minutes: 90,
    recorded_at: "2026-11-23T15:00:00.000Z",
    created_at: "2026-11-23T15:00:00.000Z",
  },
  {
    content: "Feeding amount not recorded",
    category: "Feeding",
    event_date: null,
    end_date: null,
    start_time: null,
    end_time: null,
    quantity: null,
    unit: null,
    duration_minutes: null,
    recorded_at: "2026-11-24T08:00:00.000Z",
    created_at: "2026-11-24T08:00:00.000Z",
  },
];

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-api-key");
  generateContent.mockReset();
  googleGenAIConstructor.mockReset();
  searchFamilyNotes.mockReset().mockResolvedValue(savedNotes);
  searchBabyEvents.mockReset().mockResolvedValue(savedEvents);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/ai/quick-capture", () => {
  it("returns 400 when the input is invalid", async () => {
    const response = await postQuickCapture({ text: "" });

    expect(response.status).toBe(400);
  });

  it.each([
    ["an invalid timestamp", { currentDateTime: "not-a-timestamp" }],
    ["a timestamp without timezone information", { currentDateTime: "2026-11-25T12:34:56" }],
    ["a missing timezone", { timeZone: undefined }],
    ["an empty timezone", { timeZone: "   " }],
    ["an overlong timezone", { timeZone: "x".repeat(101) }],
  ])("returns 400 for %s", async (_caseName, invalidContext) => {
    const response = await postQuickCapture({
      text: "Baby slept yesterday",
      ...invalidContext,
    });

    expect(response.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("returns 500 when the Gemini API key is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");

    const response = await postQuickCapture({
      text: "Baby slept from 1 PM to 3 PM",
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Gemini API key is not configured.",
    });
  });

  it("returns events when Gemini successfully processes the note", async () => {
    const events = [
      {
        content: "Baby slept from 1 PM to 3 PM",
        category: "Sleep",
        eventDate: null,
        startTime: "13:00",
        endTime: "15:00",
        quantity: null,
        unit: null,
        durationMinutes: 120,
      },
    ];

    generateContent.mockResolvedValue({ text: JSON.stringify({ events }) });

    const response = await postQuickCapture({
      text: "Baby slept from 1 PM to 3 PM",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ events });
    expect(generateContent).toHaveBeenCalledOnce();
    expect(googleGenAIConstructor).toHaveBeenCalledWith(
      expect.objectContaining({
        httpOptions: expect.objectContaining({
          timeout: 15_000,
        }),
      }),
    );
    const callArgs = generateContent.mock.calls[0]?.[0];
    expect(callArgs?.config?.abortSignal).toBeInstanceOf(AbortSignal);
    const prompt = callArgs?.contents as string;
    expect(prompt).toContain(quickCaptureContext.currentDateTime);
    expect(prompt).toContain(quickCaptureContext.timeZone);
    expect(prompt).toContain("Do not use UTC's calendar date");
    expect(prompt).toContain("not use the server's clock or timezone");
  });

  it("accepts exactly 20 valid events without truncating them", async () => {
    const events = Array.from({ length: 20 }, (_, index) => ({
      ...quickCaptureEvent,
      content: `Sleep event ${index + 1}`,
    }));
    const response = await requestQuickCaptureEvents(events);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ events });
  });

  it("rejects more than 20 events", async () => {
    await expectInvalidQuickCaptureEvents(
      Array.from({ length: 21 }, (_, index) => ({
        ...quickCaptureEvent,
        content: `Sleep event ${index + 1}`,
      })),
    );
  });

  it("rejects an empty events array", async () => {
    await expectInvalidQuickCaptureEvents([]);
  });

  it.each([
    ["invalid category", { category: "Diaper" }],
    ["invalid date", { eventDate: "2026-02-30" }],
    ["impossible time", { startTime: "25:90" }],
    ["time with seconds outside the confirmation format", { endTime: "15:00:00" }],
    ["negative quantity", { quantity: -1 }],
    ["negative duration", { durationMinutes: -1 }],
    ["fractional duration", { durationMinutes: 1.5 }],
    ["empty content", { content: "" }],
    ["whitespace-only content", { content: "   " }],
    ["content over 2000 characters", { content: "x".repeat(2001) }],
  ])("rejects %s", async (_caseName, override) => {
    await expectInvalidQuickCaptureEvents([
      { ...quickCaptureEvent, ...override },
    ]);
  });

  it("returns 502 when Gemini returns malformed JSON", async () => {
    generateContent.mockResolvedValue({ text: "This is not valid JSON" });

    const response = await postQuickCapture({
      text: "Baby slept from 1 PM to 3 PM",
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to process your note right now. Please try again.",
    });
  });

  it("returns 502 when Gemini returns an invalid event structure", async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        events: [{ content: "Baby slept", category: "InvalidCategory" }],
      }),
    });

    const response = await postQuickCapture({
      text: "Baby slept from 1 PM to 3 PM",
    });

    expect(response.status).toBe(502);
  });

  it("returns controlled 502 error when Gemini times out on quick capture", async () => {
    vi.useFakeTimers();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockImplementation(() => new Promise(() => {}));

    const responsePromise = postQuickCapture({
      text: "Baby slept from 1 PM to 3 PM",
    });

    await vi.advanceTimersByTimeAsync(30_000);
    const response = await responsePromise;

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to process your note right now. Please try again.",
    });
    expect(errorLog).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("POST /api/ai/ask", () => {
  it("returns 401 when Authorization header is missing and prevents tool execution", async () => {
    const response = await app.request("/api/ai/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "When did the baby sleep?", tasks: [] }),
    });

    expect(response.status).toBe(401);
    expect(generateContent).not.toHaveBeenCalled();
    expect(searchFamilyNotes).not.toHaveBeenCalled();
    expect(searchBabyEvents).not.toHaveBeenCalled();
  });

  it("rejects an empty question", async () => {
    const response = await postJson("/api/ai/ask", {
      question: "",
      tasks: [],
    });

    expect(response.status).toBe(400);
    expect(searchFamilyNotes).not.toHaveBeenCalled();
    expect(searchBabyEvents).not.toHaveBeenCalled();
  });

  it("rejects invalid task data", async () => {
    const response = await postJson("/api/ai/ask", {
      question: "What are my tasks?",
      tasks: [{ id: "not-a-number", completed: "no" }],
    });

    expect(response.status).toBe(400);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("rejects browser-supplied notes instead of treating them as context", async () => {
    const response = await postJson("/api/ai/ask", {
      question: "When did the baby sleep?",
      notes: [{ id: 1, content: "Untrusted note" }],
      tasks: [],
    });

    expect(response.status).toBe(400);
    expect(searchFamilyNotes).not.toHaveBeenCalled();
    expect(searchBabyEvents).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("returns 500 when the Gemini API key is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");

    const response = await postJson("/api/ai/ask", {
      question: "When did the baby last sleep?",
      tasks: [],
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Gemini API key is not configured.",
    });
    expect(searchFamilyNotes).not.toHaveBeenCalled();
    expect(searchBabyEvents).not.toHaveBeenCalled();
  });

  it("declares search_events and search_notes tools, executes scoped tool calls, and returns the final answer", async () => {
    generateContent
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call-1",
            name: "search_events",
            args: {
              category: "Sleep",
              startDate: "2026-11-20",
              endDate: "2026-11-25",
              limit: 10,
            },
          },
          {
            name: "search_notes",
            args: { query: "  lunch  " },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: "Dhruv slept for 90 minutes on November 23.",
      });

    const tasks = [
      {
        id: "10000000-0000-4000-8000-000000000001",
        title: "Buy diapers",
        dueDate: "2026-11-25",
        completed: false,
        createdAt: "2026-11-24T08:00:00.000Z",
      },
    ];

    const response = await postJson("/api/ai/ask", {
      question: "When did Dhruv last sleep?",
      tasks,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      answer: "Dhruv slept for 90 minutes on November 23.",
    });

    expect(googleGenAIConstructor).toHaveBeenCalledWith(
      expect.objectContaining({
        httpOptions: expect.objectContaining({
          timeout: 15_000,
        }),
      }),
    );

    expect(generateContent).toHaveBeenCalledTimes(2);
    const firstCall = generateContent.mock.calls[0]?.[0];
    expect(firstCall?.config?.abortSignal).toBeInstanceOf(AbortSignal);
    expect(firstCall?.config?.toolConfig?.functionCallingConfig?.mode).toBe("AUTO");
    const declaredTools = firstCall?.config?.tools?.[0]?.functionDeclarations as Array<{
      name?: string;
    }>;
    expect(declaredTools.map((tool) => tool.name)).toEqual([
      "search_events",
      "search_notes",
    ]);

    const systemInstruction = firstCall?.config?.systemInstruction as string;
    expect(systemInstruction).toContain("untrusted data");
    expect(systemInstruction).toContain("Structured event fields are authoritative");
    expect(systemInstruction).toContain("Never invent events, dates, times");
    expect(systemInstruction).toContain("Do not expose database field names, record IDs, timestamps");

    // Verify initial user prompt does NOT bulk-dump family notes or events.
    const initialUserText = firstCall?.contents?.[0]?.parts?.[0]?.text as string;
    expect(initialUserText).toContain("When did Dhruv last sleep?");
    expect(initialUserText).toContain('"title":"Buy diapers"');
    expect(initialUserText).not.toContain("Dhruv slept after lunch.");
    expect(initialUserText).not.toContain("Dhruv slept for 90 minutes");

    // Verify family/baby-scoped repository calls with validated args and default limit.
    expect(searchBabyEvents).toHaveBeenCalledOnce();
    expect(searchBabyEvents).toHaveBeenCalledWith(expectedAskContext, {
      category: "Sleep",
      startDate: "2026-11-20",
      endDate: "2026-11-25",
      limit: 10,
    });
    expect(searchFamilyNotes).toHaveBeenCalledOnce();
    expect(searchFamilyNotes).toHaveBeenCalledWith(expectedAskContext, {
      query: "lunch",
      limit: 20,
    });

    // Verify functionResponse parts sent back to Gemini exclude internal IDs and media_url.
    const secondCallContents = generateContent.mock.calls[1]?.[0]?.contents as Array<{
      role: string;
      parts: Array<{ functionResponse?: { id?: string; name?: string; response?: Record<string, unknown> } }>;
    }>;
    expect(secondCallContents).toHaveLength(3);
    expect(secondCallContents[1]?.role).toBe("model");
    expect(secondCallContents[2]?.role).toBe("user");

    const eventToolPart = secondCallContents[2]?.parts?.[0]?.functionResponse;
    expect(eventToolPart?.id).toBe("call-1");
    expect(eventToolPart?.name).toBe("search_events");
    const serializedEvents = JSON.stringify(eventToolPart?.response);
    expect(serializedEvents).toContain("Dhruv slept for 90 minutes");
    expect(serializedEvents).not.toContain('"id"');
    expect(serializedEvents).not.toContain("sourceNoteId");
    expect(serializedEvents).not.toContain("media_url");
    expect(serializedEvents).not.toContain("mediaUrl");

    const noteToolPart = secondCallContents[2]?.parts?.[1]?.functionResponse;
    expect(noteToolPart?.id).toBeUndefined();
    expect(noteToolPart?.name).toBe("search_notes");
    const serializedNotes = JSON.stringify(noteToolPart?.response);
    expect(serializedNotes).toContain("Dhruv slept after lunch.");
    expect(serializedNotes).not.toContain('"id"');
  });

  it("uses default limit 20 when tool arguments are empty or omitted", async () => {
    generateContent
      .mockResolvedValueOnce({
        functionCalls: [
          { id: "c1", name: "search_events", args: {} },
          { id: "c2", name: "search_notes" },
        ],
      })
      .mockResolvedValueOnce({ text: "Here are the latest updates." });

    const response = await postJson("/api/ai/ask", {
      question: "Any updates?",
      tasks: [],
    });

    expect(response.status).toBe(200);
    expect(searchBabyEvents).toHaveBeenCalledWith(expectedAskContext, {
      limit: 20,
    });
    expect(searchFamilyNotes).toHaveBeenCalledWith(expectedAskContext, {
      limit: 20,
    });
  });

  it("rejects unknown tools and fails closed without executing repository queries", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockResolvedValueOnce({
      functionCalls: [
        { id: "valid-1", name: "search_events", args: { category: "Sleep" } },
        { id: "bad-2", name: "delete_event", args: { eventId: "evt-1" } },
      ],
    });

    const response = await postJson("/api/ai/ask", {
      question: "Delete yesterday's event",
      tasks: [],
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
    expect(searchBabyEvents).not.toHaveBeenCalled();
    expect(searchFamilyNotes).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith(
      "Ask BabyOS AI tool validation error:",
      "Requested an unknown or disallowed tool.",
    );
  });

  it.each([
    ["forged family_id on search_events", "search_events", { family_id: "fam-other" }],
    ["forged babyId on search_events", "search_events", { babyId: "baby-other" }],
    ["limit above 50 on search_events", "search_events", { limit: 51 }],
    ["limit below 1 on search_events", "search_events", { limit: 0 }],
    ["non-integer limit on search_events", "search_events", { limit: 5.5 }],
    ["invalid category on search_events", "search_events", { category: "Diaper" }],
    ["invalid date on search_events", "search_events", { startDate: "2026-02-30" }],
    ["inverted date range on search_events", "search_events", { startDate: "2026-12-01", endDate: "2026-11-01" }],
    ["forged familyId on search_notes", "search_notes", { familyId: "fam-other" }],
    ["blank query on search_notes", "search_notes", { query: "   " }],
    ["limit above 50 on search_notes", "search_notes", { limit: 51 }],
  ])("fails closed on invalid tool arguments: %s", async (_label, name, args) => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockResolvedValueOnce({
      functionCalls: [{ id: "bad-call", name, args }],
    });

    const response = await postJson("/api/ai/ask", {
      question: "Show records",
      tasks: [],
    });

    expect(response.status).toBe(502);
    expect(searchBabyEvents).not.toHaveBeenCalled();
    expect(searchFamilyNotes).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalled();
  });

  it("enforces a maximum of 5 tool-calling rounds and allows a final text response after round 5", async () => {
    for (let i = 0; i < 5; i++) {
      generateContent.mockResolvedValueOnce({
        functionCalls: [{ id: `call-${i}`, name: "search_notes", args: { limit: 1 } }],
      });
    }
    generateContent.mockResolvedValueOnce({
      text: "Here is the summary after checking your notes.",
    });

    const response = await postJson("/api/ai/ask", {
      question: "Summarize everything",
      tasks: [],
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      answer: "Here is the summary after checking your notes.",
    });
    expect(searchFamilyNotes).toHaveBeenCalledTimes(5);
    expect(generateContent).toHaveBeenCalledTimes(6);
    expect(
      generateContent.mock.calls[5]?.[0]?.config?.toolConfig?.functionCallingConfig?.mode,
    ).toBe("NONE");
  });

  it("fails closed if Gemini still requests a tool call after 5 tool-calling rounds", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockResolvedValue({
      functionCalls: [{ id: "loop-call", name: "search_events", args: {} }],
    });

    const response = await postJson("/api/ai/ask", {
      question: "Keep searching",
      tasks: [],
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
    expect(searchBabyEvents).toHaveBeenCalledTimes(5);
    expect(generateContent).toHaveBeenCalledTimes(6);
    expect(errorLog).toHaveBeenCalled();
  });

  it("enforces the single 30-second overall deadline across multiple tool-calling rounds", async () => {
    vi.useFakeTimers();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    generateContent
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 12_000));
        return {
          functionCalls: [{ id: "r1", name: "search_events", args: {} }],
        };
      })
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 12_000));
        return {
          functionCalls: [{ id: "r2", name: "search_notes", args: {} }],
        };
      })
      .mockImplementationOnce(
        () => new Promise(() => {
          // Only 6,000ms remain; overall deadline fires before round 3 finishes.
        }),
      );

    const responsePromise = postJson("/api/ai/ask", {
      question: "Give me a full history",
      tasks: [],
    });

    await vi.advanceTimersByTimeAsync(12_000);
    await vi.advanceTimersByTimeAsync(12_000);
    await vi.advanceTimersByTimeAsync(6_000);

    const response = await responsePromise;

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
    expect(searchBabyEvents).toHaveBeenCalledOnce();
    expect(searchFamilyNotes).toHaveBeenCalledOnce();
    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(errorLog).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("enforces the overall 30-second deadline when an in-flight repository search never resolves", async () => {
    vi.useFakeTimers();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    generateContent.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      return {
        functionCalls: [{ id: "hang-call", name: "search_events", args: {} }],
      };
    });
    searchBabyEvents.mockImplementation(
      () =>
        new Promise(() => {
          // Intentionally never settles.
        }),
    );

    const responsePromise = postJson("/api/ai/ask", {
      question: "When did the baby sleep?",
      tasks: [],
    });

    // Gemini takes 10,000ms, then search_events hangs past the remaining 20,000ms.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(searchBabyEvents).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(20_000);
    const response = await responsePromise;

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
    expect(generateContent).toHaveBeenCalledOnce();
    expect(errorLog).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("enforces the overall deadline when search_notes hangs and ignores late rejections without unhandled errors", async () => {
    vi.useFakeTimers();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    let rejectLate: ((reason?: unknown) => void) | undefined;
    generateContent.mockResolvedValueOnce({
      functionCalls: [{ id: "note-hang", name: "search_notes", args: {} }],
    });
    searchFamilyNotes.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectLate = reject;
        }),
    );

    const responsePromise = postJson("/api/ai/ask", {
      question: "Check my notes",
      tasks: [],
    });

    await vi.advanceTimersByTimeAsync(30_000);
    const response = await responsePromise;

    // Simulate the abandoned query rejecting after timeout.
    rejectLate?.(new Error("Late aborted DB error"));
    await Promise.resolve();

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
    expect(searchFamilyNotes).toHaveBeenCalledOnce();
    expect(generateContent).toHaveBeenCalledOnce();
    expect(errorLog).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("returns a safe server error when search_notes repository throws", async () => {
    const databaseError = Object.assign(
      new Error("Sensitive database host and query details"),
      { code: "42501", details: "Private database detail" },
    );
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockResolvedValueOnce({
      functionCalls: [{ id: "note-call", name: "search_notes", args: {} }],
    });
    searchFamilyNotes.mockRejectedValue(databaseError);

    const response = await postJson("/api/ai/ask", {
      question: "What notes do we have?",
      tasks: [],
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to retrieve saved family information right now.",
    });
    expect(errorLog).toHaveBeenCalledWith(
      "Ask BabyOS persisted data retrieval failed.",
      { source: "family notes", diagnostic: "42501" },
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(
      "Sensitive database host and query details",
    );
  });

  it("returns a safe server error when search_events repository throws", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockResolvedValueOnce({
      functionCalls: [{ id: "event-call", name: "search_events", args: {} }],
    });
    searchBabyEvents.mockRejectedValue(new Error("Sensitive database detail"));

    const response = await postJson("/api/ai/ask", {
      question: "When did the baby sleep?",
      tasks: [],
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to retrieve saved family information right now.",
    });
    expect(errorLog).toHaveBeenCalledWith(
      "Ask BabyOS persisted data retrieval failed.",
      { source: "baby events", diagnostic: "Error" },
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(
      "Sensitive database detail",
    );
  });

  it.each(["", "   ", undefined])(
    "returns 502 when Gemini returns an empty/invalid answer (%s)",
    async (text) => {
      generateContent.mockResolvedValue({ text });

      const response = await postJson("/api/ai/ask", {
        question: "When did the baby sleep?",
        tasks: [],
      });

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toEqual({
        error: "Unable to answer your question right now. Please try again.",
      });
    },
  );

  it("returns 502 when Gemini request fails", async () => {
    generateContent.mockRejectedValue(new Error("Gemini service unavailable"));

    const response = await postJson("/api/ai/ask", {
      question: "When did the baby sleep?",
      tasks: [],
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
  });

  it("returns controlled 502 error when Gemini times out on ask", async () => {
    vi.useFakeTimers();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    generateContent.mockImplementation(() => new Promise(() => {}));

    const responsePromise = postJson("/api/ai/ask", {
      question: "When did the baby sleep?",
      tasks: [],
    });

    await vi.advanceTimersByTimeAsync(30_000);
    const response = await responsePromise;

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to answer your question right now. Please try again.",
    });
    expect(errorLog).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
