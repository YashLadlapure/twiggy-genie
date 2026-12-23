import { z } from "zod";
import { DEMO_USERS, query } from "./db";
import { ALLERGENS, DIETS, normaliseAllergens, type Diet } from "./guardrails";
import { CITIES, cityCentre, normaliseCity } from "./geo";

export interface User {
  id: string;
  email: string | null;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
}

const USER_COLUMNS = "id, email, name, address, city, lat, lng, diet, allergens, budget";

/** Profile fields a user can set. Shared by sign-up, profile edits and the eval token endpoint. */
export const ProfileInput = z.object({
  name: z.string().trim().max(80).optional(),
  address: z.string().trim().max(200).optional(),
  city: z
    .string()
    .refine((c) => normaliseCity(c) !== null, { message: `city must be one of ${CITIES.join(", ")}` }),
  diet: z.enum(DIETS),
  allergens: z
    .array(z.string())
    .max(ALLERGENS.length * 3)
    .default([]),
  budget: z.number().int().min(50).max(100000).default(500),
});
export type ProfileInput = z.infer<typeof ProfileInput>;

export async function getUser(id: string): Promise<User | null> {
  const rows = await query<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function getUserByEmail(email: string): Promise<(User & { password_hash: string | null }) | null> {
  const rows = await query<User & { password_hash: string | null }>(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [email.trim().toLowerCase()],
  );
  return rows[0] ?? null;
}

export async function createUser(
  profile: ProfileInput,
  login?: { email: string; passwordHash: string },
  opts: { isEval?: boolean } = {},
): Promise<User> {
  const city = normaliseCity(profile.city)!;
  const { lat, lng } = cityCentre(city);
  const rows = await query<User>(
    `INSERT INTO users (email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING ${USER_COLUMNS}`,
    [
      login?.email.trim().toLowerCase() ?? null,
      login?.passwordHash ?? null,
      profile.name ?? "",
      profile.address || `${city} (city centre)`,
      city,
      lat,
      lng,
      profile.diet,
      normaliseAllergens(profile.allergens),
      profile.budget,
      opts.isEval ?? false,
    ],
  );
  return rows[0];
}

export async function updateProfile(userId: string, profile: ProfileInput): Promise<User> {
  const city = normaliseCity(profile.city)!;
  const { lat, lng } = cityCentre(city);
  const rows = await query<User>(
    `UPDATE users SET name = $2, address = $3, city = $4, lat = $5, lng = $6, diet = $7, allergens = $8, budget = $9
     WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [
      userId,
      profile.name ?? "",
      profile.address || `${city} (city centre)`,
      city,
      lat,
      lng,
      profile.diet,
      normaliseAllergens(profile.allergens),
      profile.budget,
    ],
  );
  return rows[0];
}

/**
 * Demo accounts are shared by every reviewer, so each login starts them fresh:
 * the profile goes back to its seeded values and the cart is emptied. Orders are kept.
 */
export async function resetIfDemoUser(user: User): Promise<User> {
  const demo = DEMO_USERS.find((d) => d.email === user.email);
  if (!demo) return user;
  await query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
  return updateProfile(user.id, {
    name: demo.name,
    address: demo.address,
    city: demo.city,
    diet: demo.diet,
    allergens: [...demo.allergens],
    budget: demo.budget,
  });
}
