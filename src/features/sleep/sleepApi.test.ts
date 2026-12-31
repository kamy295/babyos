import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import { completeSleepEvent, createSleepEvent } from "./sleepApi";

const auth: AuthenticatedApiContext = {
  getAccessToken: () => "jwt-sleep",
  familyId: "fam-1",
  babyId: "baby-1",
};

describe("sleepApi", () => {
  it("sends auth, family, and baby headers when creating and completing sessions", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ event: { id: "sleep-1" } }, { status: 201 }),
      )
      .mockResolvedValueOnce(
        Response.json({ message: "Sleep session completed successfully." }),
      );

    const created = await createSleepEvent(
      auth,
      "2026-12-01T01:00:00.000Z",
      null,
      fetcher,
    );
    expect(created).toEqual({
      id: "sleep-1",
      startTime: "2026-12-01T01:00:00.000Z",
      endTime: null,
    });

    const completed = await completeSleepEvent(
      auth,
      created,
      "2026-12-01T02:00:00.000Z",
      fetcher,
    );
    expect(completed.endTime).toBe("2026-12-01T02:00:00.000Z");

    const createHeaders = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(createHeaders.get("Content-Type")).toBe("application/json");
    expect(createHeaders.get("Authorization")).toBe("Bearer jwt-sleep");
    expect(createHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(createHeaders.get("X-Baby-Id")).toBe("baby-1");

    const completeHeaders = new Headers(fetcher.mock.calls[1]?.[1]?.headers);
    expect(completeHeaders.get("Content-Type")).toBe("application/json");
    expect(completeHeaders.get("Authorization")).toBe("Bearer jwt-sleep");
    expect(completeHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(completeHeaders.get("X-Baby-Id")).toBe("baby-1");
  });

  it("extracts structured middleware errors instead of rendering [object Object]", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "BABY_ACCESS_DENIED",
            message: "You do not have access to the requested baby.",
          },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      createSleepEvent(auth, "2026-12-01T01:00:00.000Z", null, fetcher),
    ).rejects.toMatchObject({
      status: 403,
      code: "BABY_ACCESS_DENIED",
      message: "You do not have access to the requested baby.",
    });
  });
});
