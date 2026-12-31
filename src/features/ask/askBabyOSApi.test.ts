import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import { askBabyOS } from "./askBabyOSApi";

const auth: AuthenticatedApiContext = {
  getAccessToken: () => "jwt-ask",
  familyId: "fam-1",
  babyId: "baby-1",
};

describe("Ask BabyOS task context", () => {
  it("sends auth headers and persisted task fields accepted by the backend", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ answer: "You have one pending task." }),
    );

    await expect(
      askBabyOS(
        auth,
        "What is pending?",
        [
          {
            id: "10000000-0000-4000-8000-000000000001",
            legacyId: "7",
            title: "Buy diapers",
            dueDate: "2026-11-26",
            completed: false,
            createdAt: "2026-11-25T08:00:00.000Z",
          },
        ],
        fetcher,
      ),
    ).resolves.toBe("You have one pending task.");

    const request = fetcher.mock.calls[0]?.[1];
    const headers = new Headers(request?.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Authorization")).toBe("Bearer jwt-ask");
    expect(headers.get("X-Family-Id")).toBe("fam-1");
    expect(headers.get("X-Baby-Id")).toBe("baby-1");
    expect(JSON.parse(String(request?.body))).toEqual({
      question: "What is pending?",
      tasks: [
        {
          id: "10000000-0000-4000-8000-000000000001",
          title: "Buy diapers",
          dueDate: "2026-11-26",
          completed: false,
          createdAt: "2026-11-25T08:00:00.000Z",
        },
      ],
    });
  });

  it("normalizes structured middleware errors safely", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "UNAUTHORIZED",
            message: "Invalid or expired token.",
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      askBabyOS(auth, "When did baby sleep?", [], fetcher),
    ).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid or expired token.",
    });
  });
});
