import { userFromRequestCookie } from "@/lib/auth";
import { viewCart } from "@/lib/commerce/cart";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await userFromRequestCookie(req);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json(await viewCart(user));
}
