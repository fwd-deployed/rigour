export type Theme = "light" | "dark";

export const themeCookie = "rigour-theme";

export const themeNames = {
  light: "Mist Parchment",
  dark: "Night Stone",
} satisfies Record<Theme, string>;
