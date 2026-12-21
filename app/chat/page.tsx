import { redirect } from "next/navigation";
import { currentUser } from "../session";
import { TopBar } from "../TopBar";
import { ChatClient } from "./ChatClient";

export default async function ChatPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return (
    <>
      <TopBar signedIn />
      <ChatClient user={user} />
    </>
  );
}
