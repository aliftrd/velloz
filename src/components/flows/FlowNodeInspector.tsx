import { useEffect, useState } from "react";
import {
  ChevronDown,
  ExternalLink,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { findCollectionRequest } from "../../lib/flowGraph";
import { buildEffectiveRequest } from "../../lib/flowRunner";
import { beautifyJson, minifyJson } from "../../lib/jsonFormat";
import { methodBadgeStyle } from "../../lib/theme";
import { buildUrlWithParams, syncParamsFromUrl } from "../../lib/urlParams";
import { cloneRequestItem } from "../../store/treeHelpers";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  AuthConfig,
  BodyConfig,
  FlowNode,
  FlowNodeRunState,
  HttpMethod,
  KeyValue,
  RequestItem,
} from "../../types/velloz";
import { CodeEditor } from "../shared/CodeEditor";
import { ColoredResponseBody } from "../shared/ColoredResponseBody";
import { KeyValueTable } from "../shared/KeyValueTable";
import { VarInput } from "../shared/VarInput";
import { AuthTab } from "../workbench/AuthTab";
import { HttpBodyTab } from "../workbench/HttpBodyTab";
import { HttpScriptsTab } from "../workbench/HttpScriptsTab";

interface FlowNodeInspectorProps {
  node: FlowNode;
  runState?: FlowNodeRunState;
  onUpdateNode: (nodeId: string, updater: (node: FlowNode) => FlowNode) => void;
  onDeleteNode: (nodeId: string) => void;
  onRunSingleNode: (node: FlowNode) => void;
  onClose: () => void;
}

type RequestEditorTab = "params" | "headers" | "auth" | "body" | "scripts" | "response";

const HTTP_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const DELAY_PRESETS = [250, 500, 1000, 2000];

export function FlowNodeInspector({
  node,
  runState,
  onUpdateNode,
  onDeleteNode,
  onRunSingleNode,
  onClose,
}: FlowNodeInspectorProps) {
  const { collections, openOrFocusRequestTab, showToast } = useWorkbenchStore();
  const [reqTab, setReqTab] = useState<RequestEditorTab>("body");
  const [resTab, setResTab] = useState<"body" | "headers" | "tests" | "console">("body");

  useEffect(() => {
    if (runState?.status === "success" || runState?.status === "error") {
      if (node.kind === "request") {
        setReqTab("response");
      }
    }
  }, [runState?.status, node.kind]);

  const linked =
    node.kind === "request"
      ? findCollectionRequest(collections, node.config.collectionId, node.config.requestId)
      : null;

  const effectiveReq: RequestItem | null =
    node.kind === "request" ? buildEffectiveRequest(node, collections) : null;

  const isCustomized = Boolean(linked && node.config.inlineRequest);
  const response = runState?.response ?? null;

  /**
   * Patches the flow node's request locally via `inlineRequest`, preserving the linked
   * collection request untouched until the user chooses to reset or open it.
   */
  const patchFlowRequest = (patch: Partial<RequestItem>) => {
    if (!effectiveReq) return;
    onUpdateNode(node.id, (n) => {
      const base: RequestItem = n.config.inlineRequest
        ? n.config.inlineRequest
        : cloneRequestItem(effectiveReq, false);
      const nextInline: RequestItem = {
        ...base,
        ...patch,
      };
      return {
        ...n,
        config: {
          ...n.config,
          inlineRequest: nextInline,
          overrideMethod: patch.method ?? n.config.overrideMethod ?? nextInline.method,
          overrideUrl: patch.url ?? n.config.overrideUrl ?? nextInline.url,
        },
      };
    });
  };

  const resetToLinked = () => {
    if (!linked) return;
    onUpdateNode(node.id, (n) => ({
      ...n,
      config: {
        ...n.config,
        inlineRequest: null,
        overrideMethod: linked.request.method,
        overrideUrl: linked.request.url,
      },
    }));
    showToast(`Reset "${node.title}" to linked request`, "info");
  };

  const handleUrlChange = (url: string) => {
    if (!effectiveReq) return;
    const syncedParams = syncParamsFromUrl(url, effectiveReq.params);
    patchFlowRequest({ url, params: syncedParams });
  };

  const handleParamsChange = (params: KeyValue[]) => {
    if (!effectiveReq) return;
    const nextUrl = buildUrlWithParams(effectiveReq.url, params);
    patchFlowRequest({ params, url: nextUrl });
  };

  const handleBeautify = () => {
    if (!effectiveReq || effectiveReq.body.mode !== "raw") return;
    try {
      const content = beautifyJson(effectiveReq.body.content);
      patchFlowRequest({
        body: { mode: "raw", language: effectiveReq.body.language, content },
      });
    } catch {
      showToast("Invalid JSON body", "error");
    }
  };

  const handleMinify = () => {
    if (!effectiveReq || effectiveReq.body.mode !== "raw") return;
    try {
      const content = minifyJson(effectiveReq.body.content);
      patchFlowRequest({
        body: { mode: "raw", language: effectiveReq.body.language, content },
      });
    } catch {
      showToast("Invalid JSON body", "error");
    }
  };

  const activeParamsCount = effectiveReq?.params.filter((p) => p.enabled && p.key.trim()).length ?? 0;
  const activeHeadersCount = effectiveReq?.headers.filter((h) => h.enabled && h.key.trim()).length ?? 0;
  const hasAuth = Boolean(effectiveReq?.auth && effectiveReq.auth.type !== "inherit" && effectiveReq.auth.type !== "none");
  const hasBody = Boolean(effectiveReq?.body && effectiveReq.body.mode !== "none");
  const hasScripts = Boolean(effectiveReq?.preRequestScript.trim() || effectiveReq?.testScript.trim());

  return (
    <aside
      aria-label="Flow node inspector"
      className={`vz-card flex min-h-0 shrink-0 flex-col overflow-hidden rounded-[20px] ${
        node.kind === "request" ? "w-[440px] max-w-[46vw]" : "w-80"
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--vz-border-card)] p-2.5">
        <input
          aria-label="Node title"
          value={node.title}
          onChange={(e) => onUpdateNode(node.id, (n) => ({ ...n, title: e.target.value }))}
          className="h-8 min-w-0 flex-1 rounded-xl border border-transparent bg-[var(--vz-surface-subtle)] px-2.5 text-xs font-bold text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
        />
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Delete selected node"
            title="Delete node"
            onClick={() => onDeleteNode(node.id)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Close inspector"
            title="Close inspector"
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2.5 text-xs">
        {node.kind === "start" && (
          <div className="rounded-xl bg-[var(--vz-surface-subtle)] p-3 text-[11px] leading-relaxed text-[var(--vz-text-secondary)]">
            Entry point for this flow. Connect its output port to one or more Request nodes to kick
            off execution (multiple wires run in parallel).
          </div>
        )}

        {node.kind === "request" && effectiveReq && (
          <>
            {/* Top Request Bar */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-[var(--vz-text-secondary)]">Request</span>
                  {isCustomized && (
                    <span className="rounded-full bg-[var(--vz-warning-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--vz-warning-fg)]">
                      Flow Override
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {isCustomized && (
                    <button
                      type="button"
                      onClick={resetToLinked}
                      title="Discard flow overrides and re-sync from collection request"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      Reset
                    </button>
                  )}
                  {linked && (
                    <button
                      type="button"
                      onClick={() =>
                        openOrFocusRequestTab(linked.request, linked.collection.id, linked.folderId)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--vz-primary)] hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                      Open
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-1">
                <div className="relative shrink-0">
                  <select
                    aria-label="Node HTTP method"
                    value={effectiveReq.method}
                    onChange={(e) => patchFlowRequest({ method: e.target.value as HttpMethod })}
                    style={methodBadgeStyle(effectiveReq.method)}
                    className="h-8 appearance-none rounded-full pl-3 pr-6 font-mono text-[11px] font-bold outline-none"
                  >
                    {HTTP_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--vz-text-muted)]"
                    strokeWidth={2}
                  />
                </div>
                <div className="min-w-0 flex-1 px-1">
                  <VarInput
                    ariaLabel="Node request URL"
                    value={effectiveReq.url}
                    onChange={handleUrlChange}
                    placeholder="{{base_url}}/endpoint"
                    className="font-mono text-[11px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onRunSingleNode(node)}
                  aria-label="Run This Node"
                  title="Run this node"
                  className="vz-btn-primary inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-semibold"
                >
                  <Play className="h-3 w-3" strokeWidth={2} />
                  Run
                </button>
              </div>
            </div>

            {runState?.error && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--vz-danger-fg)]/30 bg-[var(--vz-danger-bg)] p-2.5 text-[11px] font-medium text-[var(--vz-danger-fg)]"
              >
                {runState.error}
              </div>
            )}

            {/* Request Editor Section Tabs */}
            <div
              role="tablist"
              aria-label="Flow request sections"
              className="vz-no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--vz-border-card)] pb-1.5"
            >
              {(
                [
                  { id: "params", label: "Params", badge: activeParamsCount || undefined },
                  { id: "headers", label: "Headers", badge: activeHeadersCount || undefined },
                  { id: "auth", label: "Auth", dot: hasAuth },
                  { id: "body", label: "Body", dot: hasBody },
                  { id: "scripts", label: "Scripts", dot: hasScripts },
                  {
                    id: "response",
                    label: "Response",
                    status: response?.status,
                  },
                ] as {
                  id: RequestEditorTab;
                  label: string;
                  badge?: number;
                  dot?: boolean;
                  status?: number;
                }[]
              ).map((tab) => {
                const active = reqTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setReqTab(tab.id)}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.badge !== undefined && (
                      <span className="font-mono text-[10px] text-[var(--vz-text-muted)]">
                        {tab.badge}
                      </span>
                    )}
                    {tab.dot && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--vz-success-fg)]" />
                    )}
                    {tab.status !== undefined && (
                      <span
                        className="rounded-full px-1.5 font-mono text-[9px] font-bold"
                        style={{
                          backgroundColor:
                            tab.status >= 400 || tab.status === 0
                              ? "var(--vz-danger-bg)"
                              : "var(--vz-success-bg)",
                          color:
                            tab.status >= 400 || tab.status === 0
                              ? "var(--vz-danger-fg)"
                              : "var(--vz-success-fg)",
                        }}
                      >
                        {tab.status}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Active Tab Panel */}
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-0.5">
              {reqTab === "params" && (
                <KeyValueTable
                  rows={effectiveReq.params}
                  onChange={handleParamsChange}
                  keyPlaceholder="Param"
                  valuePlaceholder="Value or {{var}}"
                />
              )}

              {reqTab === "headers" && (
                <KeyValueTable
                  rows={effectiveReq.headers}
                  onChange={(headers) => patchFlowRequest({ headers })}
                  keyPlaceholder="Header"
                  valuePlaceholder="Value or {{var}}"
                  enableHeaderTemplates
                />
              )}

              {reqTab === "auth" && (
                <AuthTab
                  compact
                  auth={effectiveReq.auth ?? { type: "inherit" }}
                  onChange={(auth: AuthConfig) => patchFlowRequest({ auth })}
                />
              )}

              {reqTab === "body" && (
                <div className="min-h-[240px] flex-1">
                  <HttpBodyTab
                    tabId={`flow-${node.id}`}
                    body={effectiveReq.body}
                    bodyMode={effectiveReq.body.mode}
                    rawLang={effectiveReq.body.mode === "raw" ? effectiveReq.body.language : "json"}
                    rawBody={effectiveReq.body.mode === "raw" ? effectiveReq.body.content : ""}
                    formData={effectiveReq.body.mode === "formdata" ? effectiveReq.body.entries : []}
                    urlEncoded={effectiveReq.body.mode === "urlencoded" ? effectiveReq.body.entries : []}
                    onChangeBody={(body: BodyConfig) => patchFlowRequest({ body })}
                    onBeautify={handleBeautify}
                    onMinify={handleMinify}
                  />
                </div>
              )}

              {reqTab === "scripts" && (
                <div className="min-h-[240px] flex-1">
                  <HttpScriptsTab
                    preRequestScript={effectiveReq.preRequestScript}
                    testScript={effectiveReq.testScript}
                    onChangePre={(preRequestScript) => patchFlowRequest({ preRequestScript })}
                    onChangePost={(testScript) => patchFlowRequest({ testScript })}
                  />
                </div>
              )}

              {reqTab === "response" && (
                response ? (
                  <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                        style={{
                          backgroundColor:
                            response.status >= 400 || response.status === 0
                              ? "var(--vz-danger-bg)"
                              : "var(--vz-success-bg)",
                          color:
                            response.status >= 400 || response.status === 0
                              ? "var(--vz-danger-fg)"
                              : "var(--vz-success-fg)",
                        }}
                      >
                        {response.status} {response.statusText}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--vz-text-muted)]">
                        {response.timing?.totalMs ?? runState?.durationMs ?? 0}ms
                      </span>
                    </div>

                    <div className="flex items-center gap-1 border-b border-[var(--vz-border-card)] pb-1.5">
                      {(["body", "headers", "tests", "console"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setResTab(t)}
                          className={`rounded-lg px-2 py-1 text-[10px] font-semibold capitalize ${
                            resTab === t
                              ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                              : "text-[var(--vz-text-muted)] hover:text-[var(--vz-text-primary)]"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>

                    <div className="min-h-32 flex-1 overflow-auto rounded-xl bg-[var(--vz-surface)] p-2 font-mono text-[11px]">
                      {resTab === "body" && (
                        <ColoredResponseBody
                          content={response.body}
                          contentType={response.contentType}
                        />
                      )}
                      {resTab === "headers" && (
                        <div className="flex flex-col gap-1">
                          {response.headers.length === 0 ? (
                            <span className="text-[var(--vz-text-muted)]">No headers</span>
                          ) : (
                            response.headers.map((h) => (
                              <div key={h.id} className="break-all">
                                <span className="font-semibold text-[var(--vz-syn-key)]">
                                  {h.key}:
                                </span>{" "}
                                <span className="text-[var(--vz-text-secondary)]">{h.value}</span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                      {resTab === "tests" && (
                        <div className="flex flex-col gap-1">
                          {response.tests.length === 0 ? (
                            <span className="text-[var(--vz-text-muted)]">No tests ran</span>
                          ) : (
                            response.tests.map((t, i) => (
                              <div
                                key={i}
                                className={
                                  t.passed
                                    ? "text-[var(--vz-success-fg)]"
                                    : "text-[var(--vz-danger-fg)]"
                                }
                              >
                                {t.passed ? "PASS" : "FAIL"} — {t.name}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                      {resTab === "console" && (
                        <div className="flex flex-col gap-1">
                          {response.consoleLogs.length === 0 ? (
                            <span className="text-[var(--vz-text-muted)]">No console logs</span>
                          ) : (
                            response.consoleLogs.map((l, i) => (
                              <div key={i} className="break-all text-[var(--vz-text-secondary)]">
                                {l}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-6 text-center text-[11px] text-[var(--vz-text-muted)]">
                    <p>No response yet. Run this node or the entire flow to inspect the output.</p>
                    <button
                      type="button"
                      onClick={() => onRunSingleNode(node)}
                      className="vz-btn-primary inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                    >
                      <Play className="h-3 w-3" strokeWidth={2} />
                      Run This Node
                    </button>
                  </div>
                )
              )}
            </div>
          </>
        )}

        {node.kind === "extract" && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--vz-text-secondary)]">
                Variable Mappings
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    config: {
                      ...n.config,
                      mappings: [
                        ...(n.config.mappings ?? []),
                        {
                          id: `fmap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                          targetVar: "",
                          expression: "body.",
                        },
                      ],
                    },
                  }))
                }
                className="inline-flex items-center gap-1 rounded-full bg-[var(--vz-primary-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--vz-primary)]"
              >
                <Plus className="h-3 w-3" strokeWidth={2} /> Add
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {(node.config.mappings ?? []).map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      aria-label="Target variable name"
                      value={m.targetVar}
                      onChange={(e) =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          config: {
                            ...n.config,
                            mappings: (n.config.mappings ?? []).map((item) =>
                              item.id === m.id ? { ...item, targetVar: e.target.value } : item,
                            ),
                          },
                        }))
                      }
                      placeholder="token"
                      className="h-7 min-w-0 flex-1 rounded-lg border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2 font-mono text-[11px] font-semibold text-[var(--vz-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                    />
                    <button
                      type="button"
                      aria-label="Remove mapping"
                      onClick={() =>
                        onUpdateNode(node.id, (n) => ({
                          ...n,
                          config: {
                            ...n.config,
                            mappings: (n.config.mappings ?? []).filter((item) => item.id !== m.id),
                          },
                        }))
                      }
                      className="rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>
                  <input
                    aria-label="Extraction path expression"
                    value={m.expression}
                    onChange={(e) =>
                      onUpdateNode(node.id, (n) => ({
                        ...n,
                        config: {
                          ...n.config,
                          mappings: (n.config.mappings ?? []).map((item) =>
                            item.id === m.id ? { ...item, expression: e.target.value } : item,
                          ),
                        },
                      }))
                    }
                    placeholder="body.data.token"
                    className="h-7 w-full rounded-lg border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2 font-mono text-[11px] text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                  />
                </div>
              ))}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[var(--vz-surface-subtle)] px-3 py-2">
              <span className="font-semibold text-[var(--vz-text-secondary)]">
                Write to Active Environment
              </span>
              <input
                type="checkbox"
                checked={Boolean(node.config.syncToEnv)}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    config: { ...n.config, syncToEnv: e.target.checked },
                  }))
                }
                className="h-4 w-4 accent-[var(--vz-primary-brand)]"
              />
            </label>

            {runState?.extractedVars && Object.keys(runState.extractedVars).length > 0 && (
              <div className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5">
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--vz-text-muted)]">
                  Last Extracted
                </div>
                <div className="flex flex-col gap-1 font-mono text-[11px]">
                  {Object.entries(runState.extractedVars).map(([k, v]) => (
                    <div key={k} className="break-all">
                      <span className="font-semibold text-[var(--vz-primary)]">{k}:</span>{" "}
                      <span className="text-[var(--vz-text-secondary)]">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {node.kind === "condition" && (
          <div className="flex flex-col gap-2">
            <span className="font-semibold text-[var(--vz-text-secondary)]">
              Branch Expression (JS)
            </span>
            <p className="text-[11px] text-[var(--vz-text-muted)]">
              Available: <code className="font-mono">status</code>,{" "}
              <code className="font-mono">ok</code>, <code className="font-mono">body</code>,{" "}
              <code className="font-mono">headers</code>, <code className="font-mono">vars</code>,{" "}
              <code className="font-mono">durationMs</code>
            </p>
            <div className="overflow-hidden rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)]">
              <CodeEditor
                ariaLabel="Condition expression"
                language="javascript"
                minHeight="96px"
                value={node.config.expression ?? "status >= 200 && status < 300"}
                onChange={(val) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    config: { ...n.config, expression: val },
                  }))
                }
              />
            </div>
            {runState?.branchTaken && (
              <div
                className="rounded-xl px-3 py-2 text-[11px] font-bold"
                style={{
                  backgroundColor:
                    runState.branchTaken === "true"
                      ? "var(--vz-success-bg)"
                      : "var(--vz-warning-bg)",
                  color:
                    runState.branchTaken === "true"
                      ? "var(--vz-success-fg)"
                      : "var(--vz-warning-fg)",
                }}
              >
                Last run took: {runState.branchTaken.toUpperCase()}
              </div>
            )}
          </div>
        )}

        {node.kind === "delay" && (
          <div className="flex flex-col gap-2">
            <label htmlFor="flow-delay-ms" className="font-semibold text-[var(--vz-text-secondary)]">
              Delay Duration (ms)
            </label>
            <input
              id="flow-delay-ms"
              type="number"
              min={0}
              max={30000}
              step={50}
              value={node.config.delayMs ?? 500}
              onChange={(e) =>
                onUpdateNode(node.id, (n) => ({
                  ...n,
                  config: { ...n.config, delayMs: Math.max(0, Number(e.target.value) || 0) },
                }))
              }
              className="h-9 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
            />
            <div className="flex flex-wrap gap-1.5">
              {DELAY_PRESETS.map((ms) => (
                <button
                  key={ms}
                  type="button"
                  onClick={() =>
                    onUpdateNode(node.id, (n) => ({
                      ...n,
                      config: { ...n.config, delayMs: ms },
                    }))
                  }
                  className="vz-btn-pill rounded-full px-3 py-1 font-mono text-[11px] font-semibold"
                >
                  {ms >= 1000 ? `${ms / 1000}s` : `${ms}ms`}
                </button>
              ))}
            </div>
          </div>
        )}

        {node.kind === "output" && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="flow-output-label" className="font-semibold text-[var(--vz-text-secondary)]">
                Output Label
              </label>
              <input
                id="flow-output-label"
                value={node.config.label ?? ""}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    config: { ...n.config, label: e.target.value },
                  }))
                }
                placeholder="Flow Result"
                className="h-9 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
              />
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[var(--vz-surface-subtle)] px-3 py-2">
              <span className="font-semibold text-[var(--vz-text-secondary)]">Log to Console</span>
              <input
                type="checkbox"
                checked={node.config.logToConsole !== false}
                onChange={(e) =>
                  onUpdateNode(node.id, (n) => ({
                    ...n,
                    config: { ...n.config, logToConsole: e.target.checked },
                  }))
                }
                className="h-4 w-4 accent-[var(--vz-primary-brand)]"
              />
            </label>

            {runState?.outputText && (
              <pre className="max-h-56 overflow-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5 font-mono text-[11px] text-[var(--vz-text-secondary)]">
                {runState.outputText}
              </pre>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
