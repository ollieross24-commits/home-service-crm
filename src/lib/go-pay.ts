/** Leaves for the payment page. Stripe's page doesn't open inside somebody else's site, so an embedded page moves the whole tab. */
export function goPay(url: string) {
  const to = new URL(url, window.location.href).href;
  if (window.self === window.top) return window.location.assign(to);
  try {
    window.top!.location.href = to;
  } catch {
    // The site around it doesn't allow that.
    window.open(to, "_blank");
  }
}
