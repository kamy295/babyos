import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "./components/notifications/NotificationProvider";
import {
  AuthContext,
  type AuthContextValue,
} from "./features/auth/authContext";

vi.mock("./lib/scopedState", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/scopedState")>();
  return {
    ...actual,
    shouldShowProductionUnavailableFeatures: () => false,
  };
});

import App from "./App";

const mockAuth: AuthContextValue = {
  status: "ready",
  session: null,
  user: null,
  me: {
    user: { id: "user-1", email: "parent@example.com", emailConfirmed: true },
    memberships: [{ familyId: "fam-1", familyName: "Family One", role: "owner" }],
    activeFamily: { id: "fam-1", name: "Family One", role: "owner" },
    babies: [{ id: "baby-1", name: "Aarav" }],
  },
  memberships: [{ familyId: "fam-1", familyName: "Family One", role: "owner" }],
  activeFamily: { id: "fam-1", name: "Family One", role: "owner" },
  babies: [{ id: "baby-1", name: "Aarav" }],
  activeBaby: { id: "baby-1", name: "Aarav" },
  errorMessage: "",
  isSigningIn: false,
  signIn: vi.fn().mockResolvedValue(undefined),
  signOut: vi.fn().mockResolvedValue(undefined),
  selectFamily: vi.fn().mockResolvedValue(undefined),
  selectBaby: vi.fn(),
  clearFamilySelection: vi.fn().mockResolvedValue(undefined),
  clearBabySelection: vi.fn(),
  retryLoadAccount: vi.fn().mockResolvedValue(undefined),
};

describe("App production feature visibility", () => {
  it("hides Quick Capture, Ask BabyOS, and Tasks while keeping Sleep, Notes, and Timeline", () => {
    const html = renderToStaticMarkup(
      createElement(AuthContext.Provider, {
        value: mockAuth,
        children: createElement(NotificationProvider, {
          children: createElement(App),
        }),
      }),
    );

    expect(html).toContain('href="#overview"');
    expect(html).toContain('href="#sleep-tracker"');
    expect(html).toContain('href="#notes"');
    expect(html).toContain('href="#timeline"');
    expect(html).toContain("Sleep Tracker");
    expect(html).toContain("Family Notes");
    expect(html).toContain("Timeline");

    expect(html).not.toContain('href="#quick-capture"');
    expect(html).not.toContain('href="#ask-babyos"');
    expect(html).not.toContain('href="#tasks"');
    expect(html).not.toContain('id="quick-capture"');
    expect(html).not.toContain('id="ask-babyos"');
    expect(html).not.toContain('id="tasks"');
    expect(html).not.toContain("pending</h3");
  });
});
