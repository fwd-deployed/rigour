import { cookies } from "next/headers";
import { themeCookie, type Theme } from "./theme";

export async function currentTheme(): Promise<Theme> {
  return (await cookies()).get(themeCookie)?.value === "dark"
    ? "dark"
    : "light";
}
