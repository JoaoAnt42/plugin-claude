import type { SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { makeThrowawayHome, teardownSandbox } from "./aoe";

type Stop = Partial<SpawnSyncReturns<string>>;

describe("teardownSandbox", () => {
  let home = "";
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

  function sandbox(stop: Stop) {
    home = makeThrowawayHome();
    const run = (args: string[]): SpawnSyncReturns<string> => {
      expect(args).toEqual(["serve", "--stop"]);
      return { pid: 1, output: [], stdout: "", stderr: "", signal: null, status: 0, ...stop };
    };
    return { home, run };
  }

  it.each<[string, Stop, string]>([
    ["exits non-zero", { status: 1, stderr: "Error: Cannot verify the daemon" }, "Cannot verify the daemon"],
    ["is killed", { status: null, signal: "SIGTERM" }, "exited null"],
    ["cannot spawn", { status: null, stdout: undefined, stderr: undefined, error: new Error("spawnSync aoe ENOENT") }, "spawnSync aoe ENOENT"],
  ])("throws and keeps HOME when the stop %s", (_, stop, cause) => {
    const box = sandbox(stop);
    let message = "";
    try {
      teardownSandbox(box);
    } catch (err) {
      message = (err as Error).message;
    }
    expect.soft(fs.existsSync(home), "HOME is kept").toBe(true);
    expect.soft(message).toContain(home);
    expect.soft(message).toContain(cause);
  });

  it.each<[string, Stop]>([
    ["no daemon is running", { status: 1, stderr: "Error: No running daemon found (no PID file at /x/serve.pid)" }],
    ["the stop succeeds", { status: 0 }],
  ])("drops HOME when %s", (_, stop) => {
    const box = sandbox(stop);
    expect(() => teardownSandbox(box)).not.toThrow();
    expect(fs.existsSync(home)).toBe(false);
  });
});
