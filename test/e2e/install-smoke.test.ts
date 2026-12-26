// Install smoke: the pinned aoe core accepts a `--dev` install of this checkout.
//
// The binary must be named `aoe`:
// the daemon identity check rejects the release asset name (see
// agent-of-empires/agent-of-empires#6113), so ensureAoe() renames it. The HOME
// must also be a short path (socket path limit). The plugin is installed from a
// staged copy because the host rejects symlinks (node_modules/.bin).
import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanAoeEnv, cleanupAoe, ensureAoe, makeThrowawayHome, stageSource, teardownSandbox } from "./aoe";

describe("aoe plugin install --dev", () => {
  let aoe = "";
  let home = "";

  const run = (args: string[]) =>
    spawnSync(aoe, args, {
      cwd: home,
      encoding: "utf8",
      // Throwaway HOME so the real config and daemon are never touched.
      env: { ...cleanAoeEnv(), HOME: home, XDG_CONFIG_HOME: "", XDG_DATA_HOME: "", XDG_STATE_HOME: "" },
      timeout: 240_000,
    });

  beforeAll(async () => {
    aoe = await ensureAoe();
    home = makeThrowawayHome();
  });

  afterAll(() => {
    try {
      if (home) teardownSandbox({ home, run });
    } finally {
      cleanupAoe();
    }
  });

  it("installs this checkout and lists it", () => {
    // Absolute path: the daemon resolves the source, not this process.
    const install = run(["plugin", "install", "--dev", "--yes", stageSource(home)]);
    expect(install.status, `${install.stdout}\n${install.stderr}`).toBe(0);

    const list = run(["plugin", "list"]);
    expect(list.status, `${list.stdout}\n${list.stderr}`).toBe(0);
    expect(list.stdout).toContain("agent-of-empires.claude");
  });
});
