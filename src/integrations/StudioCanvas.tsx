import {
  Background,
  Controls,
  MiniMap,
  Position,
  ReactFlow,
  applyNodeChanges,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useState } from "react";
import { connect, disconnect, layout, removeNode, updateNode } from "@/domain/workflow/edit";
import type { Definition, States } from "@/domain/workflow/graph";

const COLORS: Record<string, string> = {
  completed: "#15803d",
  failed: "#b91c1c",
  waiting: "#b45309",
  running: "#1d4ed8",
  skipped: "#6b7280",
};

/** Only draws and edits the definition; the server's copy is what runs. */
export default function StudioCanvas({
  definition,
  onChange,
  onSelect,
  states,
}: {
  definition: Definition;
  onChange: (d: Definition) => void;
  onSelect: (id: string) => void;
  states?: States | undefined;
}) {
  const built = useMemo<Node[]>(() => {
    const positions = layout(definition);
    return definition.nodes.map((n) => {
      const status = states?.[n.id]?.status;
      return {
        id: n.id,
        position: positions[n.id]!,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: { label: status ? `${n.label} · ${status}` : n.label },
        style: status ? { borderColor: COLORS[status], borderWidth: 2 } : {},
      };
    });
  }, [definition, states]);
  // Local copy so a drag is smooth; the definition is updated when it ends.
  const [nodes, setNodes] = useState(built);
  useEffect(() => setNodes(built), [built]);

  return (
    <div className="h-[55vh] min-h-80 rounded-md border bg-background text-black">
      <ReactFlow
        nodes={nodes}
        edges={definition.edges.map((e) => ({
          id: `${e.from}>${e.to}`,
          source: e.from,
          target: e.to,
          label: e.when,
        }))}
        onNodesChange={(changes: NodeChange[]) => setNodes((all) => applyNodeChanges(changes, all))}
        onNodeClick={(_, node) => onSelect(node.id)}
        onNodeDragStop={(_, node) =>
          onChange(updateNode(definition, node.id, { position: node.position }))
        }
        onConnect={(c) => onChange(connect(definition, c.source, c.target))}
        onNodesDelete={(gone) => onChange(gone.reduce((d, n) => removeNode(d, n.id), definition))}
        onEdgesDelete={(gone) =>
          onChange(gone.reduce((d, e) => disconnect(d, e.source, e.target), definition))
        }
        deleteKeyCode={["Backspace", "Delete"]}
        snapToGrid
        fitView
        fitViewOptions={{ padding: 0.3 }}
      >
        <Background />
        <MiniMap pannable zoomable className="!hidden sm:!block" />
        <Controls />
      </ReactFlow>
    </div>
  );
}
