/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import backup from "./settings/BackupPasswordControls.tsx?raw";
import general from "./settings/GeneralControls.tsx?raw";
import profile from "./settings/ProfileSecurity.tsx?raw";
import recovery from "./settings/RecoveryControls.tsx?raw";
import workspace from "./workspace/index.tsx?raw";
import editor from "./workspace/SyncEditor.tsx?raw";
import modal from "./Modal.tsx?raw";

describe("direct dialog accessible names", () => {
  for (const [name, source, count] of [
    ["backup password", backup, 1],
    ["general settings", general, 1],
    ["profile security", profile, 1],
    ["recovery", recovery, 1],
    ["workspace", workspace, 3],
    ["sync editor", editor, 2],
  ] as const) {
    it(`names every direct dialog in ${name}`, () => {
      const openings = source.match(/<dialog\b/g) ?? [];
      const named = source.match(/<dialog\s+aria-label=/g) ?? [];
      expect(openings).toHaveLength(count);
      expect(named).toHaveLength(count);
    });
  }
});

it("names shared modal dialogs from their visible titles", () => {
  expect(modal).toMatch(/<dialog\b[^>]*aria-labelledby=\{titleId\}/);
  expect(modal).toMatch(/const titleId=useId\(\)/);
  expect(modal).toMatch(/<h2 id=\{titleId\}>\{title\}<\/h2>/);
});
