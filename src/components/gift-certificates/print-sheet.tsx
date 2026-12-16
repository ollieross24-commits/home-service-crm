import { CertificateSide, type CertificateView } from "./certificate-art";

/**
 * Front and back, each on its own landscape page at 8 inches wide with corner crop marks, so a print shop or a home
 * printer gives a ready-to-cut card. On screen the two sides stack at a comfortable size.
 */
export function CertificatePrintSheet({ view }: { view: CertificateView }) {
  const mark = "absolute bg-black print:block hidden";
  return (
    <div>
      <style>{`@media print { @page { size: 11in 8.5in; margin: 0 } html, body { background: #fff !important; } .gc-page { break-after: page; page-break-after: always; height: 8.5in; display: grid; place-items: center; } .gc-page:last-child { break-after: auto; page-break-after: auto; } .gc-card { width: 8in !important; } }`}</style>
      {(["front", "back"] as const).map((side) => (
        <div key={side} className="gc-page mb-6 print:mb-0">
          <div className="gc-card relative w-full max-w-[760px]">
            <CertificateSide side={side} c={view} className="shadow-[0_8px_30px_rgba(0,0,0,.18)] print:shadow-none" />
            {[
              "left-[-.3in] top-0 h-px w-[.2in]",
              "left-0 top-[-.3in] h-[.2in] w-px",
              "right-[-.3in] top-0 h-px w-[.2in]",
              "right-0 top-[-.3in] h-[.2in] w-px",
              "left-[-.3in] bottom-0 h-px w-[.2in]",
              "left-0 bottom-[-.3in] h-[.2in] w-px",
              "right-[-.3in] bottom-0 h-px w-[.2in]",
              "right-0 bottom-[-.3in] h-[.2in] w-px",
            ].map((c) => (
              <span key={c} className={`${mark} ${c}`} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
