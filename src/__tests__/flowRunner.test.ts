import { describe, expect, it, vi } from "vitest";
import {
  autoLayoutFlow,
  computeBezierPath,
  detectCycle,
  evaluateConditionExpression,
  resolvePathExpression,
  wouldCreateCycle,
} from "../lib/flowGraph";
import { buildEffectiveRequest, runFlowGraph } from "../lib/flowRunner";
import type { Collection, FlowDocument, FlowEdgeRunState, HttpResponse } from "../types/velloz";

function makeResponse(status: number, bodyObj: unknown): HttpResponse {
  const body = JSON.stringify(bodyObj);
  return {
    status,
    statusText: status >= 400 ? "Error" : "OK",
    headers: [{ id: "h1", key: "content-type", value: "application/json", enabled: true }],
    cookies: [],
    body,
    isBinary: false,
    sizeBytes: body.length,
    timing: { dnsMs: 1, tcpMs: 1, tlsMs: 1, ttfbMs: 5, downloadMs: 1, totalMs: 9 },
    tests: [],
    consoleLogs: [],
    error: null,
  };
}

describe("flowGraph utilities", () => {
  it("computes Bezier path and prevents self-loops and cycles", () => {
    const bez = computeBezierPath(0, 100, 300, 100);
    expect(bez.d).toContain("M 0 100 C");
    expect(bez.midX).toBe(150);
    expect(bez.midY).toBe(100);

    const edges = [
      { id: "e1", sourceNodeId: "a", sourcePort: "out" as const, targetNodeId: "b", targetPort: "in" as const },
      { id: "e2", sourceNodeId: "b", sourcePort: "out" as const, targetNodeId: "c", targetPort: "in" as const },
    ];
    expect(wouldCreateCycle(edges, "a", "a")).toBe(true);
    expect(wouldCreateCycle(edges, "c", "a")).toBe(true);
    expect(wouldCreateCycle(edges, "a", "c")).toBe(false);
    expect(detectCycle(
      [
        { id: "a", kind: "start", title: "A", x: 0, y: 0, config: {} },
        { id: "b", kind: "request", title: "B", x: 0, y: 0, config: {} },
        { id: "c", kind: "output", title: "C", x: 0, y: 0, config: {} },
      ],
      edges,
    )).toBe(false);
  });

  it("auto-layouts nodes into topological left-to-right columns", () => {
    const flow: FlowDocument = {
      id: "f1",
      workspaceId: "ws1",
      name: "Layout",
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        { id: "start", kind: "start", title: "Start", x: 500, y: 300, config: {} },
        { id: "req", kind: "request", title: "Login", x: 10, y: 10, config: {} },
        { id: "out", kind: "output", title: "Done", x: 0, y: 0, config: {} },
      ],
      edges: [
        { id: "e1", sourceNodeId: "start", sourcePort: "out", targetNodeId: "req", targetPort: "in" },
        { id: "e2", sourceNodeId: "req", sourcePort: "out", targetNodeId: "out", targetPort: "in" },
      ],
      updatedAt: "",
    };
    const laidOut = autoLayoutFlow(flow);
    const byId = new Map(laidOut.map((n) => [n.id, n]));
    expect(byId.get("start")!.x).toBeLessThan(byId.get("req")!.x);
    expect(byId.get("req")!.x).toBeLessThan(byId.get("out")!.x);
  });

  it("resolves nested JSON path expressions and condition expressions safely", () => {
    const ctx = {
      body: { data: { token: "abc-123", items: [{ id: 42 }] } },
      headers: { "x-req": "ok" },
    };
    expect(resolvePathExpression("body.data.token", ctx)).toBe("abc-123");
    expect(resolvePathExpression("body.data.items[0].id", ctx)).toBe(42);
    expect(resolvePathExpression("body.missing.field", ctx)).toBeUndefined();

    expect(
      evaluateConditionExpression("status === 200 && body.ok === true", {
        status: 200,
        ok: true,
        body: { ok: true },
        headers: {},
        vars: {},
        durationMs: 12,
      }),
    ).toBe(true);
    expect(
      evaluateConditionExpression("status === 200 && body.ok === true", {
        status: 500,
        ok: false,
        body: { ok: false },
        headers: {},
        vars: {},
        durationMs: 12,
      }),
    ).toBe(false);
  });
});

describe("runFlowGraph DAG execution", () => {
  it("propagates extracted variables downstream and skips false branch", async () => {
    const flow: FlowDocument = {
      id: "flow-auth",
      workspaceId: "ws-default",
      name: "Auth Chain",
      viewport: { x: 0, y: 0, zoom: 1 },
      syncExtractedToEnv: true,
      nodes: [
        { id: "n-start", kind: "start", title: "Start", x: 0, y: 0, config: {} },
        {
          id: "n-login",
          kind: "request",
          title: "Login",
          x: 200,
          y: 0,
          config: { overrideMethod: "POST", overrideUrl: "{{baseUrl}}/login" },
        },
        {
          id: "n-extract",
          kind: "extract",
          title: "Extract Token",
          x: 400,
          y: 0,
          config: {
            mappings: [{ id: "m1", targetVar: "token", expression: "body.data.token" }],
          },
        },
        {
          id: "n-cond",
          kind: "condition",
          title: "Has Token?",
          x: 600,
          y: 0,
          config: { expression: "Boolean(vars.token)" },
        },
        {
          id: "n-profile",
          kind: "request",
          title: "Profile",
          x: 800,
          y: 0,
          config: { overrideMethod: "GET", overrideUrl: "{{baseUrl}}/profile?t={{token}}" },
        },
        {
          id: "n-fallback",
          kind: "output",
          title: "Fallback",
          x: 800,
          y: 120,
          config: { label: "No token", logToConsole: false },
        },
      ],
      edges: [
        { id: "e1", sourceNodeId: "n-start", sourcePort: "out", targetNodeId: "n-login", targetPort: "in" },
        { id: "e2", sourceNodeId: "n-login", sourcePort: "out", targetNodeId: "n-extract", targetPort: "in" },
        { id: "e3", sourceNodeId: "n-extract", sourcePort: "out", targetNodeId: "n-cond", targetPort: "in" },
        { id: "e4", sourceNodeId: "n-cond", sourcePort: "true", targetNodeId: "n-profile", targetPort: "in" },
        { id: "e5", sourceNodeId: "n-cond", sourcePort: "false", targetNodeId: "n-fallback", targetPort: "in" },
      ],
      updatedAt: "",
    };

    const executor = vi.fn(async (_ws: string, req: { url: string }, vars: Record<string, string>) => {
      if (req.url.includes("/login")) {
        return makeResponse(200, { ok: true, data: { token: "jwt-xyz" } });
      }
      expect(vars.token).toBe("jwt-xyz");
      return makeResponse(200, { user: "pingo" });
    });

    const edgeStates: Record<string, FlowEdgeRunState> = {};
    const pulsedEdges: string[] = [];
    const envUpdates: Record<string, string | null>[] = [];

    const result = await runFlowGraph(
      flow,
      {
        workspaceId: "ws-default",
        collections: [],
        baseVars: { baseUrl: "https://api.example.com" },
        executor,
      },
      {
        onNodeState: () => {},
        onEdgeState: (id, st) => {
          edgeStates[id] = st;
        },
        onEdgePulse: (id) => {
          pulsedEdges.push(id);
        },
        onFlowVarsChange: () => {},
        onEnvUpdates: (patch) => envUpdates.push(patch),
      },
    );

    expect(result.ok).toBe(true);
    expect(result.flowVars.token).toBe("jwt-xyz");
    expect(result.nodeStates["n-profile"].status).toBe("success");
    expect(result.nodeStates["n-fallback"].status).toBe("skipped");
    expect(edgeStates["e5"]).toBe("skipped");
    expect(pulsedEdges).toContain("e1");
    expect(pulsedEdges).toContain("e4");
    expect(envUpdates).toEqual([{ token: "jwt-xyz" }]);
    expect(executor).toHaveBeenCalledTimes(2);
  });

  it("refuses to execute graphs with cycles", async () => {
    const flow: FlowDocument = {
      id: "flow-cyc",
      workspaceId: "ws-default",
      name: "Cyclic",
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        { id: "a", kind: "request", title: "A", x: 0, y: 0, config: {} },
        { id: "b", kind: "request", title: "B", x: 200, y: 0, config: {} },
      ],
      edges: [
        { id: "e1", sourceNodeId: "a", sourcePort: "out", targetNodeId: "b", targetPort: "in" },
        { id: "e2", sourceNodeId: "b", sourcePort: "out", targetNodeId: "a", targetPort: "in" },
      ],
      updatedAt: "",
    };

    const result = await runFlowGraph(
      flow,
      { workspaceId: "ws-default", collections: [], baseVars: {} },
      {
        onNodeState: () => {},
        onEdgeState: () => {},
        onEdgePulse: () => {},
        onFlowVarsChange: () => {},
      },
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/cycle/i);
  });

  it("prefers inlineRequest overrides (body, params, headers, auth) without mutating linked collection request", () => {
    const collections: Collection[] = [
      {
        id: "col-1",
        workspaceId: "ws-default",
        name: "API",
        revision: 1,
        folders: [],
        requests: [
          {
            id: "req-1",
            name: "Create User",
            method: "POST",
            url: "https://api.example.com/users",
            params: [],
            headers: [],
            body: { mode: "raw", language: "json", content: '{"name":"orig"}' },
            preRequestScript: "",
            testScript: "",
          },
        ],
      },
    ];

    const effective = buildEffectiveRequest(
      {
        id: "fn-1",
        kind: "request",
        title: "Create User (Flow)",
        x: 0,
        y: 0,
        config: {
          collectionId: "col-1",
          requestId: "req-1",
          inlineRequest: {
            id: "req-override",
            name: "Create User",
            method: "POST",
            url: "https://api.example.com/users?dryRun=true",
            params: [{ id: "p1", key: "dryRun", value: "true", enabled: true }],
            headers: [{ id: "h1", key: "X-Flow", value: "1", enabled: true }],
            auth: { type: "bearer", token: "{{token}}" },
            body: { mode: "raw", language: "json", content: '{"name":"flow-user"}' },
            preRequestScript: "console.log('pre')",
            testScript: "console.log('post')",
          },
        },
      },
      collections,
    );

    expect(effective.params).toEqual([{ id: "p1", key: "dryRun", value: "true", enabled: true }]);
    expect(effective.headers).toEqual([{ id: "h1", key: "X-Flow", value: "1", enabled: true }]);
    expect(effective.auth).toEqual({ type: "bearer", token: "{{token}}" });
    expect(effective.body).toEqual({ mode: "raw", language: "json", content: '{"name":"flow-user"}' });
    expect(effective.preRequestScript).toBe("console.log('pre')");
    expect(effective.testScript).toBe("console.log('post')");
    // Linked collection request remains untouched
    expect(collections[0].requests[0].body).toEqual({
      mode: "raw",
      language: "json",
      content: '{"name":"orig"}',
    });
  });
});
