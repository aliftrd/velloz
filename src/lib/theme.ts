export type ThemeMode = "light" | "dark";

export const VELLOZ_PALETTE = {
  yellow: "#FDE047",
  cyan: "#5CE1E6",
  lavender: "#C4B5FD",
  mint: "#6EE7B7",
  pink: "#F9A8D4",
  coral: "#FB7185",
  inkDark: "#1E1B2E",
  inkBorder: "#111111",
} as const;

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.setAttribute("data-theme", mode);
}
