import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import SleepTracker from "./SleepTracker";

const props: ComponentProps<typeof SleepTracker> = {
  sleepSessions: [],
  onStartSleep: vi.fn(),
  onEndSleep: vi.fn(),
  onAddSleepSession: vi.fn().mockResolvedValue(false),
  isSleepActionInProgress: false,
  areEventsLoaded: false,
  isLoadingEvents: true,
  eventsError: "",
  onRetryLoadEvents: vi.fn(),
};

function renderSleepTracker(overrides: Partial<typeof props> = {}) {
  return renderToStaticMarkup(
    createElement(SleepTracker, { ...props, ...overrides }),
  );
}

describe("SleepTracker loading and error states", () => {
  it("shows loading while the initial Sleep request is pending", () => {
    const markup = renderSleepTracker();

    expect(markup).toContain('role="status"');
    expect(markup).toContain("Loading sleep events...");
    expect(markup).toContain(">Loading...</button>");
    expect(markup).not.toContain(">Retry</button>");
  });

  it("shows normal actions after a successful initial load", () => {
    const markup = renderSleepTracker({
      areEventsLoaded: true,
      isLoadingEvents: false,
    });

    expect(markup).not.toContain("Loading sleep events...");
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain(">Start Sleep</button>");
    expect(markup).not.toContain('disabled=""');
  });

  it("shows the failure and a retry button after loading stops", () => {
    const markup = renderSleepTracker({
      isLoadingEvents: false,
      eventsError: "Unable to load sleep events.",
    });

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Unable to load sleep events.");
    expect(markup).toContain(">Retry</button>");
    expect(markup).toContain(">Unavailable</button>");
    expect(markup).not.toContain("Loading sleep events...");
  });

  it("clears the prior error and shows loading while retrying", () => {
    const markup = renderSleepTracker({
      isLoadingEvents: true,
      eventsError: "",
    });

    expect(markup).toContain("Loading sleep events...");
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain(">Loading...</button>");
  });

  it("keeps retry available when a retry fails again", () => {
    const markup = renderSleepTracker({
      isLoadingEvents: false,
      eventsError: "Unable to load sleep events.",
    });

    expect(markup).toContain("Unable to load sleep events.");
    expect(markup).toContain(">Retry</button>");
  });
});
