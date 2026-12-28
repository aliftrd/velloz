import type {
  Collection,
  FlowDocument,
  FlowEdge,
  FlowNode,
  FlowNodeKind,
  FlowSourcePort,
  Folder,
  RequestItem,
} from "../types/velloz";

export const FLOW_NODE_WIDTH = 236;
export const FLOW_GRID_SIZE = 16;

export function snapToGrid(value: number, grid = FLOW_GRID_SIZE): number {
  return Math.round(value / grid) * grid;
}

export function getNodeHeight(node: FlowNode): number {
  switch (node.kind) {
    case "start":
      return 64;
    case "request":
      return 96;
    case "extract":
      return Math.max(82, 56 + Math.min(node.config.mappings?.length ?? 1, 3) * 18);
    case "condition":
      return 96;
    case "delay":
      return 74;
    case "output":
      return 74;
  }
}

export function getSourcePorts(kind: FlowNodeKind): { port: FlowSourcePort; label: string }[] {
  switch (kind) {
    case "condition":
      return [
        { port: "true", label: "True" },
        { port: "false", label: "False" },
      ];
    case "request":
      return [
        { port: "out", label: "OK" },
        { port: "error", label: "Err" },
      ];
    case "output":
      return [];
    default:
      return [{ port: "out", label: "Out" }];
  }
}

export function getPortAnchor(
  node: FlowNode,
  side: "in" | "out",
  port: FlowSourcePort = "out",
): { x: number; y: number } {
  const h = getNodeHeight(node);
  if (side === "in") {
    return { x: node.x, y: node.y + h / 2 };
  }
  const ports = getSourcePorts(node.kind);
  const idx = Math.max(
    0,
    ports.findIndex((p) => p.port === port),
  );
  if (ports.length <= 1) {
    return { x: node.x + FLOW_NODE_WIDTH, y: node.y + h / 2 };
  }
  // Spread 2 output ports cleanly along right edge
  const frac = idx === 0 ? 0.36 : 0.7;
  return { x: node.x + FLOW_NODE_WIDTH, y: node.y + h * frac };
}

export function computeBezierPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { d: string; midX: number; midY: number } {
  const dx = Math.max(60, Math.abs(x2 - x1) * 0.45);
  const c1x = x1 + dx;
  const c1y = y1;
  const c2x = x2 - dx;
  const c2y = y2;
  const d = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
  // Cubic Bezier midpoint at t = 0.5
  const midX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
  const midY = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2;
  return { d, midX, midY };
}

/**
 * Returns true if adding edge (sourceId -> targetId) would create a cycle in the graph.
 */
export function wouldCreateCycle(
  edges: FlowEdge[],
  sourceId: string,
  targetId: string,
): boolean {
  if (sourceId === targetId) return true;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.sourceNodeId) ?? [];
    list.push(e.targetNodeId);
    adj.set(e.sourceNodeId, list);
  }
  // If we can reach sourceId starting from targetId, adding sourceId -> targetId closes a cycle
  const visited = new Set<string>();
  const stack = [targetId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === sourceId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of adj.get(cur) ?? []) {
      stack.push(next);
    }
  }
  return false;
}

/**
 * Returns true if the graph contains any cycle.
 */
export function detectCycle(nodes: FlowNode[], edges: FlowEdge[]): boolean {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (!inDegree.has(e.sourceNodeId) || !inDegree.has(e.targetNodeId)) continue;
    adj.get(e.sourceNodeId)!.push(e.targetNodeId);
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) ?? 0) + 1);
  }
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  let visitedCount = 0;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    visitedCount += 1;
    for (const next of adj.get(cur) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }
  return visitedCount !== nodes.length;
}

/**
 * Assigns clean left-to-right topological columns to all nodes in a flow.
 */
export function autoLayoutFlow(flow: FlowDocument): FlowNode[] {
  const nodes = flow.nodes;
  if (nodes.length === 0) return nodes;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of flow.edges) {
    if (!nodeMap.has(e.sourceNodeId) || !nodeMap.has(e.targetNodeId)) continue;
    outgoing.get(e.sourceNodeId)!.push(e.targetNodeId);
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) ?? 0) + 1);
  }

  const level = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if (n.kind === "start" || (inDegree.get(n.id) ?? 0) === 0) {
      level.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    level.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  let guard = 0;
  while (queue.length > 0 && guard < nodes.length * 10) {
    guard += 1;
    const cur = queue.shift()!;
    const curLvl = level.get(cur) ?? 0;
    for (const next of outgoing.get(cur) ?? []) {
      const candidate = curLvl + 1;
      if ((level.get(next) ?? -1) < candidate) {
        level.set(next, candidate);
      }
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg <= 0) {
        queue.push(next);
      }
    }
  }

  const columns = new Map<number, FlowNode[]>();
  for (const n of nodes) {
    const col = level.get(n.id) ?? 0;
    const arr = columns.get(col) ?? [];
    arr.push(n);
    columns.set(col, arr);
  }

  const colSpacing = 304;
  const rowGap = 36;
  const startX = 64;
  const startY = 80;
  const nextPositions = new Map<string, { x: number; y: number }>();

  const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);
  for (const col of sortedCols) {
    const colNodes = columns.get(col)!;
    colNodes.sort((a, b) => a.y - b.y);
    let y = startY;
    for (const n of colNodes) {
      nextPositions.set(n.id, {
        x: snapToGrid(startX + col * colSpacing),
        y: snapToGrid(y),
      });
      y += getNodeHeight(n) + rowGap;
    }
  }

  return nodes.map((n) => {
    const pos = nextPositions.get(n.id);
    return pos ? { ...n, x: pos.x, y: pos.y } : n;
  });
}

export function findCollectionRequest(
  collections: Collection[],
  collectionId?: string | null,
  requestId?: string | null,
): { collection: Collection; folderId: string | null; request: RequestItem } | null {
  if (!requestId) return null;
  const searchFolders = (
    folders: Folder[],
  ): { folderId: string; request: RequestItem } | null => {
    for (const f of folders) {
      const hit = f.requests.find((r) => r.id === requestId);
      if (hit) return { folderId: f.id, request: hit };
      const sub = searchFolders(f.folders);
      if (sub) return sub;
    }
    return null;
  };

  const candidates = collectionId
    ? collections.filter((c) => c.id === collectionId)
    : collections;
  for (const col of candidates) {
    const rootHit = col.requests.find((r) => r.id === requestId);
    if (rootHit) return { collection: col, folderId: null, request: rootHit };
    const fldHit = searchFolders(col.folders);
    if (fldHit) return { collection: col, folderId: fldHit.folderId, request: fldHit.request };
  }
  // Fallback: search across all collections in case the request moved
  if (collectionId) {
    return findCollectionRequest(collections, null, requestId);
  }
  return null;
}

/**
 * Safely navigates dot/bracket paths like `body.data.token`, `data.items[0].id`, or `headers["x-token"]`.
 */
export function resolvePathExpression(expression: string, context: Record<string, unknown>): unknown {
  const trimmed = expression.trim();
  if (!trimmed) return undefined;
  const normalized = trimmed.replace(/\[(\d+)\]/g, ".$1").replace(/\["([^"]+)"\]/g, ".$1").replace(/\['([^']+)'\]/g, ".$1");
  const segments = normalized.split(".").filter(Boolean);
  let cur: unknown = context;
  for (const seg of segments) {
    if (cur === null || cur === undefined || typeof cur !== "object") {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/**
 * Evaluates a boolean condition expression against `{ status, ok, body, headers, vars, durationMs }`.
 */
export function evaluateConditionExpression(
  expression: string,
  context: {
    status: number;
    ok: boolean;
    body: unknown;
    headers: Record<string, string>;
    vars: Record<string, string>;
    durationMs: number;
  },
): boolean {
  const expr = expression.trim();
  if (!expr) return context.ok;
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function(
      "status",
      "ok",
      "body",
      "headers",
      "vars",
      "durationMs",
      `"use strict"; return Boolean(${expr});`,
    );
    return Boolean(
      fn(
        context.status,
        context.ok,
        context.body,
        context.headers,
        context.vars,
        context.durationMs,
      ),
    );
  } catch {
    return false;
  }
}

export function interpolateTemplate(
  input: string,
  vars: Record<string, string>,
): string {
  return input.replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match,
  );
}

export function createDefaultNode(
  kind: FlowNodeKind,
  x: number,
  y: number,
  overrides?: Partial<FlowNode>,
): FlowNode {
  const id = `fnode-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const defaults: Record<FlowNodeKind, { title: string; config: FlowNode["config"] }> = {
    start: { title: "Start", config: {} },
    request: {
      title: "HTTP Request",
      config: { overrideMethod: "GET", overrideUrl: "{{base_url}}/get" },
    },
    extract: {
      title: "Extract Variables",
      config: {
        mappings: [{ id: `fmap-${Date.now()}`, targetVar: "token", expression: "body.data.token" }],
        syncToEnv: false,
      },
    },
    condition: {
      title: "Condition",
      config: { expression: "status >= 200 && status < 300" },
    },
    delay: {
      title: "Delay",
      config: { delayMs: 500 },
    },
    output: {
      title: "Output",
      config: { label: "Flow Result", logToConsole: true },
    },
  };
  const base = defaults[kind];
  return {
    id,
    kind,
    title: overrides?.title ?? base.title,
    x: snapToGrid(x),
    y: snapToGrid(y),
    config: { ...base.config, ...overrides?.config },
  };
}
