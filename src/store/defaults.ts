import type { WorkspaceDefaults } from "./types";

export const DEFAULT_SETTINGS: WorkspaceDefaults = {
  timeoutMs: 30_000,
  verifySsl: true,
  followRedirects: true,
  proxyUrl: "",
};

export const SESSION_STORAGE_KEY = "velloz.workbench.session.v2";

export const STANDALONE_COLLECTION_ID = "__velloz_standalone__";

export function isStandaloneCollection(col: { id: string } | null | undefined): boolean {
  return col?.id === STANDALONE_COLLECTION_ID;
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}
