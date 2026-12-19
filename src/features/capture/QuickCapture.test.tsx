import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import QuickCapture from "./QuickCapture";

const baseProps: ComponentProps<typeof QuickCapture> = {
  noteInput: "",
  draftEvents: [],
  isProcessingCapture: false,
  captureError: "",
  isSavingCapture: false,
  onNoteInputChange: vi.fn(),
  onAddNote: vi.fn(),
  onConfirmNote: vi.fn(),
  onDiscardDraft: vi.fn(),
  onUpdateDraftEvent: vi.fn(),
};

describe("Quick Capture media URL fields", () => {
  it("renders a separate optional link field for every extracted event", () => {
    const markup = renderToStaticMarkup(
      createElement(QuickCapture, {
        ...baseProps,
        draftEvents: [
          {
            content: "Baby slept",
            category: "Sleep",
            eventDate: null,
            startTime: "08:00",
            endTime: "09:30",
            quantity: null,
            unit: null,
            durationMinutes: null,
            mediaUrl: "https://drive.google.com/one",
          },
          {
            content: "Baby was fed",
            category: "Feeding",
            eventDate: null,
            startTime: null,
            endTime: null,
            quantity: null,
            unit: null,
            durationMinutes: null,
            mediaUrl: null,
          },
        ],
      }),
    );

    expect(markup.match(/Photos &amp; Videos \(optional\)/g)).toHaveLength(2);
    expect(markup).toContain("https://drive.google.com/one");
    expect(markup).toContain("8:00 AM");
    expect(markup).toContain("9:30 AM");
    expect(markup).toContain('value="08:00"');
    expect(markup).toContain('value="09:30"');
    expect(markup).toContain("Paste a Google Drive, Photos or other link");
    expect(markup).not.toContain("required=");
  });

  it("renders blank time inputs without fabricated time labels", () => {
    const markup = renderToStaticMarkup(
      createElement(QuickCapture, {
        ...baseProps,
        draftEvents: [
          {
            content: "Baby had breakfast",
            category: "Feeding",
            eventDate: null,
            startTime: null,
            endTime: null,
            quantity: null,
            unit: null,
            durationMinutes: null,
          },
        ],
      }),
    );

    expect(markup).toContain('aria-label="Start time for event 1"');
    expect(markup).toContain('aria-label="End time for event 1"');
    expect(markup).not.toContain("draft-time-display");
  });

  it.each([
    ["00:00", "12:00 AM"],
    ["12:00", "12:00 PM"],
  ])("formats valid boundary time %s as %s", (time, formatted) => {
    const markup = renderToStaticMarkup(
      createElement(QuickCapture, {
        ...baseProps,
        draftEvents: [
          {
            content: "Baby event",
            category: "General",
            eventDate: null,
            startTime: time,
            endTime: null,
            quantity: null,
            unit: null,
            durationMinutes: null,
          },
        ],
      }),
    );

    expect(markup).toContain(formatted);
  });

  it("does not show an invalid 24-hour time as a formatted time", () => {
    const markup = renderToStaticMarkup(
      createElement(QuickCapture, {
        ...baseProps,
        draftEvents: [
          {
            content: "Baby event",
            category: "General",
            eventDate: null,
            startTime: "25:00",
            endTime: null,
            quantity: null,
            unit: null,
            durationMinutes: null,
          },
        ],
      }),
    );

    expect(markup).not.toContain("draft-time-display");
  });
});

describe("Quick Capture extracted event fields", () => {
  it("renders extracted date, times, quantity, unit, and duration in editable inputs", () => {
    const markup = renderToStaticMarkup(
      createElement(QuickCapture, {
        ...baseProps,
        draftEvents: [
          {
            content: "Baby had a bottle",
            category: "Feeding",
            eventDate: "2026-11-25",
            startTime: "08:15",
            endTime: "08:30",
            quantity: 120,
            unit: "ml",
            durationMinutes: 15,
            mediaUrl: null,
          },
        ],
      }),
    );

    expect(markup).toContain('type="date"');
    expect(markup).toContain('value="2026-11-25"');
    expect(markup).toContain('type="time"');
    expect(markup).toContain('value="08:15"');
    expect(markup).toContain('value="08:30"');
    expect(markup).toContain('aria-label="Quantity for event 1"');
    expect(markup).toContain('value="120"');
    expect(markup).toContain('aria-label="Unit for event 1"');
    expect(markup).toContain('value="ml"');
    expect(markup).toContain('aria-label="Duration for event 1"');
    expect(markup).toContain('value="15"');
    expect(markup).toContain('min="0"');
  });

  it("keeps unknown optional details blank without inventing values", () => {
    const markup = renderToStaticMarkup(
      createElement(QuickCapture, {
        ...baseProps,
        draftEvents: [
          {
            content: "Baby event",
            category: "General",
            eventDate: null,
            startTime: null,
            endTime: null,
            quantity: null,
            unit: null,
            durationMinutes: null,
          },
        ],
      }),
    );

    expect(markup).toContain('aria-label="Event date for event 1"');
    expect(markup).toContain('aria-label="Start time for event 1"');
    expect(markup).toContain('aria-label="End time for event 1"');
    expect(markup).toContain('aria-label="Quantity for event 1"');
    expect(markup).toContain('aria-label="Duration for event 1"');
    expect(markup).not.toContain('value="0"');
  });
});
