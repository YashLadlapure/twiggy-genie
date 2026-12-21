import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "../session";
import { TopBar } from "../TopBar";
import { ProfileClient } from "./ProfileClient";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  return (
    <>
      <TopBar signedIn />
      <ProfileClient user={user} origin={origin} />
    </>
  );
}
