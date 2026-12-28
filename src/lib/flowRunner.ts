import type {
  Collection,
  FlowDocument,
  FlowEdgeRunState,
  FlowNode,
  FlowNodeRunState,
  HttpResponse,
  RequestItem,
} from "../types/velloz";
import {
  detectCycle,
  evaluateConditionExpression,
  findCollectionRequest,
  interpolateTemplate,
  resolvePathExpression,
} from "./flowGraph";
import { isTauriRuntime, sendHttpRequest } from "./tauri";

export interface FlowExecutionCallbacks {
  onNodeState: (nodeId: string, state: FlowNodeRunState) => void;
  onEdgeState: (edgeId: string, state: FlowEdgeRunState) => void;
  onEdgePulse: (edgeId: string, variant: "success" | "error") => void;
  onFlowVarsChange: (vars: Record<string, string>) => void;
  onEnvUpdates?: (envUpdates: Record<string, string | null>, globalUpdates?: Record<string, string | null>) => void;
  onLog?: (level: "info" | "warn" | "error" | "network", message: string) => void;
}

export interface FlowExecutionOptions {
  workspaceId: string;
  collections: Collection[];
  baseVars: Record<string, string>;
  slowMo?: boolean;
  signal?: AbortSignal;
  executor?: (
    workspaceId: string,
    request: RequestItem,
    vars: Record<string, string>,
  ) => Promise<HttpResponse>;
}

export interface FlowRunResult {
  ok: boolean;
  aborted: boolean;
  error?: string;
  flowVars: Record<string, string>;
  nodeStates: Record<string, FlowNodeRunState>;
}

interface PayloadContext {
  status: number;
  ok: boolean;
  body: unknown;
  rawBody: string;
  headers: Record<string, string>;
  durationMs: number;
  response: HttpResponse | null;
}

function parseBodySafe(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function buildHeaderMap(headers: { key: string; value: string; enabled: boolean }[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of headers) {
    if (h.enabled && h.key.trim()) {
      map[h.key.trim().toLowerCase()] = h.value;
    }
  }
  return map;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function defaultExecuteRequest(
  workspaceId: string,
  request: RequestItem,
  vars: Record<string, string>,
): Promise<HttpResponse> {
  if (isTauriRuntime()) {
    return sendHttpRequest(workspaceId, request, vars);
  }
  // Browser / Vitest fallback using fetch
  let url = interpolateTemplate(request.url, vars);
  const enabledParams = request.params.filter((p) => p.enabled && p.key.trim());
  if (enabledParams.length > 0 && !url.includes("?")) {
    const qs = new URLSearchParams();
    for (const p of enabledParams) {
      qs.append(p.key.trim(), interpolateTemplate(p.value, vars));
    }
    url = `${url}?${qs.toString()}`;
  }

  const start = performance.now();
  const headers: Record<string, string> = {};
  for (const h of request.headers) {
    if (h.enabled && h.key.trim()) {
      headers[h.key.trim()] = interpolateTemplate(h.value, vars);
    }
  }

  // Apply basic auth types in browser fallback
  if (request.auth?.type === "bearer" && request.auth.token) {
    headers["Authorization"] = `Bearer ${interpolateTemplate(request.auth.token, vars)}`;
  } else if (request.auth?.type === "basic") {
    const u = interpolateTemplate(request.auth.username, vars);
    const p = interpolateTemplate(request.auth.password, vars);
    headers["Authorization"] = `Basic ${btoa(`${u}:${p}`)}`;
  } else if (request.auth?.type === "apikey" && request.auth.key) {
    const k = interpolateTemplate(request.auth.key, vars);
    const v = interpolateTemplate(request.auth.value, vars);
    if (request.auth.in === "query") {
      url += `${url.includes("?") ? "&" : "?"}${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    } else {
      headers[k] = v;
    }
  }

  let body: BodyInit | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    if (request.body.mode === "raw" && request.body.content) {
      body = interpolateTemplate(request.body.content, vars);
    } else if (request.body.mode === "urlencoded") {
      const form = new URLSearchParams();
      for (const e of request.body.entries) {
        if (e.enabled && e.key.trim()) {
          form.append(e.key.trim(), interpolateTemplate(e.value, vars));
        }
      }
      body = form.toString();
      if (!headers["Content-Type"] && !headers["content-type"]) {
        headers["Content-Type"] = "application/x-www-form-urlencoded";
      }
    } else if (request.body.mode === "formdata") {
      const fd = new FormData();
      for (const e of request.body.entries) {
        if (e.enabled && e.key.trim()) {
          fd.append(e.key.trim(), interpolateTemplate(e.value, vars));
        }
      }
      body = fd;
    } else if (request.body.mode === "graphql") {
      body = JSON.stringify({
        query: interpolateTemplate(request.body.query, vars),
        variables: (() => {
          try {
            return JSON.parse(interpolateTemplate(request.body.variables || "{}", vars));
          } catch {
            return {};
          }
        })(),
      });
      if (!headers["Content-Type"] && !headers["content-type"]) {
        headers["Content-Type"] = "application/json";
      }
    }
  }

  const resp = await fetch(url, {
    method: request.method,
    headers,
    body,
  });
  const text = await resp.text();
  const durationMs = Math.round(performance.now() - start);
  const respHeaders = Array.from(resp.headers.entries()).map(([key, value], i) => ({
    id: `fh-${i}`,
    key,
    value,
    enabled: true,
  }));
  return {
    status: resp.status,
    statusText: resp.statusText,
    headers: respHeaders,
    cookies: [],
    body: text,
    isBinary: false,
    sizeBytes: text.length,
    timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: durationMs, downloadMs: 0, totalMs: durationMs },
    tests: [],
    consoleLogs: [],
    resolvedUrl: url,
    resolvedMethod: request.method,
    contentType: resp.headers.get("content-type") ?? undefined,
    error: null,
  };
}

export function buildEffectiveRequest(node: FlowNode, collections: Collection[]): RequestItem {
  if (node.config.inlineRequest) {
    return {
      ...node.config.inlineRequest,
      method: node.config.overrideMethod ?? node.config.inlineRequest.method,
      url: node.config.overrideUrl ?? node.config.inlineRequest.url,
    };
  }
  const found = findCollectionRequest(
    collections,
    node.config.collectionId,
    node.config.requestId,
  );
  if (found) {
    return {
      ...found.request,
      method: node.config.overrideMethod ?? found.request.method,
      url: node.config.overrideUrl ?? found.request.url,
    };
  }
  return {
    id: node.id,
    name: node.title || "Flow Request",
    protocol: "http",
    method: node.config.overrideMethod ?? "GET",
    url: node.config.overrideUrl ?? "{{base_url}}/get",
    params: [],
    headers: [],
    auth: { type: "inherit" },
    body: { mode: "none" },
    preRequestScript: "",
    testScript: "",
  };
}

export async function runFlowGraph(
  flow: FlowDocument,
  options: FlowExecutionOptions,
  callbacks: FlowExecutionCallbacks,
): Promise<FlowRunResult> {
  if (flow.nodes.length === 0) {
    return { ok: true, aborted: false, flowVars: { ...options.baseVars }, nodeStates: {} };
  }
  if (detectCycle(flow.nodes, flow.edges)) {
    const error = "Flow contains a cycle. Remove circular wires before running.";
    callbacks.onLog?.("error", error);
    return { ok: false, aborted: false, error, flowVars: { ...options.baseVars }, nodeStates: {} };
  }

  const executor = options.executor ?? defaultExecuteRequest;
  const paceMs = options.slowMo ? 650 : 180;
  const nodeMap = new Map(flow.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, typeof flow.edges>();
  const outgoing = new Map<string, typeof flow.edges>();
  for (const n of flow.nodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of flow.edges) {
    if (!nodeMap.has(e.sourceNodeId) || !nodeMap.has(e.targetNodeId)) continue;
    incoming.get(e.targetNodeId)!.push(e);
    outgoing.get(e.sourceNodeId)!.push(e);
  }

  const nodeStates: Record<string, FlowNodeRunState> = {};
  const nodePayloads = new Map<string, PayloadContext>();
  const activeEdges = new Set<string>();
  const skippedEdges = new Set<string>();
  const completedNodes = new Set<string>();
  const flowVars: Record<string, string> = {};

  const getMergedVars = () => ({ ...options.baseVars, ...flowVars });

  // Reset visual states
  for (const n of flow.nodes) {
    nodeStates[n.id] = { status: "queued" };
    callbacks.onNodeState(n.id, nodeStates[n.id]);
  }
  for (const e of flow.edges) {
    callbacks.onEdgeState(e.id, "idle");
  }

  let aborted = false;
  let hasError = false;

  const markBranchSkipped = (edgeId: string) => {
    if (skippedEdges.has(edgeId) || activeEdges.has(edgeId)) return;
    skippedEdges.add(edgeId);
    callbacks.onEdgeState(edgeId, "skipped");
  };

  const executeNode = async (node: FlowNode): Promise<void> => {
    if (options.signal?.aborted) {
      aborted = true;
      return;
    }

    const inEdges = incoming.get(node.id) ?? [];
    // If all incoming edges were skipped (and there is at least one), skip this node too
    if (inEdges.length > 0 && inEdges.every((e) => skippedEdges.has(e.id))) {
      nodeStates[node.id] = { status: "skipped" };
      callbacks.onNodeState(node.id, nodeStates[node.id]);
      completedNodes.add(node.id);
      for (const oe of outgoing.get(node.id) ?? []) {
        markBranchSkipped(oe.id);
      }
      return;
    }

    // Grab the most recent active upstream payload for Extract / Condition / Output
    const upstreamPayload: PayloadContext = (() => {
      for (let i = inEdges.length - 1; i >= 0; i--) {
        const edge = inEdges[i];
        if (!skippedEdges.has(edge.id) && nodePayloads.has(edge.sourceNodeId)) {
          return nodePayloads.get(edge.sourceNodeId)!;
        }
      }
      return {
        status: 0,
        ok: true,
        body: null,
        rawBody: "",
        headers: {},
        durationMs: 0,
        response: null,
      };
    })();

    const startedAt = performance.now();
    nodeStates[node.id] = { status: "running" };
    callbacks.onNodeState(node.id, nodeStates[node.id]);

    const outEdges = outgoing.get(node.id) ?? [];
    let chosenPort: "out" | "error" | "true" | "false" = "out";
    let payload: PayloadContext = upstreamPayload;

    try {
      if (node.kind === "start") {
        if (options.slowMo) await sleepAbortable(220, options.signal);
        nodeStates[node.id] = {
          status: "success",
          durationMs: Math.round(performance.now() - startedAt),
        };
      } else if (node.kind === "request") {
        const req = buildEffectiveRequest(node, options.collections);
        const mergedVars = getMergedVars();
        callbacks.onLog?.("network", `[Flow] ${req.method} ${interpolateTemplate(req.url, mergedVars)}`);
        const res = await executor(options.workspaceId, req, mergedVars);
        const durationMs = res.timing?.totalMs ?? Math.round(performance.now() - startedAt);
        const isErr = Boolean(res.error) || res.status === 0 || res.status >= 400;

        if (res.envUpdates || res.globalUpdates) {
          for (const [k, v] of Object.entries(res.envUpdates ?? {})) {
            if (v === null) delete flowVars[k];
            else flowVars[k] = v;
          }
          callbacks.onFlowVarsChange({ ...flowVars });
          if (flow.syncExtractedToEnv) {
            callbacks.onEnvUpdates?.(res.envUpdates ?? {}, res.globalUpdates);
          }
        }
        for (const line of res.consoleLogs ?? []) {
          callbacks.onLog?.("info", `[Flow · ${node.title}] ${line}`);
        }

        payload = {
          status: res.status,
          ok: !isErr,
          body: parseBodySafe(res.body),
          rawBody: res.body,
          headers: buildHeaderMap(res.headers),
          durationMs,
          response: res,
        };

        if (isErr) {
          chosenPort = "error";
          hasError = hasError || !outEdges.some((e) => e.sourcePort === "error");
          nodeStates[node.id] = {
            status: "error",
            response: res,
            durationMs,
            error: res.error ?? `HTTP ${res.status} ${res.statusText}`,
          };
        } else {
          chosenPort = "out";
          nodeStates[node.id] = {
            status: "success",
            response: res,
            durationMs,
          };
        }
      } else if (node.kind === "extract") {
        const extractedVars: Record<string, string> = {};
        const envPatch: Record<string, string | null> = {};
        const ctx: Record<string, unknown> = {
          status: upstreamPayload.status,
          body: upstreamPayload.body,
          headers: upstreamPayload.headers,
          vars: getMergedVars(),
          durationMs: upstreamPayload.durationMs,
        };
        for (const m of node.config.mappings ?? []) {
          const key = m.targetVar.trim();
          if (!key) continue;
          const val = resolvePathExpression(m.expression, ctx);
          if (val !== undefined && val !== null) {
            const strVal = typeof val === "object" ? JSON.stringify(val) : String(val);
            extractedVars[key] = strVal;
            flowVars[key] = strVal;
            envPatch[key] = strVal;
          }
        }
        if (Object.keys(extractedVars).length > 0) {
          callbacks.onFlowVarsChange({ ...flowVars });
          if (node.config.syncToEnv || flow.syncExtractedToEnv) {
            callbacks.onEnvUpdates?.(envPatch);
          }
          callbacks.onLog?.(
            "info",
            `[Flow · ${node.title}] Extracted ${Object.keys(extractedVars).join(", ")}`,
          );
        }
        if (options.slowMo) await sleepAbortable(250, options.signal);
        nodeStates[node.id] = {
          status: "success",
          durationMs: Math.round(performance.now() - startedAt),
          extractedVars,
        };
      } else if (node.kind === "condition") {
        const expr = node.config.expression ?? "status >= 200 && status < 300";
        const passed = evaluateConditionExpression(expr, {
          status: upstreamPayload.status,
          ok: upstreamPayload.ok,
          body: upstreamPayload.body,
          headers: upstreamPayload.headers,
          vars: getMergedVars(),
          durationMs: upstreamPayload.durationMs,
        });
        chosenPort = passed ? "true" : "false";
        if (options.slowMo) await sleepAbortable(250, options.signal);
        nodeStates[node.id] = {
          status: "success",
          durationMs: Math.round(performance.now() - startedAt),
          branchTaken: passed ? "true" : "false",
        };
      } else if (node.kind === "delay") {
        const ms = Math.max(0, Math.min(30_000, node.config.delayMs ?? 500));
        await sleepAbortable(ms, options.signal);
        nodeStates[node.id] = {
          status: "success",
          durationMs: Math.round(performance.now() - startedAt),
        };
      } else if (node.kind === "output") {
        const summary =
          upstreamPayload.response
            ? `${upstreamPayload.status} ${upstreamPayload.response.statusText} · ${upstreamPayload.durationMs}ms`
            : upstreamPayload.rawBody || JSON.stringify(flowVars, null, 2);
        if (node.config.logToConsole !== false) {
          callbacks.onLog?.(
            "info",
            `[Flow Output · ${node.config.label || node.title}] ${summary}`,
          );
        }
        nodeStates[node.id] = {
          status: "success",
          durationMs: Math.round(performance.now() - startedAt),
          outputText: summary,
          response: upstreamPayload.response,
        };
      }
    } catch (err) {
      if (options.signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        aborted = true;
        nodeStates[node.id] = { status: "skipped", error: "Stopped by user" };
        callbacks.onNodeState(node.id, nodeStates[node.id]);
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      chosenPort = "error";
      hasError = hasError || !outEdges.some((e) => e.sourcePort === "error");
      nodeStates[node.id] = {
        status: "error",
        durationMs: Math.round(performance.now() - startedAt),
        error: message,
      };
      callbacks.onLog?.("error", `[Flow · ${node.title}] ${message}`);
    }

    nodePayloads.set(node.id, payload);
    callbacks.onNodeState(node.id, nodeStates[node.id]);
    completedNodes.add(node.id);

    // Trigger outgoing wires & pulses
    const edgesToPulse: string[] = [];
    for (const oe of outEdges) {
      const shouldFire =
        node.kind === "condition"
          ? oe.sourcePort === chosenPort
          : node.kind === "request"
            ? chosenPort === "error"
              ? oe.sourcePort === "error"
              : oe.sourcePort !== "error"
            : true;
      if (shouldFire) {
        activeEdges.add(oe.id);
        edgesToPulse.push(oe.id);
        callbacks.onEdgeState(oe.id, "streaming");
        callbacks.onEdgePulse(oe.id, chosenPort === "error" ? "error" : "success");
      } else {
        markBranchSkipped(oe.id);
      }
    }

    if (edgesToPulse.length > 0 && paceMs > 0) {
      try {
        await sleepAbortable(paceMs, options.signal);
      } catch {
        aborted = true;
        return;
      }
      for (const edgeId of edgesToPulse) {
        callbacks.onEdgeState(edgeId, chosenPort === "error" ? "error" : "success");
      }
    }
  };

  // Wave-based parallel DAG execution
  const remaining = new Set(flow.nodes.map((n) => n.id));
  while (remaining.size > 0 && !aborted) {
    if (options.signal?.aborted) {
      aborted = true;
      break;
    }
    const ready: FlowNode[] = [];
    for (const id of remaining) {
      const deps = incoming.get(id) ?? [];
      if (deps.every((e) => completedNodes.has(e.sourceNodeId))) {
        ready.push(nodeMap.get(id)!);
      }
    }
    if (ready.length === 0) break;
    for (const n of ready) remaining.delete(n.id);
    await Promise.all(ready.map((n) => executeNode(n)));
  }

  return {
    ok: !aborted && !hasError,
    aborted,
    flowVars,
    nodeStates,
  };
}

export async function runSingleFlowNode(
  node: FlowNode,
  collections: Collection[],
  workspaceId: string,
  vars: Record<string, string>,
): Promise<FlowNodeRunState> {
  const req = buildEffectiveRequest(node, collections);
  const start = performance.now();
  try {
    const res = await defaultExecuteRequest(workspaceId, req, vars);
    const durationMs = res.timing?.totalMs ?? Math.round(performance.now() - start);
    const isErr = Boolean(res.error) || res.status === 0 || res.status >= 400;
    return {
      status: isErr ? "error" : "success",
      response: res,
      durationMs,
      error: isErr ? (res.error ?? `HTTP ${res.status} ${res.statusText}`) : null,
    };
  } catch (err) {
    return {
      status: "error",
      durationMs: Math.round(performance.now() - start),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
