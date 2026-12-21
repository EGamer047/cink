import "./settings/theme-controls.css";
import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react";
const tokens = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]));
export const system = createSystem(defaultConfig, defineConfig({
  theme: { tokens: { colors: { cink: tokens({
    bg: "#0c1019", card: "#141a26", edge: "#263043", ink: "#f0f4fc",
    soft: "#a2aec4", hover: "#20293b", mint: "#54dcba", blue: "#75b2ff",
    purple: "#b299ff", red: "#ff8497", gold: "#f7bd67"
  }) } } }
}));
export const themeStyles = {
  dark: { bg: "#0c1019", card: "#141a26", edge: "#263043", ink: "#f0f4fc", soft: "#a2aec4" },
  light: { bg: "#f3f6fb", card: "#ffffff", edge: "#dce3ef", ink: "#172039", soft: "#54647c" },
  windows95: { bg: "#008080", card: "#c0c0c0", edge: "#808080", ink: "#000000", soft: "#333333" }
};
export const palettes: Record<string,string> = {
  mint:"#54dcba", ocean:"#75b2ff", violet:"#b299ff", amber:"#f7bd67",
  rose:"#fa83b3", teal:"#42c9d1", indigo:"#939dff", lime:"#a6d66f"
};
const lightPalettes:Record<string,string> = {
 mint:"#087961", ocean:"#2563be", violet:"#7347c7", amber:"#985904",
 rose:"#ad245e", teal:"#08767d", indigo:"#454fc2", lime:"#50751b"
};
export function applyThemePreferences(theme: keyof typeof themeStyles) {
  const root = document.documentElement;
  root.dataset.cinkTheme = theme;
  root.dataset.theme = theme;
  for (const [key,value] of Object.entries(themeStyles[theme])) root.style.setProperty("--cink-"+key,value);
  const mode = theme === "light" ? "light" : "dark";
  const palette = localStorage.getItem("palette-"+mode) || "mint";
  const custom = localStorage.getItem("custom-"+mode);
  const validCustom = custom && /^#[0-9a-f]{6}$/i.test(custom);
  const selected = palette === "custom" && validCustom
    ? accessibleAccent(custom, mode)
    : (mode === "light" ? lightPalettes[palette] || lightPalettes.mint : palettes[palette] || palettes.mint);
  root.style.setProperty("--cink-accent", selected);
  for (const key of ["bg","card","edge","ink","soft"] as const) root.style.setProperty("--"+key,themeStyles[theme][key]);
  root.style.setProperty("--mint",selected);
  root.style.setProperty("--hover",theme==="light"?"#edf2fa":theme==="windows95"?"#d0d0d0":"#20293b");
}
export type ThemePreference = keyof typeof themeStyles;
export function setThemePreference(theme: ThemePreference) {
  if (theme === "windows95" && localStorage.getItem("windows95-unlocked") !== "yes") return;
  if (theme === "windows95" && localStorage.getItem("theme") !== "windows95")
    localStorage.setItem("modernTheme", localStorage.getItem("theme") || "dark");
  localStorage.setItem("theme", theme);
  window.dispatchEvent(new Event("cink-theme-change"));
}
export function setPalettePreference(mode: "dark" | "light", palette: string, custom?: string) {
  if (custom && /^#[0-9a-f]{6}$/i.test(custom)) {
    localStorage.setItem("custom-"+mode, custom);
    palette = "custom";
    if (custom.toLowerCase() === "#454545") localStorage.setItem("windows95-unlocked", "yes");
  }
  localStorage.setItem("palette-"+mode, palette);
  window.dispatchEvent(new Event("cink-theme-change"));
}

function accessibleAccent(hex: string, mode: "dark" | "light") {
  let rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  const luminance = (a: number[]) => a.map(v => {
    v /= 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  }).reduce((n,v,i) => n + v * [.2126,.7152,.0722][i], 0);
  const bg = luminance(mode === "dark" ? [20,26,38] : [255,255,255]);
  for (let i=0; i<25; i++) {
    const l = luminance(rgb);
    if ((Math.max(l,bg)+.05)/(Math.min(l,bg)+.05) >= 4.5) break;
    rgb = rgb.map(v => Math.round(v + (mode === "dark" ? 255-v : -v)*.1));
  }
  return "#" + rgb.map(v => v.toString(16).padStart(2,"0")).join("");
}
