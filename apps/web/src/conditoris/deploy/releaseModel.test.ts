import type { NetworkOverviewView } from "@conditoris/client/deploy";
import { describe, expect, it } from "vite-plus/test";

import { healthLine, limitsLine, sentryOrigin } from "./releaseModel";

const OVERVIEW: NetworkOverviewView = {
  network: "north",
  displayName: "North",
  environments: [],
};

describe("the Deploy tab's lines", () => {
  it("names only the limits the network sets", () => {
    expect(limitsLine(OVERVIEW)).toBe("Players online unknown.");
    expect(limitsLine({ ...OVERVIEW, playersOnline: 1, playerThreshold: 80 })).toBe(
      "1 player online. Production deploys are warned above 80 players.",
    );
    expect(
      limitsLine({
        ...OVERVIEW,
        playersOnline: 0,
        peakHours: { zone: "UTC", from: "18:00", to: "22:00" },
      }),
    ).toBe("0 players online. Production deploys are warned 18:00 to 22:00 UTC.");
  });

  it("says nothing for an environment with no servers, and counts quiet ones", () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    const health = { environment: "production", serversReporting: 0, serversSilent: 0 };
    expect(healthLine(health, now)).toBeNull();
    expect(healthLine({ ...health, serversReporting: 1 }, now)).toBe("1 server reporting");
    expect(healthLine({ ...health, serversReporting: 4, serversSilent: 1 }, now)).toBe(
      "4 servers reporting, 1 quiet",
    );
  });
});

describe("the Sentry link", () => {
  it("goes only to a bare https origin, exactly as the backend wrote it", () => {
    expect(sentryOrigin("https://sentry.example.com")).toBe("https://sentry.example.com");
    expect(sentryOrigin("https://sentry.example.com:8443")).toBe("https://sentry.example.com:8443");
    expect(sentryOrigin("https://sentry.example.com/")).toBeNull();
    expect(sentryOrigin("https://sentry.example.com/issues/1")).toBeNull();
    expect(sentryOrigin("http://sentry.example.com")).toBeNull();
    expect(sentryOrigin("https://user:pw@sentry.example.com")).toBeNull();
    expect(sentryOrigin("javascript:alert(1)")).toBeNull();
    expect(sentryOrigin(undefined)).toBeNull();
    expect(sentryOrigin(null)).toBeNull();
  });
});
