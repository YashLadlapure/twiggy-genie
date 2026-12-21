import { z } from "zod";
import { userFromRequestCookie } from "@/lib/auth";
import { ProfileInput, updateProfile } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await userFromRequestCookie(req);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ user });
}

export async function PUT(req: Request) {
  const user = await userFromRequestCookie(req);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const parsed = ProfileInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  return Response.json({ user: await updateProfile(user.id, parsed.data) });
}
