import { describe, expect, it } from "vitest";
import { addToCart, viewCart } from "@/lib/commerce/cart";
import { DEMO_USERS, query } from "@/lib/db";
import { getUserByEmail, resetIfDemoUser, updateProfile } from "@/lib/users";
import { makeUser } from "./helpers";

async function demoUser(email: string) {
  const u = await getUserByEmail(email);
  if (!u) throw new Error(`demo user ${email} was not seeded`);
  const { password_hash: _, ...user } = u;
  return user;
}

describe("demo accounts", () => {
  it("are seeded with their listed profiles", async () => {
    for (const d of DEMO_USERS) {
      const u = await demoUser(d.email);
      expect(u.diet).toBe(d.diet);
      expect(u.city).toBe(d.city);
    }
  });

  it("start with an empty cart and their seeded profile on each login", async () => {
    const user = await demoUser("veg@twiggy.test");
    const [dish] = await query<{ id: string }>(
      `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open AND d.veg_type = 'veg' AND NOT ('peanut' = ANY(d.allergens))
       ORDER BY d.id LIMIT 1`,
    );
    await addToCart(user, { dish_id: dish.id, quantity: 1 });
    const changed = await updateProfile(user.id, { city: "Pune", diet: "nonveg", allergens: [], budget: 900 });

    const fresh = await resetIfDemoUser(changed);
    expect(fresh).toMatchObject({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 });
    expect((await viewCart(fresh)).items).toHaveLength(0);
  });

  it("leaves ordinary accounts alone", async () => {
    const user = await makeUser({ city: "Mumbai", diet: "jain", allergens: [] });
    expect(await resetIfDemoUser(user)).toEqual(user);
  });
});
