import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import {
  CheckCircle2,
  Clock,
  Flag,
  GitBranch,
  Loader2,
  Play,
  Send,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { FLOW_NODE_WIDTH, getNodeHeight, getSourcePorts } from "../../lib/flowGraph";
import { methodBadgeStyle } from "../../lib/theme";
import type {
  FlowNode,
  FlowNodeRunState,
  FlowSourcePort,
  RequestItem,
} from "../../types/velloz";

interface FlowNodeCardProps {
  node: FlowNode;
  linkedRequest: RequestItem | null;
  selected: boolean;
  runState?: FlowNodeRunState;
  isConnecting: boolean;
  isValidInputTarget: boolean;
  isHoveredInput: boolean;
  onPointerDownNode: (e: ReactPointerEvent | ReactMouseEvent, node: FlowNode) => void;
  onStartWire: (e: ReactPointerEvent | ReactMouseEvent, node: FlowNode, port: FlowSourcePort) => void;
  onClickNode: (node: FlowNode) => void;
  onDoubleClickNode: (node: FlowNode) => void;
  onRunSingleNode: (node: FlowNode) => void;
  onDeleteNode: (nodeId: string) => void;
}

const KIND_META: Record<
  FlowNode["kind"],
  { label: string; icon: typeof Play; colorVar: string; bgVar: string }
> = {
  start: {
    label: "TRIGGER",
    icon: Play,
    colorVar: "var(--vz-primary)",
    bgVar: "var(--vz-primary-soft)",
  },
  request: {
    label: "REQUEST",
    icon: Send,
    colorVar: "var(--vz-http-text)",
    bgVar: "var(--vz-http-bg)",
  },
  extract: {
    label: "EXTRACT",
    icon: Sparkles,
    colorVar: "var(--vz-websocket-text)",
    bgVar: "var(--vz-websocket-bg)",
  },
  condition: {
    label: "BRANCH",
    icon: GitBranch,
    colorVar: "var(--vz-warning-fg)",
    bgVar: "var(--vz-warning-bg)",
  },
  delay: {
    label: "DELAY",
    icon: Clock,
    colorVar: "var(--vz-sse-text)",
    bgVar: "var(--vz-sse-bg)",
  },
  output: {
    label: "OUTPUT",
    icon: Flag,
    colorVar: "var(--vz-success-fg)",
    bgVar: "var(--vz-success-bg)",
  },
};

function portColor(port: FlowSourcePort): string {
  if (port === "true") return "var(--vz-success-fg)";
  if (port === "false") return "var(--vz-warning-fg)";
  if (port === "error") return "var(--vz-danger-fg)";
  return "var(--vz-primary-brand)";
}

export function FlowNodeCard({
  node,
  linkedRequest,
  selected,
  runState,
  isConnecting,
  isValidInputTarget,
  isHoveredInput,
  onPointerDownNode,
  onStartWire,
  onClickNode,
  onDoubleClickNode,
  onRunSingleNode,
  onDeleteNode,
}: FlowNodeCardProps) {
  const meta = KIND_META[node.kind];
  const Icon = meta.icon;
  const h = getNodeHeight(node);
  const outPorts = getSourcePorts(node.kind);
  const status = runState?.status ?? "idle";

  const inlineReq = node.config.inlineRequest ?? null;
  const methodBadge =
    node.kind === "request"
      ? (inlineReq?.protocol ?? linkedRequest?.protocol) === "graphql"
        ? "GQL"
        : (inlineReq?.protocol ?? linkedRequest?.protocol) === "websocket"
          ? "WS"
          : (inlineReq?.protocol ?? linkedRequest?.protocol) === "sse"
            ? "SSE"
            : (node.config.overrideMethod ?? inlineReq?.method ?? linkedRequest?.method ?? "GET")
      : null;

  const requestUrl =
    node.config.overrideUrl ?? inlineReq?.url ?? linkedRequest?.url ?? "{{base_url}}/get";

  const ringStyle =
    selected
      ? "shadow-[inset_0_0_0_2px_var(--vz-primary-brand),0_10px_28px_rgba(37,137,255,0.16)]"
      : status === "running"
        ? "shadow-[inset_0_0_0_2px_var(--vz-primary-brand),0_8px_24px_rgba(37,137,255,0.2)]"
        : status === "success"
          ? "shadow-[inset_0_0_0_1.5px_var(--vz-success-fg),var(--vz-shadow-card)]"
          : status === "error"
            ? "shadow-[inset_0_0_0_1.5px_var(--vz-danger-fg),var(--vz-shadow-card)]"
            : "border border-[var(--vz-border-card)] shadow-[var(--vz-shadow-card)] hover:shadow-[var(--vz-shadow-hover)]";

  return (
    <div
      data-flow-node-id={node.id}
      style={{
        left: `${node.x}px`,
        top: `${node.y}px`,
        width: `${FLOW_NODE_WIDTH}px`,
        height: `${h}px`,
      }}
      onPointerDown={(e) => onPointerDownNode(e, node)}
      onMouseDown={(e) => onPointerDownNode(e, node)}
      onClick={(e) => {
        e.stopPropagation();
        onClickNode(node);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClickNode(node);
      }}
      className={`group absolute flex select-none flex-col justify-between rounded-2xl bg-[var(--vz-surface)] px-3 py-2.5 transition-shadow duration-150 ${
        status === "skipped" ? "opacity-55" : ""
      } ${ringStyle}`}
    >
      {/* Input Port (left) */}
      {node.kind !== "start" && (
        <div
          data-flow-port="in"
          data-flow-port-node={node.id}
          title="Drop wire here"
          style={{ top: "50%", left: "-7px", transform: "translateY(-50%)" }}
          className={`absolute z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 bg-[var(--vz-surface)] transition-transform ${
            isHoveredInput
              ? "scale-125 border-[var(--vz-success-fg)] bg-[var(--vz-success-bg)]"
              : isConnecting && isValidInputTarget
                ? "scale-110 border-[var(--vz-primary-brand)]"
                : "border-[var(--vz-border-subtle)] group-hover:border-[var(--vz-primary-brand)]"
          }`}
        />
      )}

      {/* Output Port(s) (right) */}
      {outPorts.map((p, idx) => {
        const topPct = outPorts.length <= 1 ? "50%" : idx === 0 ? "36%" : "70%";
        const c = portColor(p.port);
        return (
          <button
            key={p.port}
            type="button"
            data-no-drag
            data-flow-port="out"
            data-flow-port-node={node.id}
            data-flow-port-name={p.port}
            aria-label={`Connect from ${node.title} ${p.label}`}
            title={`Drag to connect (${p.label})`}
            onPointerDown={(e) => onStartWire(e, node, p.port)}
            onMouseDown={(e) => onStartWire(e, node, p.port)}
            style={{
              top: topPct,
              right: "-7px",
              transform: "translateY(-50%)",
              borderColor: c,
            }}
            className="absolute z-10 flex h-3.5 w-3.5 cursor-crosshair items-center justify-center rounded-full border-2 bg-[var(--vz-surface)] transition-transform hover:scale-125"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: c }}
            />
          </button>
        );
      })}

      {/* Header row */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {node.kind === "request" && methodBadge ? (
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
              style={methodBadgeStyle(methodBadge)}
            >
              {methodBadge}
            </span>
          ) : (
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg"
              style={{ backgroundColor: meta.bgVar, color: meta.colorVar }}
            >
              <Icon className="h-3 w-3" strokeWidth={2} />
            </span>
          )}
          <span className="truncate text-xs font-bold text-[var(--vz-text-primary)]">
            {node.title}
          </span>
        </div>

        {/* Hover actions */}
        <div
          data-no-drag
          className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
        >
          {node.kind === "request" && (
            <button
              type="button"
              aria-label={`Run node ${node.title}`}
              title="Run this node"
              onClick={(e) => {
                e.stopPropagation();
                onRunSingleNode(node);
              }}
              className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
            >
              <Play className="h-3 w-3" strokeWidth={2} />
            </button>
          )}
          <button
            type="button"
            aria-label={`Delete node ${node.title}`}
            title="Delete node"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNode(node.id);
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
          >
            <Trash2 className="h-3 w-3" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Body content per node kind */}
      {node.kind === "request" && (
        <div className="truncate font-mono text-[11px] text-[var(--vz-text-muted)]">
          {requestUrl}
        </div>
      )}

      {node.kind === "extract" && (
        <div className="flex flex-col gap-0.5 overflow-hidden">
          {(node.config.mappings ?? []).slice(0, 3).map((m) => (
            <div key={m.id} className="flex items-center gap-1 truncate font-mono text-[10px]">
              <span className="rounded bg-[var(--vz-primary-soft)] px-1 font-semibold text-[var(--vz-primary)]">
                {m.targetVar || "var"}
              </span>
              <span className="text-[var(--vz-text-muted)]">←</span>
              <span className="truncate text-[var(--vz-text-secondary)]">
                {m.expression || "body"}
              </span>
            </div>
          ))}
        </div>
      )}

      {node.kind === "condition" && (
        <div className="flex flex-col gap-1">
          <div className="truncate rounded-lg bg-[var(--vz-surface-subtle)] px-2 py-1 font-mono text-[10px] text-[var(--vz-text-secondary)]">
            {node.config.expression || "status >= 200 && status < 300"}
          </div>
          <div className="flex items-center justify-end gap-2 pr-1 text-[9px] font-bold uppercase tracking-wide">
            <span style={{ color: "var(--vz-success-fg)" }}>True</span>
            <span style={{ color: "var(--vz-warning-fg)" }}>False</span>
          </div>
        </div>
      )}

      {node.kind === "delay" && (
        <div className="font-mono text-[11px] text-[var(--vz-text-muted)]">
          Wait {node.config.delayMs ?? 500}ms
        </div>
      )}

      {node.kind === "output" && (
        <div className="truncate font-mono text-[11px] text-[var(--vz-text-muted)]">
          {runState?.outputText || node.config.label || "Logs flow output"}
        </div>
      )}

      {/* Bottom status line */}
      {status !== "idle" && (
        <div className="flex items-center justify-between gap-1 text-[10px] font-semibold">
          {status === "running" && (
            <span className="inline-flex items-center gap-1 text-[var(--vz-primary)]">
              <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} />
              Running...
            </span>
          )}
          {status === "queued" && (
            <span className="text-[var(--vz-text-muted)]">Queued</span>
          )}
          {status === "skipped" && (
            <span className="text-[var(--vz-text-muted)]">Skipped</span>
          )}
          {status === "success" && (
            <span className="inline-flex items-center gap-1 text-[var(--vz-success-fg)]">
              <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
              {runState?.response
                ? `${runState.response.status} OK`
                : runState?.branchTaken
                  ? `Branch: ${runState.branchTaken}`
                  : runState?.extractedVars
                    ? `${Object.keys(runState.extractedVars).length} vars`
                    : "Done"}
            </span>
          )}
          {status === "error" && (
            <span className="inline-flex min-w-0 items-center gap-1 truncate text-[var(--vz-danger-fg)]">
              <XCircle className="h-3 w-3 shrink-0" strokeWidth={2} />
              <span className="truncate">{runState?.error || "Failed"}</span>
            </span>
          )}
          {runState?.durationMs !== undefined && status !== "running" && (
            <span className="shrink-0 font-mono text-[var(--vz-text-muted)]">
              {runState.durationMs}ms
            </span>
          )}
        </div>
      )}
    </div>
  );
}
