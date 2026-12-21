import { convertToModelMessages, type UIMessage } from "ai";
import { userFromRequestCookie } from "@/lib/auth";
import { runGenieTurn } from "@/lib/genie/agent";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Genie chat: streams the reply and every tool call to the browser. */
export async function POST(req: Request) {
  const user = await userFromRequestCookie(req);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { messages }: { messages: UIMessage[] } = await req.json();
  // Keep the prompt small: the last 30 messages are plenty for an ordering conversation.
  const recent = messages.slice(-30);
  const { result } = await runGenieTurn(user, convertToModelMessages(recent));
  return result.toUIMessageStreamResponse({
    onError: (e) => (e instanceof Error && /quota|rate|429/i.test(e.message) ? "The AI service is busy (free-tier rate limit). Please try again in a minute." : "Genie hit an error. Please try again."),
  });
}
