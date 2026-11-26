import '@xyflow/react/dist/style.css'

import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import type { BlueprintNode } from '@blueprint-plan/core'

import { MAP_NODE_HEIGHT, MAP_NODE_WIDTH, layoutMap } from '../model/map'
import type { IssueCount } from '../model/tree'
import { PRIORITY_LABEL, STATUS_LABEL, TYPE_LABEL } from '../text'

interface MapNodeData extends Record<string, unknown> {
  node: BlueprintNode
  issues: IssueCount
  collapsed: boolean
  isSelected: boolean
}

type FlowNode = Node<MapNodeData, 'blueprint'>

function BlueprintMapNode({ data }: NodeProps<FlowNode>) {
  const { node, issues, collapsed, isSelected } = data
  return (
    <div
      className={`map-node map-${node.priority}${isSelected ? ' selected' : ''}${node.status === 'done' ? ' done' : ''}`}
      title={`${node.id} · ${TYPE_LABEL[node.type]} · ${STATUS_LABEL[node.status]}`}
    >
      {/* Un punto di aggancio per lato e direzione: la mappa sceglie quello che non attraversa i nodi. */}
      <Handle id="left-in" type="target" position={Position.Left} isConnectable={false} />
      <Handle id="left-out" type="source" position={Position.Left} isConnectable={false} />
      <Handle id="right-in" type="target" position={Position.Right} isConnectable={false} />
      <div className="map-node-head">
        <span className={`priority p-${node.priority}${node.priorityDeclared ? '' : ' inherited'}`}>{PRIORITY_LABEL[node.priority]}</span>
        <span className="row-id">{node.id}</span>
        {issues.errors > 0 && <span className="count error">{issues.errors}</span>}
        {issues.warnings > 0 && <span className="count warning">{issues.warnings}</span>}
      </div>
      <div className="map-node-title row-title">
        {node.title}
        {collapsed && <span className="muted"> · figli chiusi</span>}
      </div>
      <Handle id="right-out" type="source" position={Position.Right} isConnectable={false} />
    </div>
  )
}

const nodeTypes = { blueprint: BlueprintMapNode }
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

interface MapViewProps {
  nodes: BlueprintNode[]
  collapsed: ReadonlySet<string>
  issues: ReadonlyMap<string, IssueCount>
  selectedId: string | undefined
  onSelect(id: string): void
}

/** La mappa: un clic seleziona il nodo, che resta selezionato anche nell'albero e nel form. */
export function MapView(props: MapViewProps) {
  return (
    <ReactFlowProvider>
      <MapCanvas {...props} />
    </ReactFlowProvider>
  )
}

function MapCanvas({ nodes, collapsed, issues, selectedId, onSelect }: MapViewProps) {
  const [showDependencies, setShowDependencies] = useState(true)
  const layout = useMemo(() => layoutMap(nodes, collapsed, issues, showDependencies), [nodes, collapsed, issues, showDependencies])
  const selectedKey = layout.nodes.find(n => n.node.id === selectedId)?.key
  const idOfKey = useMemo(() => new Map(layout.nodes.map(n => [n.key, n.node.id])), [layout])

  const flowNodes = useMemo<FlowNode[]>(
    () =>
      layout.nodes.map(n => ({
        id: n.key,
        type: 'blueprint',
        position: { x: n.x, y: n.y },
        width: MAP_NODE_WIDTH,
        height: MAP_NODE_HEIGHT,
        draggable: false,
        connectable: false,
        ariaLabel: `${n.node.id}: ${n.node.title}, ${PRIORITY_LABEL[n.node.priority]}${n.key === selectedKey ? ', selezionato' : ''}`,
        data: { node: n.node, issues: n.issues, collapsed: n.collapsed, isSelected: n.key === selectedKey },
      })),
    [layout, selectedKey],
  )
  const flowEdges = useMemo<Edge[]>(
    () =>
      layout.edges.map(e =>
        e.kind === 'child'
          ? {
              id: e.id,
              source: e.source,
              target: e.target,
              sourceHandle: 'right-out',
              targetHandle: 'left-in',
              type: 'smoothstep',
              className: 'edge-child',
              selectable: false,
            }
          : {
              id: e.id,
              source: e.source,
              target: e.target,
              sourceHandle: `${e.sourceSide}-out`,
              targetHandle: `${e.targetSide}-in`,
              className: 'edge-dependency',
              selectable: false,
              markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
            },
      ),
    [layout],
  )

  // Una selezione fatta altrove (albero, problemi) porta il nodo al centro; un clic nella mappa no.
  const flow = useReactFlow()
  const clicked = useRef<string | undefined>(undefined)
  useEffect(() => {
    const fromClick = selectedKey === clicked.current
    // Il clic vale una volta: riselezionare lo stesso nodo dall'albero, dopo, deve centrarlo.
    clicked.current = undefined
    if (selectedKey === undefined || fromClick) return
    const target = layout.nodes.find(n => n.key === selectedKey)
    if (!target) return
    void flow.setCenter(target.x + MAP_NODE_WIDTH / 2, target.y + MAP_NODE_HEIGHT / 2, {
      zoom: flow.getZoom(),
      duration: reducedMotion.matches ? 0 : 200,
    })
    // Solo quando cambia la selezione: un cambio di layout non deve spostare la vista.
  }, [selectedKey])

  const select = (key: string) => {
    const id = idOfKey.get(key)
    if (id === undefined) return
    clicked.current = key
    onSelect(id)
  }

  // Da tastiera: Tab porta sui nodi, Invio o Spazio seleziona quello con il focus.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const key = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset['id']
    if (key === undefined) return
    event.preventDefault()
    select(key)
  }

  return (
    <div className="map" onKeyDown={onKeyDown}>
      <div className="map-bar">
        <label className="check">
          <input type="checkbox" checked={showDependencies} onChange={e => setShowDependencies(e.target.checked)} />
          Mostra le dipendenze
        </label>
        <span className="legend-line">
          <svg width="28" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="28" y2="4" className="legend-child" />
          </svg>
          figlio
        </span>
        {showDependencies && (
          <span className="legend-line">
            <svg width="28" height="8" aria-hidden="true">
              <line x1="0" y1="4" x2="28" y2="4" className="legend-dependency" />
            </svg>
            dipende da →
          </span>
        )}
      </div>
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onNodeClick={(_event, node) => select(node.id)}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: '6%' }}
        minZoom={0.1}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeClassName={node => `mini-${(node as FlowNode).data.node.priority}`} />
      </ReactFlow>
    </div>
  )
}
