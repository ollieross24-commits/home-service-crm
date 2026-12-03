"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Map as LMap, Marker } from "leaflet";
import { LocateFixed, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { homeAreaAction, placeAtAction } from "@/app/(app)/crm-actions";
import type { Place } from "@/server/integrations/geocoding";

const PIN_HTML = `<div class="cv-pin" style="--c:var(--primary)"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4"/></svg></div>`;

/**
 * Tap (or drag the pin) to choose a spot; the street address there is looked up and shown before you use it.
 * Works without an address too: the point itself is kept, so a rural lot with no house number still lands on the map.
 */
export function MapPickerDialog({
  open,
  onOpenChange,
  start,
  onPick,
  title = "Pick the spot on the map",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  start: { lat: number; lng: number } | null;
  onPick: (place: Place) => void;
  title?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(start);
  const [place, setPlace] = useState<Place | null>(null);
  const [looking, setLooking] = useState(false);
  const req = useRef(0);
  // Plain numbers, so a parent re-render with an equal point doesn't rebuild the map.
  const startLat = start?.lat ?? null;
  const startLng = start?.lng ?? null;

  // Look up the address whenever the pin moves.
  useEffect(() => {
    if (!point) return;
    const id = ++req.current;
    const t = setTimeout(async () => {
      const p = await placeAtAction(point.lat, point.lng).catch(() => null);
      if (id !== req.current) return;
      setLooking(false);
      setPlace(p ?? { label: "", line1: null, city: null, province: null, postalCode: null, country: null, lat: point.lat, lng: point.lng });
    }, 250);
    return () => clearTimeout(t);
  }, [point]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      // Each opening starts fresh: no leftover address from last time without its pin.
      req.current++;
      setPoint(null);
      setPlace(null);
      setLooking(false);
      const L = (await import("leaflet")).default;
      // The dialog animates in; wait for the container to have a size.
      await new Promise((r) => setTimeout(r, 60));
      if (cancelled || !el.current || map.current) return;
      const from = startLat !== null && startLng !== null ? { lat: startLat, lng: startLng } : null;
      const centre = from ?? (await homeAreaAction().catch(() => ({ lat: 46.25, lng: -63.13 })));
      if (cancelled || !el.current) return;
      const m = L.map(el.current, { zoomControl: true }).setView([centre.lat, centre.lng], from ? 18 : 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "cv-tiles", attribution: "&copy; OpenStreetMap contributors" }).addTo(m);
      const icon = L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13], html: PIN_HTML });
      const place = (lat: number, lng: number) => {
        if (marker.current) marker.current.setLatLng([lat, lng]);
        else {
          marker.current = L.marker([lat, lng], { icon, draggable: true, keyboard: true, title: "Chosen spot" }).addTo(m);
          marker.current.on("dragend", () => {
            const p = marker.current!.getLatLng();
            setLooking(true);
            setPoint({ lat: p.lat, lng: p.lng });
          });
        }
        // Show "Finding the address…" right away so the old address can't be confirmed for the new spot.
        setLooking(true);
        setPoint({ lat, lng });
      };
      if (from) place(from.lat, from.lng);
      m.on("click", (e) => place(e.latlng.lat, e.latlng.lng));
      map.current = m;
      setTimeout(() => m.invalidateSize(), 150);
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, [open, startLat, startLng]);

  const useMyLocation = () =>
    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        map.current?.setView([lat, lng], 18);
        map.current?.fire("click", { latlng: { lat, lng } });
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description="Tap the map to drop the pin, or drag it to fine-tune." size="lg">
        <div className="relative h-[min(60vh,420px)] border-y border-border">
          <div ref={el} className="absolute inset-0 z-0" role="application" aria-label="Map for picking an address" />
          <Button type="button" size="sm" variant="secondary" className="absolute right-3 top-3 z-[500]" onClick={useMyLocation}>
            <LocateFixed /> Where I am
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <p className="min-w-0 flex-1 text-[13.5px]" aria-live="polite">
            {!point ? (
              <span className="text-muted-foreground">Tap the map where the house is.</span>
            ) : looking ? (
              <span className="text-muted-foreground">Finding the address…</span>
            ) : place?.label ? (
              <span className="flex items-start gap-1.5 font-medium">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {place.label}
              </span>
            ) : (
              <span className="text-muted-foreground">No street address here. The pin is still saved, and you can type the address yourself.</span>
            )}
          </p>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!point || looking || !place}
            onClick={() => {
              if (!place) return;
              onPick(place);
              onOpenChange(false);
            }}
          >
            Use this spot
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
