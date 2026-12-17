import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type Simulation,
} from 'd3-force';
import { Maximize2, RefreshCw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import type { GraphData, GraphLink, GraphNode } from '../types';
import { api } from '../api';

interface GraphViewProps {
  isDark: boolean;
  onOpenNote: (id: string) => void;
  onCreateMissingNote: (title: string) => void;
}

export const GraphView: React.FC<GraphViewProps> = ({
  isDark,
  onOpenNote,
  onCreateMissingNote,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showPhantom, setShowPhantom] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);

  const transformRef = useRef({ x: 0, y: 0, k: 1 });
  const simRef = useRef<Simulation<GraphNode, GraphLink> | null>(null);
  const nodesRef = useRef<GraphNode[]>([]);
  const linksRef = useRef<GraphLink[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const dragStateRef = useRef<{
    mode: 'none' | 'node' | 'pan';
    node: GraphNode | null;
    startX: number;
    startY: number;
    moved: boolean;
  }>({ mode: 'none', node: null, startX: 0, startY: 0, moved: false });

  const loadGraph = async () => {
    const data = await api.getGraph();
    setGraphData(data);
  };

  useEffect(() => {
    void loadGraph();
  }, []);

  const filteredData = useMemo(() => {
    if (!graphData) return { nodes: [], links: [] };
    const q = searchQuery.trim().toLowerCase();

    const keptNodes = graphData.nodes
      .filter((n) => (showPhantom ? true : !n.isPhantom))
      .filter((n) => (categoryFilter === 'ALL' ? true : n.topCategory === categoryFilter))
      .map((n) => ({ ...n }));

    const keptIds = new Set(keptNodes.map((n) => n.id));
    const keptLinks = graphData.links
      .filter((l) => {
        const sId = typeof l.source === 'string' ? l.source : l.source.id;
        const tId = typeof l.target === 'string' ? l.target : l.target.id;
        return keptIds.has(sId) && keptIds.has(tId);
      })
      .map((l) => ({ ...l }));

    // Tag nodes matching search query
    const matchedIds = new Set<string>();
    if (q) {
      for (const n of keptNodes) {
        if (
          n.title.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
        ) {
          matchedIds.add(n.id);
        }
      }
    }

    return { nodes: keptNodes, links: keptLinks, matchedIds };
  }, [graphData, showPhantom, categoryFilter, searchQuery]);

  const categories = useMemo(() => {
    if (!graphData) return [];
    const set = new Set<string>();
    for (const n of graphData.nodes) {
      if (!n.isPhantom && n.topCategory) set.add(n.topCategory);
    }
    return Array.from(set).sort();
  }, [graphData]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(300, Math.floor(rect.width * dpr));
      canvas.height = Math.max(300, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      if (transformRef.current.x === 0 && transformRef.current.y === 0) {
        transformRef.current = { x: rect.width / 2, y: rect.height / 2, k: 1 };
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const nodes = filteredData.nodes;
    const links = filteredData.links;
    nodesRef.current = nodes;
    linksRef.current = links;

    simRef.current?.stop();

    const sim = forceSimulation<GraphNode>(nodes)
      .force(
        'link',
        forceLink<GraphNode, GraphLink>(links)
          .id((d) => d.id)
          .distance(115)
          .strength(0.7)
      )
      .force('charge', forceManyBody().strength(-260))
      .force('center', forceCenter(0, 0))
      .force(
        'collide',
        forceCollide<GraphNode>().radius((d) => Math.min(26, 10 + d.degree * 2) + 14)
      );

    simRef.current = sim;

    // Adjacency map for neighbor highlighting
    const adjacency = new Map<string, Set<string>>();
    for (const l of links) {
      const s = typeof l.source === 'string' ? l.source : l.source.id;
      const t = typeof l.target === 'string' ? l.target : l.target.id;
      if (!adjacency.has(s)) adjacency.set(s, new Set());
      if (!adjacency.has(t)) adjacency.set(t, new Set());
      adjacency.get(s)!.add(t);
      adjacency.get(t)!.add(s);
    }

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      const { x: tx, y: ty, k } = transformRef.current;
      const hoveredId = hoveredIdRef.current;
      const q = searchQuery.trim().toLowerCase();

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      ctx.translate(tx, ty);
      ctx.scale(k, k);

      // Draw edges
      for (const link of links) {
        const src = link.source as GraphNode;
        const tgt = link.target as GraphNode;
        if (src.x == null || src.y == null || tgt.x == null || tgt.y == null) continue;

        const isHighlighted =
          hoveredId !== null && (src.id === hoveredId || tgt.id === hoveredId);
        const dim = hoveredId !== null && !isHighlighted;

        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(tgt.x, tgt.y);

        if (link.kind === 'unresolved') {
          ctx.setLineDash([4 / k, 4 / k]);
        } else {
          ctx.setLineDash([]);
        }

        ctx.strokeStyle = isHighlighted
          ? isDark
            ? '#60a5fa'
            : '#2563eb'
          : isDark
            ? `rgba(148, 163, 184, ${dim ? 0.08 : 0.28})`
            : `rgba(100, 116, 139, ${dim ? 0.1 : 0.3})`;
        ctx.lineWidth = (isHighlighted ? 2.2 : 1.1) / k;
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw nodes
      for (const node of nodes) {
        if (node.x == null || node.y == null) continue;
        const radius = node.isPhantom ? 6 : Math.min(18, 7 + Math.sqrt(node.degree + 1) * 2.5);
        const isHovered = hoveredId === node.id;
        const isNeighbor = hoveredId ? adjacency.get(hoveredId)?.has(node.id) : false;
        const isSearchMatch = q ? filteredData.matchedIds?.has(node.id) : false;

        let alpha = 1;
        if (hoveredId && !isHovered && !isNeighbor) alpha = 0.22;
        else if (q && !isSearchMatch) alpha = 0.2;

        ctx.globalAlpha = alpha;

        // Halo for hovered / matched
        if (isHovered || isSearchMatch) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, radius + 5 / k, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.25)' : 'rgba(37, 99, 235, 0.18)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
        if (node.isPhantom) {
          ctx.fillStyle = isDark ? '#1e293b' : '#f1f5f9';
          ctx.fill();
          ctx.setLineDash([3 / k, 3 / k]);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.4 / k;
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = node.color;
          ctx.fill();
          ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
          ctx.lineWidth = 1.8 / k;
          ctx.stroke();
        }

        // Labels (show when zoomed in enough, or hovered/neighbor/matched/high degree)
        if (k >= 0.7 || isHovered || isNeighbor || isSearchMatch || node.degree >= 2) {
          const fontSize = Math.max(10, Math.min(13, 11.5 / Math.sqrt(k)));
          ctx.font = `${isHovered ? '600' : '500'} ${fontSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isDark ? '#e2e8f0' : '#1f2937';
          ctx.fillText(node.title, node.x, node.y + radius + 5 / k);
        }
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    };

    sim.on('tick', draw);

    let rafId = 0;
    const renderLoop = () => {
      draw();
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    return () => {
      cancelAnimationFrame(rafId);
      sim.stop();
    };
  }, [filteredData, isDark, searchQuery]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { x, y, k } = transformRef.current;
    return { wx: (sx - x) / k, wy: (sy - y) / k };
  };

  const hitTestNode = (wx: number, wy: number): GraphNode | null => {
    for (let i = nodesRef.current.length - 1; i >= 0; i--) {
      const n = nodesRef.current[i];
      if (n.x == null || n.y == null) continue;
      const r = (n.isPhantom ? 6 : Math.min(18, 7 + Math.sqrt(n.degree + 1) * 2.5)) + 5;
      const dx = wx - n.x;
      const dy = wy - n.y;
      if (dx * dx + dy * dy <= r * r) return n;
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { wx, wy } = screenToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(wx, wy);
    if (hit) {
      hit.fx = hit.x;
      hit.fy = hit.y;
      simRef.current?.alphaTarget(0.25).restart();
      dragStateRef.current = {
        mode: 'node',
        node: hit,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
    } else {
      dragStateRef.current = {
        mode: 'pan',
        node: null,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (drag.mode === 'node' && drag.node) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
        drag.moved = true;
      }
      const { wx, wy } = screenToWorld(e.clientX, e.clientY);
      drag.node.fx = wx;
      drag.node.fy = wy;
      return;
    }
    if (drag.mode === 'pan') {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
      transformRef.current.x += dx;
      transformRef.current.y += dy;
      drag.startX = e.clientX;
      drag.startY = e.clientY;
      return;
    }

    const { wx, wy } = screenToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(wx, wy);
    hoveredIdRef.current = hit ? hit.id : null;
    setHoveredNode(hit);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (drag.mode === 'node' && drag.node) {
      drag.node.fx = null;
      drag.node.fy = null;
      simRef.current?.alphaTarget(0);
      if (!drag.moved) {
        if (drag.node.isPhantom) {
          onCreateMissingNote(drag.node.title);
        } else {
          onOpenNote(drag.node.id);
        }
      }
    }
    dragStateRef.current = { mode: 'none', node: null, startX: 0, startY: 0, moved: false };
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextK = Math.min(3.5, Math.max(0.25, transformRef.current.k * factor));
    const ratio = nextK / transformRef.current.k;
    transformRef.current = {
      x: mx - (mx - transformRef.current.x) * ratio,
      y: my - (my - transformRef.current.y) * ratio,
      k: nextK,
    };
  };

  const resetView = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    transformRef.current = {
      x: (rect?.width || 800) / 2,
      y: (rect?.height || 600) / 2,
      k: 1,
    };
  };

  return (
    <div className="h-full flex flex-col">
      {/* Top Toolbar */}
      <div className="h-12 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-sm font-semibold">知识关系图谱</h2>
          <span className="text-xs text-[var(--text-muted)]">
            {filteredData.nodes.length} 个节点 · {filteredData.links.length} 条连接
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="高亮节点或标签..."
              className="w-40 sm:w-48 pl-8 pr-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs focus:outline-none"
          >
            <option value="ALL">全部分类</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <label className="hidden md:flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showPhantom}
              onChange={(e) => setShowPhantom(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>显示待创建双链</span>
          </label>

          <button
            type="button"
            onClick={() => void loadGraph()}
            title="刷新图谱"
            className="p-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Canvas */}
      <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden bg-[var(--bg-app)]">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
          className={`w-full h-full block ${hoveredNode ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
        />

        {/* Hover Inspector Card */}
        {hoveredNode && (
          <div className="pointer-events-none absolute left-4 top-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 backdrop-blur px-3.5 py-2.5 shadow-lg max-w-xs">
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: hoveredNode.color }}
              />
              <span className="text-xs font-semibold truncate">{hoveredNode.title}</span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-1">
              {hoveredNode.isPhantom
                ? '尚未创建的笔记，点击可立即创建'
                : `${hoveredNode.folder || '根目录'} · ${hoveredNode.degree} 个连接（点击打开）`}
            </div>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="absolute right-4 bottom-4 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 backdrop-blur p-1 shadow-md">
          <button
            type="button"
            onClick={() => (transformRef.current.k = Math.min(3.5, transformRef.current.k * 1.2))}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
            title="放大"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => (transformRef.current.k = Math.max(0.25, transformRef.current.k * 0.85))}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
            title="缩小"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
            title="居中重置"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
