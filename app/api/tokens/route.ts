import { issueApiToken, userFromRequestCookie } from "@/lib/auth";

/** Creates a personal MCP bearer token for the signed-in user (shown once). */
export async function POST(req: Request) {
  const user = await userFromRequestCookie(req);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ token: await issueApiToken(user.id, "personal") });
}
