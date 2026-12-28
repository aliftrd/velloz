import { X } from "lucide-react";
import { computeBezierPath, getPortAnchor } from "../../lib/flowGraph";
import type { FlowEdge, FlowEdgeRunState, FlowNode, FlowSourcePort } from "../../types/velloz";

export interface WirePulse {
  id: string;
  edgeId: string;
  variant: "success" | "error";
}

export interface DraftWire {
  sourceNodeId: string;
  sourcePort: FlowSourcePort;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  snapped?: boolean;
}

interface FlowWireLayerProps {
  nodes: FlowNode[];
  edges: FlowEdge[];
  edgeStates: Record<string, FlowEdgeRunState>;
  pulses: WirePulse[];
  selectedEdgeId: string | null;
  draftWire: DraftWire | null;
  onSelectEdge: (edgeId: string | null) => void;
  onDeleteEdge: (edgeId: string) => void;
}

function edgeColor(
  edge: FlowEdge,
  state: FlowEdgeRunState,
  selected: boolean,
): string {
  if (selected) return "var(--vz-primary-brand)";
  if (state === "success") return "var(--vz-success-fg)";
  if (state === "error") return "var(--vz-danger-fg)";
  if (state === "streaming" || state === "pulsing") return "var(--vz-primary-brand)";
  if (state === "skipped") return "var(--vz-text-muted)";
  if (edge.sourcePort === "error") return "var(--vz-danger-fg)";
  if (edge.sourcePort === "true") return "var(--vz-success-fg)";
  if (edge.sourcePort === "false") return "var(--vz-warning-fg)";
  return "var(--vz-border-subtle)";
}

function defaultLabelForEdge(edge: FlowEdge): string | null {
  if (edge.label) return edge.label;
  if (edge.sourcePort === "true") return "True";
  if (edge.sourcePort === "false") return "False";
  if (edge.sourcePort === "error") return "Error";
  return null;
}

export function FlowWireLayer({
  nodes,
  edges,
  edgeStates,
  pulses,
  selectedEdgeId,
  draftWire,
  onSelectEdge,
  onDeleteEdge,
}: FlowWireLayerProps) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  return (
    <svg
      aria-label="Flow wires"
      className="pointer-events-none absolute left-0 top-0 overflow-visible"
      width={1}
      height={1}
    >
      <defs>
        <filter id="vz-pulse-glow" x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {edges.map((edge) => {
        const src = nodeMap.get(edge.sourceNodeId);
        const dst = nodeMap.get(edge.targetNodeId);
        if (!src || !dst) return null;

        const p1 = getPortAnchor(src, "out", edge.sourcePort);
        const p2 = getPortAnchor(dst, "in");
        const { d, midX, midY } = computeBezierPath(p1.x, p1.y, p2.x, p2.y);

        const state = edgeStates[edge.id] ?? "idle";
        const isSelected = selectedEdgeId === edge.id;
        const stroke = edgeColor(edge, state, isSelected);
        const isMuted = state === "skipped";
        const isSemanticIdle =
          state === "idle" &&
          (edge.sourcePort === "true" ||
            edge.sourcePort === "false" ||
            edge.sourcePort === "error");
        const edgePulses = pulses.filter((p) => p.edgeId === edge.id);
        const label = defaultLabelForEdge(edge);

        return (
          <g key={edge.id} className="group">
            {/* Invisible generous hit target */}
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              className="pointer-events-auto cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                onSelectEdge(edge.id);
              }}
            />

            {/* Base wire */}
            <path
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={isSelected || state === "streaming" || state === "success" || state === "error" ? 2.5 : 2}
              strokeLinecap="round"
              strokeDasharray={isMuted ? "4 5" : undefined}
              opacity={isMuted ? 0.35 : isSemanticIdle && !isSelected ? 0.55 : 1}
              className={state === "error" ? "vz-wire-error" : undefined}
            />

            {/* Active marching-dash stream overlay */}
            {state === "streaming" && (
              <path
                d={d}
                fill="none"
                stroke="var(--vz-primary-brand)"
                strokeWidth={2.5}
                strokeLinecap="round"
                className="vz-wire-streaming"
              />
            )}

            {/* Animated data-packet pulses gliding along Bezier */}
            {edgePulses.map((pulse) => {
              const pulseColor =
                pulse.variant === "error" ? "var(--vz-danger-fg)" : "var(--vz-primary-brand)";
              return (
                <g key={pulse.id}>
                  <circle r={7} fill={pulseColor} opacity={0.28} filter="url(#vz-pulse-glow)">
                    <animateMotion dur="0.55s" fill="freeze" path={d} />
                  </circle>
                  <circle r={4.2} fill={pulseColor}>
                    <animateMotion dur="0.55s" fill="freeze" path={d} />
                  </circle>
                </g>
              );
            })}

            {/* Optional edge label pill */}
            {label && !isSelected && (
              <g transform={`translate(${midX}, ${midY})`}>
                <rect
                  x={-22}
                  y={-10}
                  width={44}
                  height={20}
                  rx={10}
                  fill="var(--vz-surface)"
                  stroke={stroke}
                  strokeWidth={1}
                  opacity={isMuted ? 0.45 : 0.96}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={stroke}
                  fontSize={10}
                  fontWeight={700}
                  fontFamily="var(--vz-font-mono)"
                >
                  {label}
                </text>
              </g>
            )}

            {/* Midpoint disconnect button when hovered or selected */}
            {isSelected && (
              <foreignObject
                x={midX - 12}
                y={midY - 12}
                width={24}
                height={24}
                className="pointer-events-auto overflow-visible"
              >
                <button
                  type="button"
                  aria-label="Disconnect wire"
                  title="Disconnect wire (Delete)"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEdge(edge.id);
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--vz-danger-fg)] bg-[var(--vz-surface)] text-[var(--vz-danger-fg)] shadow-sm transition-transform hover:scale-110 hover:bg-[var(--vz-danger-bg)]"
                >
                  <X className="h-3 w-3" strokeWidth={2.25} />
                </button>
              </foreignObject>
            )}
          </g>
        );
      })}

      {/* Live draft rubber-band wire during port-to-port connect */}
      {draftWire && (() => {
        const { d } = computeBezierPath(draftWire.x1, draftWire.y1, draftWire.x2, draftWire.y2);
        return (
          <path
            d={d}
            fill="none"
            stroke={draftWire.snapped ? "var(--vz-success-fg)" : "var(--vz-primary-brand)"}
            strokeWidth={draftWire.snapped ? 2.75 : 2.25}
            strokeLinecap="round"
            className="vz-wire-draft"
          />
        );
      })()}
    </svg>
  );
}
