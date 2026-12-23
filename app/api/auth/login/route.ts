import { z } from "zod";
import { createSessionJwt, SESSION_COOKIE, sessionCookieOptions, verifyPassword } from "@/lib/auth";
import { getUserByEmail, resetIfDemoUser } from "@/lib/users";

const Login = z.object({ email: z.string().max(120), password: z.string().max(100) });

export async function POST(req: Request) {
  const parsed = Login.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Email and password are required" }, { status: 400 });
  const user = await getUserByEmail(parsed.data.email);
  // Same message for unknown email and wrong password.
  if (!user?.password_hash || !(await verifyPassword(parsed.data.password, user.password_hash))) {
    return Response.json({ error: "Wrong email or password" }, { status: 401 });
  }
  const { password_hash: _, ...account } = user;
  const safe = await resetIfDemoUser(account);
  const o = sessionCookieOptions;
  const res = Response.json({ user: safe });
  res.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${await createSessionJwt(user.id)}; Path=${o.path}; Max-Age=${o.maxAge}; HttpOnly; SameSite=Lax${o.secure ? "; Secure" : ""}`,
  );
  return res;
}
