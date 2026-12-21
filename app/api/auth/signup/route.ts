import { z } from "zod";
import { createSessionJwt, hashPassword, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { createUser, getUserByEmail, ProfileInput } from "@/lib/users";

const Signup = ProfileInput.extend({
  email: z.email().max(120),
  password: z.string().min(8).max(100),
  address: z.string().trim().min(5).max(200),
});

export async function POST(req: Request) {
  const parsed = Signup.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  const { email, password, ...profile } = parsed.data;
  if (await getUserByEmail(email)) return Response.json({ error: "An account with this email already exists" }, { status: 409 });
  const user = await createUser(profile, { email, passwordHash: await hashPassword(password) });
  const res = Response.json({ user });
  res.headers.append("Set-Cookie", cookie(await createSessionJwt(user.id)));
  return res;
}

function cookie(value: string) {
  const o = sessionCookieOptions;
  return `${SESSION_COOKIE}=${value}; Path=${o.path}; Max-Age=${o.maxAge}; HttpOnly; SameSite=Lax${o.secure ? "; Secure" : ""}`;
}
