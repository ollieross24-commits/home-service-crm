/**
 * Look of website forms that render directly on the customer's site. The same CSS is used by the embed script
 * (inside a shadow root, so the site's styles can't break it) and by the live preview in the form builder.
 */
export type FormDesign = {
  theme?: "light" | "dark";
  corners?: "square" | "soft" | "round";
  font?: "site" | "system" | "serif";
  fieldStyle?: "outline" | "filled" | "underline";
  accentColor?: string;
};

export function designVars(d: FormDesign) {
  const dark = d.theme === "dark";
  const r = d.corners === "square" ? "2px" : d.corners === "round" ? "14px" : "8px";
  const font = d.font === "serif" ? "Georgia, 'Times New Roman', serif" : d.font === "system" ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : "inherit";
  const accent = /^#[0-9a-f]{6}$/i.test(d.accentColor ?? "") ? d.accentColor! : "#0f766e";
  return {
    "--sqf-accent": accent,
    "--sqf-radius": r,
    "--sqf-font": font,
    "--sqf-bg": dark ? "#151a23" : "#ffffff",
    "--sqf-ink": dark ? "#eef1f6" : "#1a1d24",
    "--sqf-muted": dark ? "#a1a9b8" : "#5b6270",
    "--sqf-line": dark ? "#2e3646" : "#d5d9e0",
    "--sqf-field": d.fieldStyle === "filled" ? (dark ? "#1f2633" : "#f3f5f8") : "transparent",
    "--sqf-danger": dark ? "#ff8a80" : "#c0362c",
  } as Record<string, string>;
}

export const FORM_CSS = `
.sqf{font-family:var(--sqf-font);color:var(--sqf-ink);background:var(--sqf-bg);border-radius:calc(var(--sqf-radius) + 4px);padding:24px;line-height:1.45;font-size:15px;box-sizing:border-box}
.sqf *{box-sizing:border-box}
.sqf h3{margin:0 0 4px;font-size:20px;font-weight:650;letter-spacing:-.01em}
.sqf .sqf-intro{margin:0 0 16px;color:var(--sqf-muted)}
.sqf .sqf-grid{display:grid;gap:14px}
.sqf label.sqf-q{display:block;font-weight:550;font-size:14px;margin-bottom:6px}
.sqf .sqf-req{color:var(--sqf-danger);margin-left:2px}
.sqf input[type=text],.sqf input[type=email],.sqf input[type=tel],.sqf input[type=number],.sqf input[type=date],.sqf select,.sqf textarea{
  width:100%;font:inherit;color:inherit;background:var(--sqf-field);border:1px solid var(--sqf-line);border-radius:var(--sqf-radius);padding:10px 12px;outline:none;transition:border-color .15s,box-shadow .15s}
.sqf[data-field=underline] input[type=text],.sqf[data-field=underline] input[type=email],.sqf[data-field=underline] input[type=tel],.sqf[data-field=underline] input[type=number],.sqf[data-field=underline] input[type=date],.sqf[data-field=underline] select,.sqf[data-field=underline] textarea{
  border-width:0 0 1.5px;border-radius:0;padding-left:2px;padding-right:2px}
.sqf input:focus,.sqf select:focus,.sqf textarea:focus{border-color:var(--sqf-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--sqf-accent) 22%,transparent)}
.sqf select option{color:#1a1d24;background:#fff}
.sqf textarea{min-height:96px;resize:vertical}
.sqf .sqf-checks{display:grid;gap:6px}
.sqf .sqf-check{display:flex;gap:8px;align-items:flex-start;font-size:14px}
.sqf .sqf-check input{accent-color:var(--sqf-accent);width:16px;height:16px;margin-top:2px}
.sqf .sqf-err{color:var(--sqf-danger);font-size:13px;margin-top:4px}
.sqf button{margin-top:6px;width:100%;font:inherit;font-weight:600;color:#fff;background:var(--sqf-accent);border:0;border-radius:var(--sqf-radius);padding:12px 16px;cursor:pointer;transition:filter .15s,transform .05s}
.sqf button:hover{filter:brightness(1.08)}
.sqf button:active{transform:translateY(1px)}
.sqf button[disabled]{opacity:.65;cursor:wait}
.sqf .sqf-done{text-align:center;padding:24px 8px}
.sqf .sqf-done svg{width:44px;height:44px;color:var(--sqf-accent)}
.sqf .sqf-done p{margin:10px 0 0;font-size:16px}
.sqf .sqf-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.sqf .sqf-photos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.sqf .sqf-ph{position:relative;aspect-ratio:1;border-radius:var(--sqf-radius);overflow:hidden;border:1px solid var(--sqf-line)}
.sqf .sqf-ph img{width:100%;height:100%;object-fit:cover;display:block}
.sqf .sqf-ph button.sqf-x{position:absolute;top:4px;right:4px;width:28px;height:28px;margin:0;padding:0;border-radius:999px;background:rgba(0,0,0,.62);color:#fff;display:grid;place-items:center;font-size:18px;line-height:1}
.sqf .sqf-add{position:relative;aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border:1.5px dashed var(--sqf-line);border-radius:var(--sqf-radius);color:var(--sqf-muted);font-size:13px;font-weight:550;cursor:pointer;text-align:center;transition:border-color .15s,color .15s}
.sqf .sqf-add:hover{border-color:var(--sqf-accent);color:var(--sqf-ink)}
.sqf .sqf-add:focus-within{border-color:var(--sqf-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--sqf-accent) 22%,transparent)}
.sqf .sqf-add svg{width:24px;height:24px}
.sqf .sqf-add input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.sqf .sqf-note{margin:6px 0 0;font-size:12.5px;color:var(--sqf-muted)}
.sqf .sqf-fine{margin-top:10px;font-size:12px;color:var(--sqf-muted);text-align:center}
@media (min-width:560px){.sqf .sqf-grid{grid-template-columns:1fr 1fr}.sqf .sqf-wide{grid-column:1/-1}.sqf .sqf-photos{grid-template-columns:repeat(4,1fr)}}
`;
