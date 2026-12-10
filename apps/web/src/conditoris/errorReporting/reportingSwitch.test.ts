import { describe, expect, it } from "vite-plus/test";

import { reportingSwitch } from "./reportingSwitch";

function client() {
  const calls: string[] = [];
  return {
    calls,
    open: async () => {
      calls.push("open");
    },
    close: async () => {
      calls.push("close");
    },
  };
}

describe("reportingSwitch", () => {
  it("opens nothing while the setting is off", async () => {
    const fake = client();
    await reportingSwitch(fake, () => false)();
    expect(fake.calls).toEqual([]);
  });

  it("opens once when on, and closes when turned off", async () => {
    const fake = client();
    let wanted = true;
    const apply = reportingSwitch(fake, () => wanted);
    await apply();
    await apply();
    wanted = false;
    await apply();
    await apply();
    expect(fake.calls).toEqual(["open", "close"]);
  });

  it("ends closed when flipped on and off before the first open finishes", async () => {
    const fake = client();
    let wanted = true;
    const apply = reportingSwitch(fake, () => wanted);
    const first = apply();
    wanted = false;
    const second = apply();
    await Promise.all([first, second]);
    expect(fake.calls).toEqual([]);
  });
});
