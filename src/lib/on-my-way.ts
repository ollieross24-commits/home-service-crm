import { ROAD_FACTOR, haversineKm, type LatLng } from "./route-plan";

/** Average town driving speed used for the arrival estimate. */
export const DRIVE_KMH = 40;

/** Minutes to drive between two points, rounded up to the next 5 (never under 5). An estimate, not live traffic. */
export function etaMinutes(from: LatLng, to: LatLng): number {
  const minutes = ((haversineKm(from, to) * ROAD_FACTOR) / DRIVE_KMH) * 60;
  return Math.max(5, Math.ceil(minutes / 5) * 5);
}

export type OnMyWayInput = { customerName: string; techName: string; company: string; address: string | null; etaMinutes: number | null; late?: boolean };

/** The text the crew member sends, ready for their own messages app. Nothing is sent from here. */
export function onMyWayMessage(i: OnMyWayInput): string {
  const first = i.customerName.trim().split(/\s+/)[0] || "there";
  const tech = i.techName.trim().split(/\s+/)[0] || "your technician";
  const eta = i.etaMinutes ? ` and should be there in about ${i.etaMinutes} minutes` : "";
  const intro = `Hi ${first}, it's ${tech} from ${i.company}.`;
  if (i.late) return `${intro} I'm running a bit behind${eta}. Sorry for the wait!`;
  return `${intro} I'm on my way${i.address ? ` to ${i.address}` : ""}${eta}.`;
}

/** An sms: link that opens a new message with the text filled in (works on iPhone and Android). */
export function smsLink(phone: string, body: string): string {
  return `sms:${phone}?&body=${encodeURIComponent(body)}`;
}
