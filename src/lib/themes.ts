import { CSSProperties } from "react";
import { FormDef, FormFontStyle, FormRadiusStyle, FormStyle, FormSurfaceMode, FormTemplateId } from "./types";

export interface FormStylePreset {
  id: FormTemplateId;
  name: string;
  blurb: string;
  accent: string;
  style: FormStyle;
}

export const DEFAULT_FORM_STYLE: FormStyle = {
  template: "classic",
  surface: "paper",
  font: "sans",
  radius: "rounded",
  header: "bar",
};

export const FORM_STYLE_PRESETS: FormStylePreset[] = [
  {
    id: "classic",
    name: "Classic Paper",
    blurb: "Clean white card with top accent bar",
    accent: "#6655D9",
    style: { template: "classic", surface: "paper", font: "sans", radius: "rounded", header: "bar" },
  },
  {
    id: "fest",
    name: "Campus Fest",
    blurb: "Vibrant banner header with pill controls",
    accent: "#C33E0B",
    style: { template: "fest", surface: "tinted", font: "sans", radius: "pill", header: "banner" },
  },
  {
    id: "editorial",
    name: "Editorial Serif",
    blurb: "Warm cream surface with classic serif heads",
    accent: "#9D2C5A",
    style: { template: "editorial", surface: "warm", font: "serif", radius: "sharp", header: "bar" },
  },
  {
    id: "minimal",
    name: "Minimal Slate",
    blurb: "Flat crisp borders with compact geometry",
    accent: "#171A35",
    style: { template: "minimal", surface: "paper", font: "mono", radius: "sharp", header: "clean" },
  },
  {
    id: "pastel",
    name: "Soft Pastel",
    blurb: "Gentle tinted paper with soft corners",
    accent: "#0E7C66",
    style: { template: "pastel", surface: "tinted", font: "sans", radius: "rounded", header: "banner" },
  },
  {
    id: "midnight",
    name: "Midnight Dark",
    blurb: "High-contrast dark mode for tech & night events",
    accent: "#1D6FB8",
    style: { template: "midnight", surface: "dark", font: "sans", radius: "rounded", header: "banner" },
  },
];

export function resolveFormStyle(form: Pick<FormDef, "style">): FormStyle {
  return { ...DEFAULT_FORM_STYLE, ...form.style };
}

export function getFormPreset(id: FormTemplateId): FormStylePreset {
  return FORM_STYLE_PRESETS.find((p) => p.id === id) ?? FORM_STYLE_PRESETS[0];
}

const FONT_STACKS: Record<FormFontStyle, string> = {
  sans: '"DM Sans Variable", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

const RADII: Record<FormRadiusStyle, { card: string; control: string }> = {
  sharp: { card: "8px", control: "6px" },
  rounded: { card: "16px", control: "12px" },
  pill: { card: "24px", control: "20px" },
};

const SURFACES: Record<FormSurfaceMode, { bg: string; inputBg: string; ink: string; muted: string; border: string; softBg: string }> = {
  paper: { bg: "#ffffff", inputBg: "#ffffff", ink: "#24231f", muted: "#66635e", border: "#8a8179", softBg: "#f7f6f2" },
  warm: { bg: "#fdfaf3", inputBg: "#ffffff", ink: "#262118", muted: "#696054", border: "#9c8f7d", softBg: "#f5efe1" },
  tinted: { bg: "#ffffff", inputBg: "#ffffff", ink: "#22201d", muted: "#5f5b55", border: "#8a8179", softBg: "#f6f4ef" },
  dark: { bg: "#15171e", inputBg: "#1e222c", ink: "#f4f3ef", muted: "#b2b6c2", border: "#485063", softBg: "#222733" },
};

export function formSurfaceVars(form: Pick<FormDef, "theme" | "style">): CSSProperties {
  const style = resolveFormStyle(form);
  const s = SURFACES[style.surface];
  const r = RADII[style.radius];
  const accent = /^#[0-9a-f]{6}$/i.test(form.theme) ? form.theme : "#6655D9";
  const paperBg = style.surface === "tinted"
    ? `color-mix(in srgb, ${accent} 5%, #ffffff)`
    : s.bg;
  const softBg = style.surface === "tinted"
    ? `color-mix(in srgb, ${accent} 10%, #ffffff)`
    : s.softBg;

  return {
    "--ft-accent": accent,
    "--ft-bg": paperBg,
    "--ft-input-bg": s.inputBg,
    "--ft-ink": s.ink,
    "--ft-muted": s.muted,
    "--ft-border": s.border,
    "--ft-soft": softBg,
    "--ft-font": FONT_STACKS[style.font],
    "--ft-card-radius": r.card,
    "--ft-control-radius": r.control,
    borderTopColor: style.header === "bar" ? accent : undefined,
  } as CSSProperties;
}

/** Contrast-safe text color for solid accent fills. */
export function accentInk(hex: string): string {
  const m = hex.replace("#", "");
  if (m.length !== 6) return "#ffffff";
  const r = parseInt(m.slice(0, 2), 16) / 255;
  const g = parseInt(m.slice(2, 4), 16) / 255;
  const b = parseInt(m.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.62 ? "#171717" : "#ffffff";
}
