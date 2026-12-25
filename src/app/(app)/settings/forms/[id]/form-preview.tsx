"use client";
import type { CSSProperties } from "react";
import type { FormField, FormSettings } from "@/server/db/schema";
import { FORM_CSS, designAttrs, designVars } from "@/lib/form-embed";

/** What visitors see on your website: same styles as the embed script, drawn here with your unsaved changes. */
export function FormPreview({ fields, settings, orgName, orgPhone, backdrop }: { fields: FormField[]; settings: FormSettings; orgName: string; orgPhone?: string | null; backdrop: "light" | "dark" }) {
  const o = settings.kind === "landing" ? settings.offer : null;
  const form = (
      <div className={o ? "sqf" : "sqf mx-auto max-w-xl"} {...designAttrs(settings)} style={designVars(settings) as CSSProperties} aria-label="Form preview">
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
  );
  return (
    <div className={backdrop === "dark" ? "rounded-xl bg-[#0c0f15] p-4 text-[#eef1f6] sm:p-6" : "rounded-xl bg-[#eef0f3] p-4 text-[#1a1d24] sm:p-6"}>
      <style>{FORM_CSS}</style>
      {o ? (
        <div className="sqo" style={designVars(settings) as CSSProperties}>
          <div className="sqo-in">
            <div className="sqo-head">
              <h2>{o.headline || "Your headline"}</h2>
              {o.detail && <p className="sqo-detail">{o.detail}</p>}
            </div>
            <div className="sqo-form">{form}</div>
            <div className="sqo-rest">
              {o.points.some((p) => p.trim()) && (
                <ul role="list">
                  {o.points.filter((p) => p.trim()).map((p, i) => (
                    <li key={i}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m5 12.5 4.5 4.5L19 7.5" />
                      </svg>
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              )}
              {/^https:\/\//i.test(o.image) && (
                // eslint-disable-next-line @next/next/no-img-element -- a picture on their own website
                <img src={o.image} alt={o.imageAlt} />
              )}
              {o.showPhone && orgPhone && (
                <p className="sqo-call">
                  Rather talk? Call <a href={`tel:${orgPhone.replace(/[^+\d]/g, "")}`}>{orgPhone}</a>
                </p>
              )}
              {o.terms && <p className="sqo-terms">{o.terms}</p>}
            </div>
          </div>
        </div>
      ) : (
        form
      )}
    </div>
  );
}
