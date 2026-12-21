import { createUser, type ProfileInput, type User } from "@/lib/users";

export function makeUser(profile: Partial<ProfileInput> = {}): Promise<User> {
  return createUser(
    {
      city: "Bengaluru",
      diet: "nonveg",
      allergens: [],
      budget: 5000,
      ...profile,
    } as ProfileInput,
    undefined,
    { isEval: true },
  );
}
