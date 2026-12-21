import { randomUUID } from "node:crypto";
import { z } from "zod";
import { issueApiToken } from "@/lib/auth";
import { createUser, ProfileInput } from "@/lib/users";

export const dynamic = "force-dynamic";

/**
 * Contract for automated tests: creates a fresh user with the given profile and returns
 * a bearer token for /mcp. Each call is a new, isolated user with an empty cart.
 */
const EvalProfile = ProfileInput.extend({
  // The contract's examples omit city/budget sometimes; give safe defaults.
  city: ProfileInput.shape.city.default("Bengaluru"),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = EvalProfile.safeParse(body ?? {});
  if (!parsed.success) {
    return Response.json({ error: "Invalid profile", details: z.treeifyError(parsed.error) }, { status: 400 });
  }
  const user = await createUser(
    { ...parsed.data, name: parsed.data.name ?? `Eval user ${randomUUID().slice(0, 8)}` },
    undefined,
    { isEval: true },
  );
  const token = await issueApiToken(user.id, "eval");
  return Response.json({ token, user_id: user.id, profile: { diet: user.diet, allergens: user.allergens, city: user.city, budget: user.budget } });
}
