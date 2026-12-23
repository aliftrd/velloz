import type { HttpMethod } from "../types/velloz";

export type ThemeMode = "light" | "dark";

export const VELLOZ_PALETTE = {
  primary: "#156CD6",
  primaryBrand: "#2589FF",
  primarySoft: "#EBF5FF",
  canvasLight: "#F4F7FB",
  canvasDark: "#0F141E",
  surfaceLight: "#FFFFFF",
  surfaceDark: "#182030",
  mascotSlate: "#2E3A4B",
  mascotScarf: "#F8C246",
  mascotBeak: "#FF9B42",
  success: "#047857",
  warning: "#B45309",
  danger: "#B91C1C",
  httpAccent: "#7C5CFF",
  graphqlAccent: "#F45D7A",
  websocketAccent: "#22C58B",
  sseAccent: "#FB923C",
} as const;

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.setAttribute("data-theme", mode);
  document.documentElement.classList.toggle("dark", mode === "dark");
}

export function methodBadgeStyle(method?: HttpMethod | string): {
  backgroundColor: string;
  color: string;
} {
  switch ((method ?? "GET").toUpperCase()) {
    case "GET":
      return { backgroundColor: "var(--vz-method-get-bg)", color: "var(--vz-method-get-fg)" };
    case "POST":
      return { backgroundColor: "var(--vz-method-post-bg)", color: "var(--vz-method-post-fg)" };
    case "PUT":
      return { backgroundColor: "var(--vz-method-put-bg)", color: "var(--vz-method-put-fg)" };
    case "PATCH":
      return { backgroundColor: "var(--vz-method-patch-bg)", color: "var(--vz-method-patch-fg)" };
    case "DELETE":
      return { backgroundColor: "var(--vz-method-delete-bg)", color: "var(--vz-method-delete-fg)" };
    case "HEAD":
      return { backgroundColor: "var(--vz-method-head-bg)", color: "var(--vz-method-head-fg)" };
    case "OPTIONS":
      return {
        backgroundColor: "var(--vz-method-options-bg)",
        color: "var(--vz-method-options-fg)",
      };
    case "GQL":
    case "GRAPHQL":
      return { backgroundColor: "var(--vz-graphql-bg)", color: "var(--vz-graphql-text)" };
    case "WS":
    case "WEBSOCKET":
      return { backgroundColor: "var(--vz-websocket-bg)", color: "var(--vz-websocket-text)" };
    case "SSE":
      return { backgroundColor: "var(--vz-sse-bg)", color: "var(--vz-sse-text)" };
    default:
      return { backgroundColor: "var(--vz-primary-soft)", color: "var(--vz-primary)" };
  }
}
