"use client";
import { Check } from "lucide-react";
import { FormDef, FormFontStyle, FormHeaderStyle, FormRadiusStyle, FormStyle, FormSurfaceMode, THEMES } from "@/lib/types";
import { FORM_STYLE_PRESETS, resolveFormStyle } from "@/lib/themes";

interface Props {
  form: FormDef;
  replaceForm: (form: FormDef) => void;
}

export default function ThemeEditor({ form, replaceForm }: Props) {
  const style = resolveFormStyle(form);

  function patchStyle(patch: Partial<FormStyle>, nextTheme?: string) {
    replaceForm({
      ...form,
      ...(nextTheme ? { theme: nextTheme } : {}),
      style: { ...style, ...patch },
    });
  }

  return (
    <div className="inspector p-4 space-y-5">
      <div>
        <strong className="block mb-2">Style templates</strong>
        <div className="grid grid-cols-2 gap-2">
          {FORM_STYLE_PRESETS.map((preset) => {
            const active = style.template === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => patchStyle(preset.style, preset.accent)}
                className={`text-left rounded-xl border p-2.5 transition-colors ${active ? "border-royal bg-[var(--active)]" : "border-border bg-white hover:bg-[var(--shade)]"}`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                    style={{ background: preset.style.surface === "dark" ? "var(--ink)" : preset.accent }}
                  />
                  {active && <Check size={14} className="text-royal" />}
                </div>
                <span className="block text-xs font-bold text-navy">{preset.name}</span>
                <span className="block text-[11px] text-slate2 leading-tight mt-0.5">{preset.blurb}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-border pt-4">
        <strong className="block mb-2">Accent colour</strong>
        <div className="flex items-center gap-2 flex-wrap">
          {THEMES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Accent ${c}`}
              aria-pressed={form.theme.toLowerCase() === c.toLowerCase()}
              onClick={() => replaceForm({ ...form, theme: c })}
              className="w-7 h-7 rounded-full grid place-items-center border border-black/10"
              style={{ background: c, color: "var(--paper)" }}
            >
              {form.theme.toLowerCase() === c.toLowerCase() && <Check size={14} />}
            </button>
          ))}
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold ml-auto cursor-pointer">
            <span>Custom</span>
            <input
              type="color"
              aria-label="Custom accent colour"
              value={/^#[0-9a-f]{6}$/i.test(form.theme) ? form.theme : "#6655D9"}
              onChange={(e) => replaceForm({ ...form, theme: e.target.value })}
              className="w-8 h-8 rounded-lg border border-border bg-transparent p-0.5 cursor-pointer"
            />
          </label>
        </div>
      </div>

      <div className="border-t border-border pt-4 space-y-3">
        <div>
          <strong className="block mb-1.5">Surface</strong>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Surface mode">
            {([["paper", "Paper"], ["warm", "Warm"], ["tinted", "Tinted"], ["dark", "Dark"]] as [FormSurfaceMode, string][]).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={style.surface === val}
                onClick={() => patchStyle({ surface: val })}
                className={`rounded-lg border py-1.5 text-xs font-semibold ${style.surface === val ? "border-royal bg-[var(--active)] text-royal" : "border-border bg-white text-slate2"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <strong className="block mb-1.5">Typography</strong>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Form typography">
            {([["sans", "DM Sans"], ["serif", "Serif"], ["mono", "Mono"]] as [FormFontStyle, string][]).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={style.font === val}
                onClick={() => patchStyle({ font: val })}
                className={`rounded-lg border py-1.5 text-xs font-semibold ${style.font === val ? "border-royal bg-[var(--active)] text-royal" : "border-border bg-white text-slate2"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <strong className="block mb-1.5">Corner radius</strong>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Corner radius">
            {([["sharp", "Sharp"], ["rounded", "Rounded"], ["pill", "Pill"]] as [FormRadiusStyle, string][]).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={style.radius === val}
                onClick={() => patchStyle({ radius: val })}
                className={`rounded-lg border py-1.5 text-xs font-semibold ${style.radius === val ? "border-royal bg-[var(--active)] text-royal" : "border-border bg-white text-slate2"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <strong className="block mb-1.5">Header style</strong>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Header style">
            {([["bar", "Accent bar"], ["banner", "Banner"], ["clean", "Clean"]] as [FormHeaderStyle, string][]).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={style.header === val}
                onClick={() => patchStyle({ header: val })}
                className={`rounded-lg border py-1.5 text-xs font-semibold ${style.header === val ? "border-royal bg-[var(--active)] text-royal" : "border-border bg-white text-slate2"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          Header badge / tag
          <input
            className="input"
            placeholder="e.g. Shobhit University"
            value={style.badge ?? ""}
            onChange={(e) => patchStyle({ badge: e.target.value })}
          />
        </label>
      </div>
    </div>
  );
}
