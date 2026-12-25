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
  background?: string;
  textColor?: string;
  card?: "plain" | "outlined" | "shadow";
  button?: "solid" | "outline" | "pill";
  density?: "compact" | "comfortable" | "roomy";
  textSize?: "small" | "medium" | "large";
};

const HEX = /^#[0-9a-f]{6}$/i;

/** Ready-made looks. Choosing one fills in every design setting; each can be changed after. */
export const FORM_PRESETS: { key: string; name: string; note: string; design: FormDesign }[] = [
  { key: "clean", name: "Clean", note: "White card, soft corners", design: { theme: "light", corners: "soft", fieldStyle: "outline", background: "", textColor: "", card: "plain", button: "solid", density: "comfortable", textSize: "medium" } },
  { key: "card", name: "Raised card", note: "Floating card with a shadow", design: { theme: "light", corners: "round", fieldStyle: "filled", background: "", textColor: "", card: "shadow", button: "pill", density: "roomy", textSize: "medium" } },
  { key: "blend", name: "Blend in", note: "No box, uses your page's colours", design: { theme: "light", corners: "soft", fieldStyle: "underline", background: "transparent", textColor: "", card: "plain", button: "outline", density: "comfortable", textSize: "medium" } },
  { key: "midnight", name: "Midnight", note: "Dark card for dark pages", design: { theme: "dark", corners: "soft", fieldStyle: "filled", background: "", textColor: "", card: "outlined", button: "solid", density: "comfortable", textSize: "medium" } },
  { key: "bold", name: "Bold", note: "Big text, square corners", design: { theme: "light", corners: "square", fieldStyle: "outline", background: "", textColor: "", card: "outlined", button: "solid", density: "roomy", textSize: "large" } },
  { key: "compact", name: "Compact", note: "Tight spacing for sidebars", design: { theme: "light", corners: "soft", fieldStyle: "outline", background: "transparent", textColor: "", card: "plain", button: "solid", density: "compact", textSize: "small" } },
];

/** Data attributes the stylesheet keys on. The embed script mirrors this. */
export function designAttrs(d: FormDesign) {
  return {
    "data-field": d.fieldStyle ?? "outline",
    "data-card": d.card ?? "plain",
    "data-btn": d.button ?? "solid",
    "data-bg": d.background === "transparent" ? "clear" : "fill",
  };
}

export function designVars(d: FormDesign) {
  const dark = d.theme === "dark";
  const r = d.corners === "square" ? "2px" : d.corners === "round" ? "14px" : "8px";
  const font = d.font === "serif" ? "Georgia, 'Times New Roman', serif" : d.font === "system" ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : "inherit";
  const accent = HEX.test(d.accentColor ?? "") ? d.accentColor! : "#0f766e";
  const bg = d.background === "transparent" ? "transparent" : HEX.test(d.background ?? "") ? d.background! : dark ? "#151a23" : "#ffffff";
  const ink = HEX.test(d.textColor ?? "") ? d.textColor! : null;
  const gap = d.density === "compact" ? "9px" : d.density === "roomy" ? "20px" : "14px";
  const pad = d.density === "compact" ? "16px" : d.density === "roomy" ? "32px" : "24px";
  const fs = d.textSize === "small" ? "14px" : d.textSize === "large" ? "17px" : "15px";
  return {
    "--sqf-accent": accent,
    "--sqf-radius": r,
    "--sqf-font": font,
    "--sqf-bg": bg,
    "--sqf-ink": ink ?? (dark ? "#eef1f6" : "#1a1d24"),
    "--sqf-muted": ink ? "color-mix(in srgb,var(--sqf-ink) 62%,transparent)" : dark ? "#a1a9b8" : "#5b6270",
    "--sqf-line": ink ? "color-mix(in srgb,var(--sqf-ink) 24%,transparent)" : dark ? "#2e3646" : "#d5d9e0",
    "--sqf-field": d.fieldStyle === "filled" ? (ink ? "color-mix(in srgb,var(--sqf-ink) 7%,transparent)" : dark ? "#1f2633" : "#f3f5f8") : "transparent",
    "--sqf-gap": gap,
    "--sqf-pad": pad,
    "--sqf-fs": fs,
    "--sqf-danger": dark ? "#ff8a80" : "#c0362c",
  } as Record<string, string>;
}

export const FORM_CSS = `
.sqf{font-family:var(--sqf-font);color:var(--sqf-ink);background:var(--sqf-bg);border-radius:calc(var(--sqf-radius) + 4px);padding:var(--sqf-pad,24px);line-height:1.45;font-size:var(--sqf-fs,15px);box-sizing:border-box}
.sqf[data-bg=clear]{padding:0;border-radius:0}
.sqf[data-card=outlined]{border:1px solid var(--sqf-line)}
.sqf[data-card=shadow]{box-shadow:0 10px 30px -8px rgba(15,23,42,.28),0 2px 6px rgba(15,23,42,.08)}
.sqf[data-bg=clear][data-card=outlined],.sqf[data-bg=clear][data-card=shadow]{padding:var(--sqf-pad,24px);border-radius:calc(var(--sqf-radius) + 4px)}
.sqf *{box-sizing:border-box}
.sqf h3{margin:0 0 4px;font-size:1.33em;font-weight:650;letter-spacing:-.01em}
.sqf .sqf-intro{margin:0 0 16px;color:var(--sqf-muted)}
.sqf .sqf-grid{display:grid;gap:var(--sqf-gap,14px)}
.sqf label.sqf-q{display:block;font-weight:550;font-size:.93em;margin-bottom:6px}
.sqf .sqf-req{color:var(--sqf-danger);margin-left:2px}
.sqf input[type=text],.sqf input[type=email],.sqf input[type=tel],.sqf input[type=number],.sqf input[type=date],.sqf select,.sqf textarea{
  width:100%;font:inherit;color:inherit;background:var(--sqf-field);border:1px solid var(--sqf-line);border-radius:var(--sqf-radius);padding:10px 12px;outline:none;transition:border-color .15s,box-shadow .15s}
.sqf[data-field=underline] input[type=text],.sqf[data-field=underline] input[type=email],.sqf[data-field=underline] input[type=tel],.sqf[data-field=underline] input[type=number],.sqf[data-field=underline] input[type=date],.sqf[data-field=underline] select,.sqf[data-field=underline] textarea{
  border-width:0 0 1.5px;border-radius:0;padding-left:2px;padding-right:2px}
.sqf input:focus,.sqf select:focus,.sqf textarea:focus{border-color:var(--sqf-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--sqf-accent) 22%,transparent)}
.sqf select option{color:#1a1d24;background:#fff}
.sqf textarea{min-height:96px;resize:vertical}
.sqf .sqf-checks{display:grid;gap:6px}
.sqf .sqf-check{display:flex;gap:8px;align-items:flex-start;font-size:.93em}
.sqf .sqf-check input{accent-color:var(--sqf-accent);width:16px;height:16px;margin-top:2px}
.sqf .sqf-err{color:var(--sqf-danger);font-size:13px;margin-top:4px}
.sqf button{margin-top:6px;width:100%;font:inherit;font-weight:600;color:#fff;background:var(--sqf-accent);border:0;border-radius:var(--sqf-radius);padding:12px 16px;cursor:pointer;transition:filter .15s,transform .05s}
.sqf[data-btn=outline] button[type=submit]{background:transparent;color:var(--sqf-accent);border:2px solid var(--sqf-accent)}
.sqf[data-btn=pill] button[type=submit]{border-radius:999px}
.sqf button:hover{filter:brightness(1.08)}
.sqf button:active{transform:translateY(1px)}
.sqf button[disabled]{opacity:.65;cursor:wait}
.sqf .sqf-done{text-align:center;padding:24px 8px}
.sqf .sqf-done svg{width:44px;height:44px;color:var(--sqf-accent)}
.sqf .sqf-done p{margin:10px 0 0;font-size:16px}
.sqf[data-popup]{border-radius:0}
.sqf[data-popup=titled] h3{padding-right:36px}
.sqf[data-popup=plain]{padding-top:56px}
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
.sqo{container-type:inline-size;font-family:var(--sqf-font);font-size:var(--sqf-fs,15px);line-height:1.5}
.sqo *{box-sizing:border-box}
.sqo-in{display:grid;gap:24px;grid-template-areas:"head" "form" "rest"}
.sqo-head{grid-area:head;min-width:0}
.sqo-rest{grid-area:rest;min-width:0;display:grid;gap:20px;align-content:start}
.sqo-rest:empty{display:none}
.sqo-form{grid-area:form;min-width:0}
.sqo h2{margin:0;font:inherit;font-size:clamp(28px,8cqi,38px);font-weight:700;line-height:1.1;letter-spacing:-.02em;text-wrap:balance;overflow-wrap:anywhere}
.sqo .sqo-detail{margin:12px 0 0;font-size:1.2em;max-width:36em;text-wrap:pretty}
.sqo ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.sqo li{display:grid;grid-template-columns:22px 1fr;gap:10px;font-size:1.07em}
.sqo li svg{width:22px;height:22px;color:var(--sqf-accent)}
.sqo img{display:block;width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:calc(var(--sqf-radius) + 4px)}
.sqo p{margin:0}
.sqo h3{margin-bottom:14px}
.sqo p.sqf-q{font-weight:550;font-size:.93em;margin-bottom:6px}
.sqo .sqo-call a{color:inherit;font-weight:600;text-underline-offset:3px}
.sqo .sqo-terms{font-size:.87em;opacity:.8;max-width:48em}
@container (min-width:760px){.sqo-in{gap:28px 48px;grid-template-columns:minmax(0,1.1fr) minmax(340px,.9fr);grid-template-rows:auto 1fr;grid-template-areas:"head form" "rest form"}.sqo h2{font-size:clamp(38px,4.6cqi,54px)}.sqo-form .sqf-grid{grid-template-columns:1fr}}
`;

/** The window a form opens in over somebody's website. On a phone it comes up from the bottom. */
export const POPUP_CSS = `
dialog{border:0;padding:0;margin:auto;width:min(520px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 32px);overflow:auto;overscroll-behavior:contain;border-radius:14px;background:#fff;box-shadow:0 24px 60px -12px rgba(15,23,42,.45);font:16px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
dialog:focus{outline:none}
dialog::backdrop{background:rgba(15,23,42,.55)}
.bar{position:sticky;top:0;z-index:1;height:0;display:flex;justify-content:flex-end}
.x{all:unset;box-sizing:border-box;flex:none;width:40px;height:40px;margin:8px 8px 0 0;display:grid;place-items:center;border-radius:50%;cursor:pointer;color:#1a1d24}
.x:hover{background:rgba(127,136,150,.18)}
.x:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.x svg{width:22px;height:22px}
iframe{display:block;width:100%;max-height:calc(100dvh - 32px);border:0}
@media (max-width:560px){dialog{width:100%;margin:auto 0 0;max-height:88dvh;border-radius:14px 14px 0 0}iframe{max-height:88dvh}}
@media (prefers-reduced-motion:no-preference){dialog[open]{animation:up .2s cubic-bezier(.2,.8,.2,1)}@keyframes up{from{opacity:0;transform:translateY(12px)}}}
`;

export const POPUP_WHEN = { after: "After a few seconds", scroll: "After scrolling down", leave: "When they're about to leave", button: "When they tap a button" } as const;
export type PopupWhen = keyof typeof POPUP_WHEN;
export type Popup = { when: PopupWhen; seconds: string; percent: string; text: string; again: string };
export const FIRST_POPUP: Popup = { when: "after", seconds: "8", percent: "50", text: "Get in touch", again: "14" };

const attr = (s: string) => s.replace(/[&"<>]/g, (c) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]!);
/** The code somebody pastes on their website for a form that opens over the page. */
export function popupCode(p: Popup, of: { form: string } | { page: string; height: number }, more: { script: string; title: string; color?: string }) {
  const when = p.when === "after" ? `after:${Number(p.seconds) || 0}` : p.when === "scroll" ? `scroll:${Number(p.percent) || 50}` : p.when;
  const a: [string, string | null][] = [
    ...("form" in of ? ([["data-crm-form", of.form]] as [string, string][]) : ([["data-crm-page", of.page], ["data-height", String(of.height)]] as [string, string][])),
    ["data-popup", when],
    ["data-title", more.title || null],
    ["data-button", p.when === "button" ? p.text.trim() || FIRST_POPUP.text : null],
    ["data-color", p.when === "button" && HEX.test(more.color ?? "") ? more.color! : null],
    ["data-again", p.when === "button" ? null : p.again],
  ];
  return `<div ${a.flatMap(([k, v]) => (v === null ? [] : [`${k}="${attr(v)}"`])).join(" ")}></div>\n<script src="${attr(more.script)}" async></script>`;
}
