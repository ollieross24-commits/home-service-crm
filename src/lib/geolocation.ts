/** The device's position, or null without permission, without a fix within 4 seconds, or outside a browser. */
export function getLocation(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((r) =>
    navigator.geolocation.getCurrentPosition(
      (p) => r({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => r(null),
      { timeout: 4000, maximumAge: 60000 },
    ),
  );
}
