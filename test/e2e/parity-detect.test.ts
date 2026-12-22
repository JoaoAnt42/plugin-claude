// Pane detection parity (issue #2): the `detection.pane` rules in aoe-plugin.toml, run over saved
// pane captures with the pinned aoe's `aoe agents detect`.
//
// That command takes a core detection manifest, not plugin rules, so toDetectManifest() rebuilds
// the manifest core builds from declared rules (Manifest::declared in core): one rule per
// declaration, first match wins, so priority counts down. Core reads the whole capture; a manifest
// file cannot name that region, so `whole_recent` (the recent non-empty lines) stands in. The
// fixtures are short screens, so the two agree on them.
//
// Not covered, because plugin rules cannot express it: input-box and mode-line reads, the live
// prompt row, regions, priorities and hook rules (see aoe-plugin.toml and tests/parity/cases.toml).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "smol-toml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupAoe, ensureAoe } from "./aoe";

const root = path.resolve(import.meta.dirname, "../..");
const fixtures = path.join(root, "test/fixtures/detect");

interface PaneRule {
  status: string;
  contains?: string;
  regex?: string;
}

const manifest = parse(fs.readFileSync(path.join(root, "aoe-plugin.toml"), "utf8")) as unknown as {
  agent_integrations: { tool: string; detection: { mode: string; pane: PaneRule[] } }[];
};
const pane = manifest.agent_integrations.find((i) => i.tool === "claude")!.detection.pane;

/** A core detection manifest equivalent to the declared pane rules. */
function toDetectManifest(rules: PaneRule[]): string {
  const q = (text: string) => JSON.stringify(text);
  const out = [`id = "claude"`];
  rules.forEach((rule, i) => {
    out.push(
      "",
      "[[rules]]",
      `id = "declared_${i}"`,
      `state = ${q(rule.status)}`,
      `priority = ${rules.length - i}`,
      `region = "whole_recent"`,
      rule.contains !== undefined ? `contains = [${q(rule.contains)}]` : `regex = [${q(rule.regex!)}]`,
    );
  });
  return `${out.join("\n")}\n`;
}

let aoe = "";
let tmp = "";
beforeAll(async () => {
  aoe = await ensureAoe();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aoe-detect-"));
  fs.writeFileSync(path.join(tmp, "manifest.toml"), toDetectManifest(pane));
});
afterAll(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  cleanupAoe();
});

/** The verdict for one fixture: a status, or `idle` when no rule matches (the host's default). */
function verdict(name: string): string {
  const result = spawnSync(
    aoe,
    ["agents", "detect", "--manifest", path.join(tmp, "manifest.toml"), "--pane", path.join(fixtures, name), "--json"],
    { encoding: "utf8" },
  );
  // Exit 0: a rule matched. Exit 1: none did. Anything else is an unusable input.
  expect([0, 1], `${result.stdout}\n${result.stderr}`).toContain(result.status);
  const report = JSON.parse(result.stdout) as { matched: boolean; status: string | null };
  return report.matched ? (report.status ?? "none") : "idle";
}

describe("claude pane detection", () => {
  it("declares at most 32 rules", () => {
    expect(pane.length).toBeGreaterThan(0);
    expect(pane.length).toBeLessThanOrEqual(32);
  });

  it("T30 reads running and idle screens", () => {
    const expected: Record<string, string> = {
      "running-interrupt-hint.txt": "running",
      "running-token-counter.txt": "running",
      "running-spinner-label-with-counter.txt": "running", // matches the token-counter rule
      "running-spinner-two-words.txt": "running", // matches only the spinner rule: no counter, no interrupt hint
      "running-background-wait.txt": "running",
      "idle-completed-turn.txt": "idle",
      "idle-interrupt-banner.txt": "idle",
      "idle-empty-prompt.txt": "idle",
      // Known gap, same as core: a spinner label of three or more words is read only through its token
      // counter (core's labelled_spinner rule), so with neither the counter nor the interrupt hint it reads idle.
      "idle-spinner-long-label-no-counter.txt": "idle",
    };
    const actual = Object.fromEntries(Object.keys(expected).map((name) => [name, verdict(name)]));
    expect(actual).toEqual(expected);
  });

  it("T31 reads waiting dialogs", () => {
    const expected: Record<string, string> = {
      "waiting-permission-numbered.txt": "waiting",
      "waiting-permission-unnumbered.txt": "waiting",
      "waiting-ask-user-question.txt": "waiting",
      "waiting-folder-trust.txt": "waiting",
      "waiting-login-menu.txt": "waiting",
    };
    const actual = Object.fromEntries(Object.keys(expected).map((name) => [name, verdict(name)]));
    expect(actual).toEqual(expected);
  });
});
