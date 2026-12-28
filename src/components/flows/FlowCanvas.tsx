import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  Gauge,
  LayoutGrid,
  Maximize2,
  Minus,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Square,
  Undo2,
} from "lucide-react";
import {
  FLOW_GRID_SIZE,
  FLOW_NODE_WIDTH,
  findCollectionRequest,
  getNodeHeight,
  getPortAnchor,
  snapToGrid,
  wouldCreateCycle,
} from "../../lib/flowGraph";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  FlowDocument,
  FlowEdgeRunState,
  FlowNode,
  FlowNodeRunState,
  FlowSourcePort,
} from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";
import { FlowNodeCard } from "./FlowNodeCard";
import { FlowWireLayer, type DraftWire, type WirePulse } from "./FlowWireLayer";

interface FlowCanvasProps {
  flow: FlowDocument;
  nodeStates: Record<string, FlowNodeRunState>;
  edgeStates: Record<string, FlowEdgeRunState>;
  pulses: WirePulse[];
  flowVars: Record<string, string>;
  running: boolean;
  slowMo: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  onSelectNode: (nodeId: string | null, openInspector?: boolean) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onToggleSlowMo: () => void;
  onRunFlow: () => void;
  onStopFlow: () => void;
  onResetStates: () => void;
  onAutoLayout: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onRenameFlow: (name: string) => void;
  onToggleSyncEnv: () => void;
  onMoveNodes: (updater: (flow: FlowDocument) => FlowDocument, recordHistory?: boolean) => void;
  onAddEdge: (sourceNodeId: string, sourcePort: FlowSourcePort, targetNodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onRunSingleNode: (node: FlowNode) => void;
  onAddQuickRequest: () => void;
}

type InteractionState =
  | {
      mode: "pan";
      startX: number;
      startY: number;
      originX: number;
      originY: number;
    }
  | {
      mode: "node";
      nodeId: string;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
      moved: boolean;
    }
  | {
      mode: "wire";
      sourceNodeId: string;
      sourcePort: FlowSourcePort;
      x1: number;
      y1: number;
    };

export function FlowCanvas({
  flow,
  nodeStates,
  edgeStates,
  pulses,
  flowVars,
  running,
  slowMo,
  canUndo,
  canRedo,
  selectedNodeId,
  selectedEdgeId,
  canvasRef,
  onSelectNode,
  onSelectEdge,
  onToggleSlowMo,
  onRunFlow,
  onStopFlow,
  onResetStates,
  onAutoLayout,
  onUndo,
  onRedo,
  onRenameFlow,
  onToggleSyncEnv,
  onMoveNodes,
  onAddEdge,
  onDeleteEdge,
  onDeleteNode,
  onRunSingleNode,
  onAddQuickRequest,
}: FlowCanvasProps) {
  const { collections, showToast } = useWorkbenchStore();
  const [draftWire, setDraftWire] = useState<DraftWire | null>(null);
  const [hoveredInputNodeId, setHoveredInputNodeId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(flow.name);

  const interactionRef = useRef<InteractionState | null>(null);
  const hoveredInputRef = useRef<string | null>(null);
  const flowRef = useRef(flow);
  flowRef.current = flow;

  useEffect(() => {
    setTitleDraft(flow.name);
  }, [flow.id, flow.name]);

  const screenToCanvas = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const vp = flowRef.current.viewport;
    return {
      x: (clientX - rect.left - vp.x) / vp.zoom,
      y: (clientY - rect.top - vp.y) / vp.zoom,
    };
  };

  useEffect(() => {
    const handleMove = (clientX: number, clientY: number) => {
      const state = interactionRef.current;
      if (!state) return;

      if (state.mode === "pan") {
        const dx = clientX - state.startX;
        const dy = clientY - state.startY;
        onMoveNodes(
          (f) => ({
            ...f,
            viewport: { ...f.viewport, x: state.originX + dx, y: state.originY + dy },
          }),
          false,
        );
        return;
      }

      if (state.mode === "node") {
        const zoom = flowRef.current.viewport.zoom || 1;
        const dx = (clientX - state.startX) / zoom;
        const dy = (clientY - state.startY) / zoom;
        const firstMove = !state.moved && Math.hypot(dx, dy) > 2;
        if (firstMove) {
          state.moved = true;
        }
        if (!state.moved) return;
        const nextX = snapToGrid(state.originX + dx);
        const nextY = snapToGrid(state.originY + dy);
        onMoveNodes(
          (f) => ({
            ...f,
            nodes: f.nodes.map((n) =>
              n.id === state.nodeId ? { ...n, x: nextX, y: nextY } : n,
            ),
          }),
          firstMove,
        );
        return;
      }

      if (state.mode === "wire") {
        const cursor = screenToCanvas(clientX, clientY);
        const els = document.elementsFromPoint(clientX, clientY);
        const portEl = els
          .map((el) => el.closest("[data-flow-port='in']") as HTMLElement | null)
          .find((el): el is HTMLElement => el !== null);
        const targetNodeId = portEl?.dataset.flowPortNode ?? null;
        const isValid =
          targetNodeId !== null &&
          targetNodeId !== state.sourceNodeId &&
          !wouldCreateCycle(flowRef.current.edges, state.sourceNodeId, targetNodeId);

        hoveredInputRef.current = isValid ? targetNodeId : null;
        setHoveredInputNodeId(isValid ? targetNodeId : null);

        if (isValid && targetNodeId) {
          const targetNode = flowRef.current.nodes.find((n) => n.id === targetNodeId);
          if (targetNode) {
            const p = getPortAnchor(targetNode, "in");
            setDraftWire({
              sourceNodeId: state.sourceNodeId,
              sourcePort: state.sourcePort,
              x1: state.x1,
              y1: state.y1,
              x2: p.x,
              y2: p.y,
              snapped: true,
            });
            return;
          }
        }
        setDraftWire({
          sourceNodeId: state.sourceNodeId,
          sourcePort: state.sourcePort,
          x1: state.x1,
          y1: state.y1,
          x2: cursor.x,
          y2: cursor.y,
          snapped: false,
        });
      }
    };

    const onPointerMove = (e: PointerEvent) => handleMove(e.clientX, e.clientY);
    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX, e.clientY);

    const handleUp = () => {
      const state = interactionRef.current;
      if (!state) return;

      if (state.mode === "wire") {
        const targetId = hoveredInputRef.current;
        if (targetId) {
          if (wouldCreateCycle(flowRef.current.edges, state.sourceNodeId, targetId)) {
            showToast("Cannot connect: circular wires are not allowed", "error");
          } else {
            onAddEdge(state.sourceNodeId, state.sourcePort, targetId);
          }
        }
        hoveredInputRef.current = null;
        setHoveredInputNodeId(null);
        setDraftWire(null);
      }

      interactionRef.current = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.target as HTMLElement | null)?.isContentEditable) return;

      if (e.key === "Escape") {
        if (interactionRef.current?.mode === "wire") {
          interactionRef.current = null;
          setDraftWire(null);
          setHoveredInputNodeId(null);
        } else {
          onSelectNode(null, false);
          onSelectEdge(null);
        }
      } else if ((e.key === "Delete" || e.key === "Backspace")) {
        if (selectedEdgeId) {
          e.preventDefault();
          onDeleteEdge(selectedEdgeId);
        } else if (selectedNodeId) {
          e.preventDefault();
          onDeleteNode(selectedNodeId);
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("mouseup", handleUp);
    window.addEventListener("blur", handleUp);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("blur", handleUp);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [
    onAddEdge,
    onDeleteEdge,
    onDeleteNode,
    onMoveNodes,
    onRedo,
    onSelectEdge,
    onSelectNode,
    onUndo,
    showToast,
    selectedEdgeId,
    selectedNodeId,
  ]);

  const startPan = (e: ReactPointerEvent | ReactMouseEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if ((e.target as HTMLElement).closest("[data-flow-node-id], [data-flow-toolbar]")) return;
    if (interactionRef.current) return;
    interactionRef.current = {
      mode: "pan",
      startX: e.clientX,
      startY: e.clientY,
      originX: flow.viewport.x,
      originY: flow.viewport.y,
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    onSelectNode(null, false);
    onSelectEdge(null);
  };

  const startNodeDrag = (e: ReactPointerEvent | ReactMouseEvent, node: FlowNode) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-no-drag]")) return;
    e.stopPropagation();
    if (interactionRef.current) return;
    interactionRef.current = {
      mode: "node",
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      originX: node.x,
      originY: node.y,
      moved: false,
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    onSelectNode(node.id, false);
    onSelectEdge(null);
  };

  const startWireDrag = (
    e: ReactPointerEvent | ReactMouseEvent,
    node: FlowNode,
    port: FlowSourcePort,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (interactionRef.current) return;
    const p1 = getPortAnchor(node, "out", port);
    interactionRef.current = {
      mode: "wire",
      sourceNodeId: node.id,
      sourcePort: port,
      x1: p1.x,
      y1: p1.y,
    };
    setDraftWire({
      sourceNodeId: node.id,
      sourcePort: port,
      x1: p1.x,
      y1: p1.y,
      x2: p1.x,
      y2: p1.y,
    });
    document.body.style.userSelect = "none";
    document.body.style.cursor = "crosshair";
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const vp = flow.viewport;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const nextZoom = Math.min(2, Math.max(0.35, Number((vp.zoom * factor).toFixed(2))));
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const worldX = (mx - vp.x) / vp.zoom;
      const worldY = (my - vp.y) / vp.zoom;
      onMoveNodes(
        (f) => ({
          ...f,
          viewport: {
            zoom: nextZoom,
            x: mx - worldX * nextZoom,
            y: my - worldY * nextZoom,
          },
        }),
        false,
      );
    } else {
      onMoveNodes(
        (f) => ({
          ...f,
          viewport: {
            ...f.viewport,
            x: f.viewport.x - e.deltaX,
            y: f.viewport.y - e.deltaY,
          },
        }),
        false,
      );
    }
  };

  const setZoom = (nextZoom: number) => {
    const clamped = Math.min(2, Math.max(0.35, Number(nextZoom.toFixed(2))));
    onMoveNodes(
      (f) => ({
        ...f,
        viewport: { ...f.viewport, zoom: clamped },
      }),
      false,
    );
  };

  const fitToView = () => {
    if (!canvasRef.current || flow.nodes.length === 0) {
      onMoveNodes((f) => ({ ...f, viewport: { x: 0, y: 0, zoom: 1 } }), false);
      return;
    }
    const rect = canvasRef.current.getBoundingClientRect();
    const minX = Math.min(...flow.nodes.map((n) => n.x));
    const minY = Math.min(...flow.nodes.map((n) => n.y));
    const maxX = Math.max(...flow.nodes.map((n) => n.x + FLOW_NODE_WIDTH));
    const maxY = Math.max(...flow.nodes.map((n) => n.y + getNodeHeight(n)));
    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(120, maxY - minY);
    const pad = 64;
    const zoom = Math.min(
      1.25,
      Math.max(0.4, Math.min((rect.width - pad * 2) / contentW, (rect.height - pad * 2) / contentH)),
    );
    onMoveNodes(
      (f) => ({
        ...f,
        viewport: {
          zoom: Number(zoom.toFixed(2)),
          x: (rect.width - contentW * zoom) / 2 - minX * zoom,
          y: (rect.height - contentH * zoom) / 2 - minY * zoom,
        },
      }),
      false,
    );
  };

  const varEntries = Object.entries(flowVars);
  const gridStep = FLOW_GRID_SIZE * 1.5 * flow.viewport.zoom;

  return (
    <div
      ref={canvasRef}
      aria-label="Flow canvas"
      onPointerDown={startPan}
      onMouseDown={startPan}
      onWheel={handleWheel}
      style={{
        backgroundSize: `${gridStep}px ${gridStep}px`,
        backgroundPosition: `${flow.viewport.x}px ${flow.viewport.y}px`,
      }}
      className="vz-flow-grid relative flex min-h-0 flex-1 overflow-hidden rounded-[20px] border border-[var(--vz-border-card)]"
    >
      {/* Floating Top Toolbar */}
      <div
        data-flow-toolbar
        className="vz-popover absolute left-2.5 right-2.5 top-2.5 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-2.5 py-1.5"
      >
        <div className="flex min-w-0 items-center gap-2">
          {editingTitle ? (
            <input
              autoFocus
              aria-label="Rename active flow"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                if (titleDraft.trim()) onRenameFlow(titleDraft);
                setEditingTitle(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (titleDraft.trim()) onRenameFlow(titleDraft);
                  setEditingTitle(false);
                }
                if (e.key === "Escape") {
                  setTitleDraft(flow.name);
                  setEditingTitle(false);
                }
              }}
              className="h-7 w-44 rounded-lg border border-[var(--vz-primary-brand)] bg-[var(--vz-surface-subtle)] px-2 text-xs font-bold text-[var(--vz-text-primary)] outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              title="Click to rename flow"
              className="max-w-[180px] truncate rounded-lg px-2 py-1 text-xs font-bold text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
            >
              {flow.name}
            </button>
          )}

          <div className="h-4 w-px bg-[var(--vz-border-card)]" />

          {running ? (
            <button
              type="button"
              onClick={onStopFlow}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--vz-danger-bg)] px-3.5 text-xs font-bold text-[var(--vz-danger-fg)] transition-opacity hover:opacity-90"
            >
              <Square className="h-3.5 w-3.5" strokeWidth={2} />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunFlow}
              className="vz-btn-primary inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5" strokeWidth={2} />
              Run Flow
            </button>
          )}

          <button
            type="button"
            title="Reset run states"
            aria-label="Reset run states"
            onClick={onResetStates}
            className="vz-btn-pill inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Reset
          </button>

          <button
            type="button"
            title="Auto-layout nodes left-to-right"
            aria-label="Auto layout"
            onClick={onAutoLayout}
            className="vz-btn-pill inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
          >
            <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
            Layout
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={slowMo}
            onClick={onToggleSlowMo}
            title="Toggle slow-motion wire pulse animation"
            className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors ${
              slowMo
                ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
            }`}
          >
            <Gauge className="h-3.5 w-3.5" strokeWidth={1.75} />
            {slowMo ? "Slow-Mo" : "1x"}
          </button>

          <button
            type="button"
            aria-pressed={Boolean(flow.syncExtractedToEnv)}
            onClick={onToggleSyncEnv}
            title="When enabled, extracted variables also persist to your active environment"
            className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors ${
              flow.syncExtractedToEnv
                ? "border-[var(--vz-success-fg)]/40 bg-[var(--vz-success-bg)] text-[var(--vz-success-fg)]"
                : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
            }`}
          >
            Sync Env
          </button>

          <div className="h-4 w-px bg-[var(--vz-border-card)]" />

          <button
            type="button"
            aria-label="Undo"
            title="Undo (CMD + Z)"
            disabled={!canUndo}
            onClick={onUndo}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Redo"
            title="Redo (CMD + Shift + Z)"
            disabled={!canRedo}
            onClick={onRedo}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>

          <div className="h-4 w-px bg-[var(--vz-border-card)]" />

          <div className="flex items-center gap-0.5 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-0.5">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom(flow.viewport.zoom - 0.15)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]"
            >
              <Minus className="h-3 w-3" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-w-10 px-1 font-mono text-[10px] font-semibold text-[var(--vz-text-primary)]"
            >
              {Math.round(flow.viewport.zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom(flow.viewport.zoom + 0.15)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
            </button>
            <button
              type="button"
              aria-label="Fit to view"
              title="Fit flow to view"
              onClick={fitToView}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]"
            >
              <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      {/* Transformed Canvas World */}
      <div
        style={{
          transform: `translate3d(${flow.viewport.x}px, ${flow.viewport.y}px, 0) scale(${flow.viewport.zoom})`,
          transformOrigin: "0 0",
        }}
        className="pointer-events-none absolute left-0 top-0 h-0 w-0"
      >
        <div className="pointer-events-auto relative">
          <FlowWireLayer
            nodes={flow.nodes}
            edges={flow.edges}
            edgeStates={edgeStates}
            pulses={pulses}
            selectedEdgeId={selectedEdgeId}
            draftWire={draftWire}
            onSelectEdge={(edgeId) => {
              onSelectEdge(edgeId);
              onSelectNode(null, false);
            }}
            onDeleteEdge={onDeleteEdge}
          />

          {flow.nodes.map((node) => {
            const linked =
              node.kind === "request"
                ? findCollectionRequest(
                    collections,
                    node.config.collectionId,
                    node.config.requestId,
                  )?.request ?? null
                : null;
            const isValidInput =
              draftWire !== null &&
              draftWire.sourceNodeId !== node.id &&
              !wouldCreateCycle(flow.edges, draftWire.sourceNodeId, node.id);

            return (
              <FlowNodeCard
                key={node.id}
                node={node}
                linkedRequest={linked}
                selected={selectedNodeId === node.id}
                runState={nodeStates[node.id]}
                isConnecting={draftWire !== null}
                isValidInputTarget={isValidInput}
                isHoveredInput={hoveredInputNodeId === node.id}
                onPointerDownNode={startNodeDrag}
                onStartWire={startWireDrag}
                onClickNode={(n) => {
                  onSelectNode(n.id, true);
                  onSelectEdge(null);
                }}
                onDoubleClickNode={(n) => {
                  onSelectNode(n.id, true);
                  onSelectEdge(null);
                }}
                onRunSingleNode={onRunSingleNode}
                onDeleteNode={onDeleteNode}
              />
            );
          })}
        </div>
      </div>

      {/* Empty Canvas State */}
      {flow.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="vz-card pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-3xl p-6 text-center">
            <PingoMascot
              variant="happy"
              size={76}
              className="rounded-2xl border border-[var(--vz-border-card)]"
              label="Pingo waiting for flow nodes"
            />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[var(--vz-text-primary)]">
                Build your visual API flow
              </h3>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Drag any request from the sidebar or click below to wire up requests, extractors,
                and branches.
              </p>
            </div>
            <button
              type="button"
              onClick={onAddQuickRequest}
              className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Add Request Node
            </button>
          </div>
        </div>
      )}

      {/* Live Extracted Flow Variables Bar */}
      {varEntries.length > 0 && (
        <div
          data-flow-toolbar
          className="vz-popover absolute bottom-2.5 left-2.5 z-20 flex max-w-[70%] flex-wrap items-center gap-1.5 rounded-2xl px-3 py-1.5 text-[11px]"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--vz-text-muted)]">
            Flow Vars
          </span>
          {varEntries.slice(0, 6).map(([k, v]) => (
            <span
              key={k}
              title={`${k} = ${v}`}
              className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-[var(--vz-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--vz-primary)]"
            >
              <span>{`{{${k}}}`}</span>
              <span className="truncate font-normal opacity-80">{v}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
