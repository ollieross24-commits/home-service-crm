"use client";
import type { CSSProperties } from "react";
import type { FormField, FormSettings } from "@/server/db/schema";
import { FORM_CSS, designVars } from "@/lib/form-embed";

/** What visitors see on your website: same styles as the embed script, drawn here with your unsaved changes. */
export function FormPreview({ fields, settings, orgName, backdrop }: { fields: FormField[]; settings: FormSettings; orgName: string; backdrop: "light" | "dark" }) {
  return (
    <div className={backdrop === "dark" ? "rounded-xl bg-[#0c0f15] p-4 sm:p-6" : "rounded-xl bg-[#eef0f3] p-4 sm:p-6"}>
      <style>{FORM_CSS}</style>
      <div className="sqf mx-auto max-w-xl shadow-sm" data-field={settings.fieldStyle ?? "outline"} style={designVars(settings) as CSSProperties} aria-label="Form preview">
        <form onSubmit={(e) => e.preventDefault()} noValidate>
          {settings.title && <h3>{settings.title}</h3>}
          {settings.intro && <p className="sqf-intro">{settings.intro}</p>}
          <div className="sqf-grid">
            {fields.map((f) => {
              const id = `pv-${f.id}`;
              const wide = f.type === "textarea" || f.type === "checkboxes" || f.type === "address";
              if (f.type === "photos")
                return (
                  <div key={f.id} className="sqf-wide">
                    <p className="sqf-q">
                      {f.label}
                      {f.required && <span className="sqf-req">*</span>}
                    </p>
                    <div className="sqf-photos">
                      <span className="sqf-add">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                          <circle cx="12" cy="13" r="3" />
                        </svg>
                        Add photos
                      </span>
                    </div>
                    <p className="sqf-note">Up to 6. Take them now or pick from your phone.</p>
                  </div>
                );
              if (f.type === "checkboxes")
                return (
                  <div key={f.id} className="sqf-wide">
                    <p className="sqf-q">
                      {f.label}
                      {f.required && <span className="sqf-req">*</span>}
                    </p>
                    <div className="sqf-checks">
                      {(f.options ?? []).map((o) => (
                        <label key={o} className="sqf-check">
                          <input type="checkbox" tabIndex={-1} /> {o}
                        </label>
                      ))}
                    </div>
                  </div>
                );
              return (
                <div key={f.id} className={wide ? "sqf-wide" : undefined}>
                  <label className="sqf-q" htmlFor={id}>
                    {f.label}
                    {f.required && <span className="sqf-req">*</span>}
                  </label>
                  {f.type === "textarea" ? (
                    <textarea id={id} placeholder={f.placeholder} tabIndex={-1} />
                  ) : f.type === "select" ? (
                    <select id={id} tabIndex={-1} defaultValue="">
                      <option value="">Choose…</option>
                      {(f.options ?? []).map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input id={id} type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} placeholder={f.placeholder} tabIndex={-1} />
                  )}
                </div>
              );
            })}
            {settings.askConsent && (
              <label className="sqf-check sqf-wide">
                <input type="checkbox" tabIndex={-1} /> Send me offers and seasonal reminders from {orgName}. You can unsubscribe any time.
              </label>
            )}
          </div>
          <button type="submit" tabIndex={-1}>
            {settings.submitLabel || "Send"}
          </button>
        </form>
      </div>
    </div>
  );
}
