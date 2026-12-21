"use client";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"];

export interface ProfileValues {
  name?: string;
  address?: string;
  city?: string;
  diet?: string;
  allergens?: string[];
  budget?: number;
}

/** Shared by sign-up and the profile page. */
export function ProfileFields({ initial = {} }: { initial?: ProfileValues }) {
  return (
    <>
      <label>
        Name
        <input name="name" defaultValue={initial.name} maxLength={80} />
      </label>
      <label>
        Delivery address
        <input name="address" defaultValue={initial.address} required minLength={5} maxLength={200} />
      </label>
      <div className="grid2">
        <label>
          City
          <select name="city" defaultValue={initial.city ?? "Bengaluru"}>
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Diet
          <select name="diet" defaultValue={initial.diet ?? "veg"}>
            <option value="veg">Vegetarian</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-vegetarian</option>
          </select>
        </label>
      </div>
      <fieldset style={{ border: "1px solid var(--line)", borderRadius: 10 }}>
        <legend className="small muted">Allergies</legend>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
          {ALLERGENS.map((a) => (
            <label key={a} style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
              <input type="checkbox" name="allergens" value={a} defaultChecked={initial.allergens?.includes(a)} style={{ width: "auto" }} />
              {a.replace("_", " ")}
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Usual budget per order (₹)
        <input name="budget" type="number" min={50} max={100000} defaultValue={initial.budget ?? 500} required />
      </label>
    </>
  );
}

export function readProfile(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    address: String(form.get("address") ?? ""),
    city: String(form.get("city")),
    diet: String(form.get("diet")),
    allergens: form.getAll("allergens").map(String),
    budget: Number(form.get("budget")),
  };
}
