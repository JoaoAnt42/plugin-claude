import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type AoeSandbox,
  cleanupAoe,
  ensureAoe,
  install,
  installRecordingClaude,
  makeSandbox,
  swap,
  teardownSandbox,
  waitForRecord,
} from "./aoe";

let aoe = "";
beforeAll(async () => {
  aoe = await ensureAoe();
});
afterAll(() => cleanupAoe());

describe("a sandboxed launch passes the custom instruction through the declared flag", () => {
  let box: AoeSandbox;
  let container = "";
  let argv: string[] = [];
  const instruction = "Follow O'Brien's rule.";

  beforeAll(async () => {
    box = makeSandbox(aoe);
    // The container sees nothing else of HOME, so the stub and its record get their own mounted dir.
    const shared = path.join(box.home, "in-container");
    const stub = installRecordingClaude(shared);
    const volumes = [`${path.join(stub.binDir, "claude")}:/usr/local/bin/claude:ro`, `${shared}:${shared}`];
    fs.appendFileSync(
      path.join(box.home, ".config/agent-of-empires/config.toml"),
      [
        "[sandbox]",
        `custom_instruction = ${JSON.stringify(instruction)}`,
        'network = "none"',
        `extra_volumes = ${JSON.stringify(volumes)}`,
        "",
      ].join("\n"),
    );
    install(box, (text) => swap(text, 'instruction_flag = "--append-system-prompt {}"', 'instruction_flag = "--x-append {}"'));
    const approve = box.run(["hooks", "approve"]);
    expect(approve.status, `${approve.stdout}\n${approve.stderr}`).toBe(0);

    const project = fs.realpathSync(fs.mkdtempSync(path.join(box.home, "proj-")));
    const add = box.run(["add", project, "--tool", "claude", "--terminal-view", "--sandbox-image", "alpine:latest", "--launch"]);
    const id = /^\s*ID:\s*(\S+)/m.exec(add.stdout)?.[1];
    if (id) container = `aoe-sandbox-${id.slice(0, 8)}`;
    expect(id, `${add.stdout}\n${add.stderr}`).toBeDefined();
    argv = (await waitForRecord(stub.record)).slice(1);
  });

  afterAll(() => {
    try {
      if (container) execFileSync("docker", ["rm", "--force", "--volumes", container]);
    } finally {
      if (box) teardownSandbox(box);
    }
  });

  it("T9 the declared instruction flag carries the custom instruction as one argument", () => {
    const at = argv.indexOf("--x-append");
    expect(at, `no --x-append in ${JSON.stringify(argv)}`).toBeGreaterThanOrEqual(0);
    expect(argv[at + 1], JSON.stringify(argv)).toBe(instruction);
    expect(argv).not.toContain("--append-system-prompt");
  });
});
