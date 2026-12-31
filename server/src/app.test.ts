import { describe, expect, it, vi } from "vitest";
import apiHandler from "../../api/index";
import vercelApp, { createHealthApp } from "./app";

describe("Vercel health app", () => {
  const app = createHealthApp();

  it("exposes only the generic GET health endpoint", async () => {
    const response = await app.request("/api/health");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      message: "BabyOS backend is running",
    });
  });

  it("serves health through the Vercel Function", async () => {
    const response = await apiHandler.fetch(
      new Request("https://babyos.example/api/health"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      message: "BabyOS backend is running",
    });
  });

  it("preserves the original health pathname and query parameters", async () => {
    const request = new Request(
      "https://babyos.example/api/health?probe=original&value=1",
    );
    const fetchSpy = vi.spyOn(vercelApp, "fetch");

    try {
      const response = await apiHandler.fetch(request);

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledOnce();
      expect(fetchSpy.mock.calls[0]?.[0]?.url).toBe(request.url);
      expect(
        new URL(fetchSpy.mock.calls[0]?.[0]?.url ?? "").searchParams.get(
          "probe",
        ),
      ).toBe("original");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("returns 404 for an unknown API route", async () => {
    const response = await apiHandler.fetch(
      new Request("https://babyos.example/api/does-not-exist?probe=kept"),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toMatch(/text\/plain/);
  });

  it.each([
    "health/database",
    "captures/confirm",
    "tasks",
    "ai/ask",
    "ai/quick-capture",
  ])("returns 404 for Vercel API path %s", async (path) => {
    const response = await apiHandler.fetch(
      new Request(
        `https://babyos.example/api/${path}`,
      ),
    );

    expect(response.status).toBe(404);
  });

  it.each([
    ["GET", "/api/health/database"],
    ["POST", "/api/ai/quick-capture"],
    ["POST", "/api/captures/confirm"],
    ["GET", "/api/tasks"],
  ])("returns 404 for private route %s %s", async (method, path) => {
    const response = await app.request(path, { method });

    expect(response.status).toBe(404);
  });

  it.each([
    ["GET", "/api/me"],
    ["GET", "/api/notes"],
    ["POST", "/api/notes"],
    ["GET", "/api/events"],
    ["POST", "/api/events"],
    ["PATCH", "/api/events/00000000-0000-4000-8000-000000000001"],
    ["DELETE", "/api/events/00000000-0000-4000-8000-000000000001"],
    ["POST", "/api/sleep-sessions"],
    [
      "PATCH",
      "/api/sleep-sessions/00000000-0000-4000-8000-000000000001/complete",
    ],
  ])(
    "requires authentication for %s %s on the Vercel handler",
    async (method, path) => {
      const response = await apiHandler.fetch(
        new Request(`https://babyos.example${path}`, { method }),
      );

      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );
});
