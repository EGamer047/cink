import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ProfileAvatar } from "./AvatarControls";
import { CloseIcon } from "../CloseIcon";

describe("profile and close icons", () => {
 it("renders a saved PNG and falls back to a deterministic generated avatar", () => {
  expect(renderToStaticMarkup(createElement(ProfileAvatar,{avatar:{png:"YWJj"},username:"Owner"}))).toContain("data:image/png;base64,YWJj");
  const generated=renderToStaticMarkup(createElement(ProfileAvatar,{avatar:{png:"invalid<"},username:"Owner"}));
  expect(generated).toContain("profile-avatar");
  expect(generated).not.toContain("data:image/png");
  expect(generated).toBe(renderToStaticMarkup(createElement(ProfileAvatar,{avatar:null,username:"Owner"})));
 });
 it("renders the decorative legacy close mark", () => {
  const icon=renderToStaticMarkup(createElement(CloseIcon));
  expect(icon).toContain('aria-hidden="true"');
  expect(icon).toContain("M5 5l14 14M5 19 19 5");
 });
});
