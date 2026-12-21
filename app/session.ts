import { cookies } from "next/headers";
import { SESSION_COOKIE, userFromSessionJwt } from "@/lib/auth";

/** The signed-in user in a server component, or null. */
export async function currentUser() {
  const jar = await cookies();
  return userFromSessionJwt(jar.get(SESSION_COOKIE)?.value);
}
