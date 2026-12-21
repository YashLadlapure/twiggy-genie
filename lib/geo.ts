import restaurants from "@/data/restaurants.json";

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export type City = (typeof CITIES)[number];

/** Average rider speed in city traffic, and a fixed pickup/handover buffer. */
const RIDER_KMPH = 25;
const HANDOVER_MINUTES = 5;

/**
 * Default delivery point for a city: the centre of that city's restaurants in the dataset.
 * Used when a user has not set their own coordinates (eval users only give a city).
 */
export function cityCentre(city: string): { lat: number; lng: number } {
  const inCity = restaurants.filter((r) => r.city.toLowerCase() === city.toLowerCase());
  if (inCity.length === 0) throw new Error(`Unknown city: ${city}`);
  const lat = inCity.reduce((s, r) => s + r.lat, 0) / inCity.length;
  const lng = inCity.reduce((s, r) => s + r.lng, 0) / inCity.length;
  return { lat: round5(lat), lng: round5(lng) };
}

export function normaliseCity(city: string): City | null {
  return CITIES.find((c) => c.toLowerCase() === city.trim().toLowerCase()) ?? null;
}

/** Great-circle distance in km (haversine). */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Travel minutes from restaurant to user: handover buffer + distance at rider speed. */
export function travelMinutes(from: { lat: number; lng: number }, to: { lat: number; lng: number }): number {
  return Math.round(HANDOVER_MINUTES + (distanceKm(from, to) / RIDER_KMPH) * 60);
}

/** Delivery ETA as the brief defines it: prep time + distance-based travel time. */
export function etaMinutes(prepMinutes: number, travel: number): number {
  return prepMinutes + travel;
}

function rad(deg: number) {
  return (deg * Math.PI) / 180;
}
function round5(n: number) {
  return Math.round(n * 1e5) / 1e5;
}
