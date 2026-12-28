import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { Plus, Workflow } from "lucide-react";
import {
  autoLayoutFlow,
  createDefaultNode,
  snapToGrid,
  wouldCreateCycle,
} from "../../lib/flowGraph";
import { runFlowGraph, runSingleFlowNode } from "../../lib/flowRunner";
import { methodBadgeStyle } from "../../lib/theme";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  FlowDocument,
  FlowEdge,
  FlowEdgeRunState,
  FlowNode,
  FlowNodeRunState,
  FlowSourcePort,
} from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";
import { SidebarResizer } from "../shared/SidebarResizer";
import { FlowCanvas } from "./FlowCanvas";
import { FlowNodeInspector } from "./FlowNodeInspector";
import { FlowSidebar, type PaletteDragItem } from "./FlowSidebar";
import type { WirePulse } from "./FlowWireLayer";

interface ActivePaletteDrag {
  item: PaletteDragItem;
  x: number;
  y: number;
  startX: number;
  startY: number;
  started: boolean;
}

export function FlowsView() {
  const {
    flows,
    activeFlowId,
    activeWorkspaceId,
    collections,
    sidebarCollapsed,
    createFlow,
    renameFlow,
    updateFlow,
    getActiveEnvMap,
    applyScriptVariableUpdates,
    addConsoleLog,
    showToast,
  } = useWorkbenchStore();

  const activeFlow = flows.find((f) => f.id === activeFlowId) ?? flows[0] ?? null;

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [nodeStates, setNodeStates] = useState<Record<string, FlowNodeRunState>>({});
  const [edgeStates, setEdgeStates] = useState<Record<string, FlowEdgeRunState>>({});
  const [pulses, setPulses] = useState<WirePulse[]>([]);
  const [flowVars, setFlowVars] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [slowMo, setSlowMo] = useState(false);

  // Undo / Redo stacks scoped per active flow
  const [undoStack, setUndoStack] = useState<{ nodes: FlowNode[]; edges: FlowEdge[] }[]>([]);
  const [redoStack, setRedoStack] = useState<{ nodes: FlowNode[]; edges: FlowEdge[] }[]>([]);

  const [paletteGhost, setPaletteGhost] = useState<{ item: PaletteDragItem; x: number; y: number } | null>(null);
  const paletteDragRef = useRef<ActivePaletteDrag | null>(null);
  const suppressQuickAddRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setInspectorOpen(false);
    setNodeStates({});
    setEdgeStates({});
    setPulses([]);
    setFlowVars({});
    setUndoStack([]);
    setRedoStack([]);
  }, [activeFlow?.id]);

  const mutateFlow = useCallback(
    (updater: (flow: FlowDocument) => FlowDocument, recordHistory = true) => {
      if (!activeFlow) return;
      if (recordHistory) {
        setUndoStack((prev) => [
          ...prev.slice(-29),
          { nodes: activeFlow.nodes, edges: activeFlow.edges },
        ]);
        setRedoStack([]);
      }
      updateFlow(activeFlow.id, updater);
    },
    [activeFlow, updateFlow],
  );

  const addNodeFromItem = useCallback(
    (item: PaletteDragItem, canvasX: number, canvasY: number) => {
      if (!activeFlow) return;
      const newNode = createDefaultNode(item.kind, canvasX, canvasY, {
        title: item.label,
        ...(item.kind === "request" && item.requestId
          ? {
              config: {
                collectionId: item.collectionId ?? null,
                requestId: item.requestId,
                overrideMethod: item.method ?? "GET",
                overrideUrl: item.url ?? "{{base_url}}/get",
              },
            }
          : {}),
      });
      mutateFlow((f) => ({ ...f, nodes: [...f.nodes, newNode] }), true);
      setSelectedNodeId(newNode.id);
      setSelectedEdgeId(null);
      setInspectorOpen(true);
    },
    [activeFlow, mutateFlow],
  );

  // Global palette drag -> drop onto canvas
  useEffect(() => {
    const handleMove = (clientX: number, clientY: number) => {
      const drag = paletteDragRef.current;
      if (!drag) return;
      if (!drag.started) {
        if (Math.hypot(clientX - drag.startX, clientY - drag.startY) < 6) return;
        drag.started = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
      }
      drag.x = clientX;
      drag.y = clientY;
      setPaletteGhost({ item: drag.item, x: clientX, y: clientY });
    };

    const onPointerMove = (e: PointerEvent) => handleMove(e.clientX, e.clientY);
    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX, e.clientY);

    const handleUp = () => {
      const drag = paletteDragRef.current;
      if (!drag) return;
      if (drag.started) {
        suppressQuickAddRef.current = true;
        window.setTimeout(() => {
          suppressQuickAddRef.current = false;
        }, 0);
        const rect = canvasRef.current?.getBoundingClientRect();
        if (
          rect &&
          drag.x >= rect.left &&
          drag.x <= rect.right &&
          drag.y >= rect.top &&
          drag.y <= rect.bottom &&
          activeFlow
        ) {
          const vp = activeFlow.viewport;
          const x = snapToGrid((drag.x - rect.left - vp.x) / vp.zoom - 110);
          const y = snapToGrid((drag.y - rect.top - vp.y) / vp.zoom - 40);
          addNodeFromItem(drag.item, x, y);
        }
      }
      paletteDragRef.current = null;
      setPaletteGhost(null);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("mouseup", handleUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [activeFlow, addNodeFromItem]);

  const startPaletteDrag = (
    e: ReactPointerEvent | ReactMouseEvent,
    item: PaletteDragItem,
  ) => {
    if (e.button !== 0 || paletteDragRef.current) return;
    paletteDragRef.current = {
      item,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      started: false,
    };
  };

  const handleQuickAddItem = (item: PaletteDragItem) => {
    if (suppressQuickAddRef.current) return;
    if (!activeFlow) {
      const created = createFlow("Flow 1");
      const newNode = createDefaultNode(item.kind, 340, 176, {
        title: item.label,
        ...(item.kind === "request" && item.requestId
          ? {
              config: {
                collectionId: item.collectionId ?? null,
                requestId: item.requestId,
                overrideMethod: item.method ?? "GET",
                overrideUrl: item.url ?? "{{base_url}}/get",
              },
            }
          : {}),
      });
      updateFlow(created.id, (f) => ({ ...f, nodes: [...f.nodes, newNode] }));
      setSelectedNodeId(newNode.id);
      setInspectorOpen(true);
      return;
    }
    const offset = (activeFlow.nodes.length % 6) * 28;
    const x = 120 + offset + Math.max(0, activeFlow.nodes.length * 40);
    const y = 140 + offset;
    addNodeFromItem(item, snapToGrid(x), snapToGrid(y));
  };

  const handleAddEdge = (
    sourceNodeId: string,
    sourcePort: FlowSourcePort,
    targetNodeId: string,
  ) => {
    if (!activeFlow) return;
    if (
      activeFlow.edges.some(
        (e) =>
          e.sourceNodeId === sourceNodeId &&
          e.sourcePort === sourcePort &&
          e.targetNodeId === targetNodeId,
      )
    ) {
      return;
    }
    if (wouldCreateCycle(activeFlow.edges, sourceNodeId, targetNodeId)) {
      showToast("Cannot connect: circular wires are not allowed", "error");
      return;
    }
    const edge: FlowEdge = {
      id: `fedge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceNodeId,
      sourcePort,
      targetNodeId,
      targetPort: "in",
    };
    mutateFlow((f) => ({ ...f, edges: [...f.edges, edge] }), true);
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
  };

  const handleDeleteEdge = (edgeId: string) => {
    mutateFlow((f) => ({ ...f, edges: f.edges.filter((e) => e.id !== edgeId) }), true);
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const handleDeleteNode = (nodeId: string) => {
    mutateFlow(
      (f) => ({
        ...f,
        nodes: f.nodes.filter((n) => n.id !== nodeId),
        edges: f.edges.filter((e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId),
      }),
      true,
    );
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(null);
      setInspectorOpen(false);
    }
  };

  const handleUndo = () => {
    if (!activeFlow || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, { nodes: activeFlow.nodes, edges: activeFlow.edges }]);
    updateFlow(activeFlow.id, (f) => ({ ...f, nodes: prev.nodes, edges: prev.edges }));
  };

  const handleRedo = () => {
    if (!activeFlow || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, { nodes: activeFlow.nodes, edges: activeFlow.edges }]);
    updateFlow(activeFlow.id, (f) => ({ ...f, nodes: next.nodes, edges: next.edges }));
  };

  const handleRunFlow = async () => {
    if (!activeFlow || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setFlowVars({});
    setNodeStates({});
    setEdgeStates({});
    setPulses([]);

    const result = await runFlowGraph(
      activeFlow,
      {
        workspaceId: activeWorkspaceId,
        collections,
        baseVars: getActiveEnvMap(),
        slowMo,
        signal: controller.signal,
      },
      {
        onNodeState: (nodeId, state) => {
          setNodeStates((prev) => ({ ...prev, [nodeId]: state }));
        },
        onEdgeState: (edgeId, state) => {
          setEdgeStates((prev) => ({ ...prev, [edgeId]: state }));
        },
        onEdgePulse: (edgeId, variant) => {
          const pulseId = `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          setPulses((prev) => [...prev, { id: pulseId, edgeId, variant }]);
          window.setTimeout(() => {
            setPulses((prev) => prev.filter((p) => p.id !== pulseId));
          }, 700);
        },
        onFlowVarsChange: (vars) => setFlowVars(vars),
        onEnvUpdates: (envPatch, globalPatch) =>
          applyScriptVariableUpdates(envPatch, globalPatch),
        onLog: (level, message) => addConsoleLog(level, message),
      },
    );

    setRunning(false);
    abortRef.current = null;
    if (result.aborted) {
      showToast("Flow stopped", "info");
    } else if (result.error) {
      showToast(result.error, "error");
    } else if (result.ok) {
      showToast(`Flow "${activeFlow.name}" completed`, "success");
    } else {
      showToast(`Flow "${activeFlow.name}" finished with errors`, "error");
    }
  };

  const handleRunSingleNode = async (node: FlowNode) => {
    setNodeStates((prev) => ({ ...prev, [node.id]: { status: "running" } }));
    const mergedVars = { ...getActiveEnvMap(), ...flowVars };
    const resState = await runSingleFlowNode(node, collections, activeWorkspaceId, mergedVars);
    setNodeStates((prev) => ({ ...prev, [node.id]: resState }));
    setSelectedNodeId(node.id);
    setInspectorOpen(true);
  };

  const selectedNode = activeFlow?.nodes.find((n) => n.id === selectedNodeId) ?? null;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden p-1">
      {!sidebarCollapsed && (
        <>
          <FlowSidebar
            onStartPaletteDrag={startPaletteDrag}
            onQuickAddItem={handleQuickAddItem}
          />
          <SidebarResizer ariaLabel="Resize flows sidebar" />
        </>
      )}

      <main className="flex min-w-0 flex-1 gap-1 overflow-hidden">
        {!activeFlow ? (
          <div className="vz-card flex flex-1 flex-col items-center justify-center gap-4 rounded-[20px] p-8 text-center">
            <PingoMascot
              variant="happy"
              size={92}
              className="rounded-3xl border border-[var(--vz-border-card)] shadow-[0_8px_24px_rgba(37,137,255,0.14)]"
              label="Pingo welcoming you to Velloz Flows"
            />
            <div className="space-y-1">
              <h2 className="flex items-center justify-center gap-2 text-base font-bold text-[var(--vz-text-primary)]">
                <Workflow className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
                Visual API Flows
              </h2>
              <p className="max-w-sm text-xs text-[var(--vz-text-muted)]">
                Drag saved requests onto a canvas, connect them with animated wires, extract
                variables like <code className="font-mono">{`{{token}}`}</code>, and branch on live
                responses.
              </p>
            </div>
            <button
              type="button"
              onClick={() => createFlow("My First Flow")}
              className="vz-btn-primary inline-flex h-10 items-center gap-2 rounded-full px-5 text-xs font-semibold"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              Create Flow
            </button>
          </div>
        ) : (
          <>
            <FlowCanvas
              flow={activeFlow}
              nodeStates={nodeStates}
              edgeStates={edgeStates}
              pulses={pulses}
              flowVars={flowVars}
              running={running}
              slowMo={slowMo}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              canvasRef={canvasRef}
              onSelectNode={(id, open) => {
                setSelectedNodeId(id);
                if (open !== undefined) setInspectorOpen(open && Boolean(id));
              }}
              onSelectEdge={setSelectedEdgeId}
              onToggleSlowMo={() => setSlowMo((v) => !v)}
              onRunFlow={() => void handleRunFlow()}
              onStopFlow={() => abortRef.current?.abort()}
              onResetStates={() => {
                setNodeStates({});
                setEdgeStates({});
                setPulses([]);
                setFlowVars({});
              }}
              onAutoLayout={() =>
                mutateFlow((f) => ({ ...f, nodes: autoLayoutFlow(f) }), true)
              }
              onUndo={handleUndo}
              onRedo={handleRedo}
              onRenameFlow={(name) => renameFlow(activeFlow.id, name)}
              onToggleSyncEnv={() =>
                mutateFlow(
                  (f) => ({ ...f, syncExtractedToEnv: !f.syncExtractedToEnv }),
                  false,
                )
              }
              onMoveNodes={mutateFlow}
              onAddEdge={handleAddEdge}
              onDeleteEdge={handleDeleteEdge}
              onDeleteNode={handleDeleteNode}
              onRunSingleNode={(node) => void handleRunSingleNode(node)}
              onAddQuickRequest={() =>
                addNodeFromItem({ kind: "request", label: "HTTP Request" }, 340, 176)
              }
            />

            {inspectorOpen && selectedNode && (
              <FlowNodeInspector
                node={selectedNode}
                runState={nodeStates[selectedNode.id]}
                onUpdateNode={(nodeId, updater) =>
                  mutateFlow(
                    (f) => ({
                      ...f,
                      nodes: f.nodes.map((n) => (n.id === nodeId ? updater(n) : n)),
                    }),
                    false,
                  )
                }
                onDeleteNode={handleDeleteNode}
                onRunSingleNode={(node) => void handleRunSingleNode(node)}
                onClose={() => setInspectorOpen(false)}
              />
            )}
          </>
        )}
      </main>

      {/* Drag Ghost Pill when dragging from sidebar palette */}
      {paletteGhost &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            style={{ left: `${paletteGhost.x + 12}px`, top: `${paletteGhost.y + 10}px` }}
            className="vz-popover pointer-events-none fixed z-50 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--vz-text-primary)]"
          >
            {paletteGhost.item.badge && (
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                style={methodBadgeStyle(paletteGhost.item.badge)}
              >
                {paletteGhost.item.badge}
              </span>
            )}
            <span className="max-w-[180px] truncate">{paletteGhost.item.label}</span>
          </div>,
          document.body,
        )}
    </div>
  );
}
