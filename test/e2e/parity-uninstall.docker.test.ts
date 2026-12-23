import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type AoeSandbox,
  cleanupAoe,
  ensureAoe,
  install,
  launch,
  makeSandbox,
  readJson,
  type Settings,
  swap,
  teardownSandbox,
} from "./aoe";

let aoe = "";
beforeAll(async () => {
  aoe = await ensureAoe();
});
afterAll(() => cleanupAoe());

describe("`aoe uninstall` cleans up what the plugin declared", () => {
  let box: AoeSandbox;
  let settingsFile = "";
  let daemonStopped = false;

  beforeAll(async () => {
    box = makeSandbox(aoe);
    settingsFile = path.join(box.home, ".claude-x/settings.json");
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    const user = { theme: "dark", hooks: { Stop: [{ hooks: [{ type: "command", command: "echo user-stop" }] }] } };
    fs.writeFileSync(settingsFile, JSON.stringify(user));
    install(box, (text) =>
      swap(text, 'settings_rel_path = ".claude/settings.json"', 'settings_rel_path = ".claude-x/settings.json"'),
    );
    const approve = box.run(["hooks", "approve"]);
    expect(approve.status, `${approve.stdout}\n${approve.stderr}`).toBe(0);
    await launch(box);
  });

  afterAll(() => {
    if (box) teardownSandbox(box, { skipStop: daemonStopped });
  });

  it("T43 uninstall removes the AoE hooks, the data dir and the run binary, and keeps the user's settings", () => {
    expect(fs.readFileSync(settingsFile, "utf8")).toContain("aoe-hooks");
    const stop = box.run(["serve", "--stop"]);
    expect(stop.status, `${stop.stdout}\n${stop.stderr}`).toBe(0);
    daemonStopped = true;

    const binary = path.join(box.home, "aoe-to-uninstall");
    fs.copyFileSync(aoe, binary);
    const { uid, gid } = os.userInfo();
    const uninstall = spawnSync(
      "docker",
      [
        ...["run", "--rm", "--network", "none", "--user", `${uid}:${gid}`],
        ...["-v", `${box.home}:${box.home}`, "-e", `HOME=${box.home}`],
        ...["ubuntu:24.04", binary, "uninstall", "-y"],
      ],
      { encoding: "utf8", timeout: 240_000 },
    );
    expect(uninstall.status, `${uninstall.stdout}\n${uninstall.stderr}`).toBe(0);

    const settings = readJson<Settings>(settingsFile);
    expect(JSON.stringify(settings)).not.toContain("aoe-hooks");
    expect(JSON.stringify(settings.hooks.Stop)).toContain("echo user-stop");
    expect(settings.theme).toBe("dark");
    expect(fs.existsSync(path.join(box.home, ".config/agent-of-empires"))).toBe(false);
    expect(fs.existsSync(binary)).toBe(false);
  });
});
