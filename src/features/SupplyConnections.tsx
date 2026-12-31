import { useEffect, useState, type RefObject } from "react";

type Edge = { key: string; path: string; tone: string; dashed: boolean };

// Draw only relationships whose end nodes are visible. Actual quantities are
// always displayed on the nodes; line width is not a throughput measure.
export function SupplyConnections({
  board,
  revision,
}: {
  board: RefObject<HTMLDivElement | null>;
  revision: string;
}) {
  const [edges, setEdges] = useState<Edge[]>([]);
  // The board is a parent host element; its ref may not be assigned yet
  // when this child layout effect runs on first navigation. After commit,
  // the ref and all flow nodes are available, including on a remount.
  useEffect(() => {
    const el = board.current;
    if (!el) return;
    let frame = 0;
    const find = () =>
      Array.from(el.querySelectorAll<HTMLElement>("[data-chain-node]"));
    function measure() {
      frame = 0;
      const root = el!.getBoundingClientRect(),
        nodes = find();
      function anchor(node: HTMLElement, side: "left" | "right") {
        const r = node.getBoundingClientRect(),
          clip = node.closest(".chainFlow")?.getBoundingClientRect();
        if (!clip || !r.width || !r.height || !clip.width || !clip.height)
          return null;
        const top = Math.max(r.top, clip.top),
          bottom = Math.min(r.bottom, clip.bottom);
        if (bottom <= top + 2) return null;
        return { x: r[side] - root.left, y: (top + bottom) / 2 - root.top };
      }
      const middle = nodes.find((n) => n.dataset.chainNode === "product");
      const result: Edge[] = [];
      if (middle)
        for (const node of nodes) {
          const kind = node.dataset.chainKind;
          if (kind !== "material" && kind !== "channel" && kind !== "support")
            continue;
          const [from, to] =
            kind === "material" ? [node, middle] : [middle, node];
          const a = anchor(from, "right"),
            b = anchor(to, "left");
          if (!a || !b || b.x <= a.x + 3) continue;
          const bend = Math.max(8, (b.x - a.x) * 0.55);
          result.push({
            key: node.dataset.chainNode!,
            path: `M${a.x},${a.y} C${a.x + bend},${a.y} ${b.x - bend},${b.y} ${Math.max(a.x, b.x - 3)},${b.y}`,
            tone: node.dataset.chainTone ?? "normal",
            dashed: kind === "support" || node.dataset.chainTone === "idle",
          });
        }
      setEdges((prev) =>
        JSON.stringify(prev) === JSON.stringify(result) ? prev : result,
      );
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    for (const node of find()) observer.observe(node);
    for (const flow of el.querySelectorAll(".chainFlow"))
      observer.observe(flow);
    el.addEventListener("scroll", schedule, true);
    // Native details inside nodes may open without a React render.
    el.addEventListener("toggle", schedule, true);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.removeEventListener("scroll", schedule, true);
      el.removeEventListener("toggle", schedule, true);
    };
  }, [board, revision]);
  return (
    <svg className="chainConnections" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="chainNormal">
          <stop stopColor="var(--chart)" />
          <stop offset="1" stopColor="var(--chart-tip)" />
        </linearGradient>
        <linearGradient id="chainRisk">
          <stop stopColor="var(--negative)" />
          <stop offset="1" stopColor="var(--recruiting)" />
        </linearGradient>
        <linearGradient id="chainRetail">
          <stop stopColor="var(--chart)" />
          <stop offset="1" stopColor="var(--retail)" />
        </linearGradient>
        <linearGradient id="chainSales">
          <stop stopColor="var(--chart)" />
          <stop offset="1" stopColor="var(--sales)" />
        </linearGradient>
        {[
          ["Normal", "var(--chart-tip)"],
          ["Risk", "var(--recruiting)"],
          ["Retail", "var(--retail)"],
          ["Sales", "var(--sales)"],
          ["Idle", "var(--sub)"],
          ["Support", "var(--publicity)"],
        ].map(([name, color]) => (
          <marker
            key={name}
            id={`chainArrow${name}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="8"
            markerHeight="8"
            orient="auto"
            markerUnits="userSpaceOnUse"
          >
            <path d="M0 0L10 5L0 10L2.5 5Z" fill={color} />
          </marker>
        ))}
      </defs>
      {edges.map((e) => {
        const tone = e.tone[0].toUpperCase() + e.tone.slice(1);
        const stroke =
          e.tone === "idle"
            ? "var(--sub)"
            : e.tone === "support"
              ? "var(--publicity)"
              : `url(#chain${tone})`;
        return (
          <g key={e.key} data-edge={e.key} data-tone={e.tone}>
            {!e.dashed && (
              <path
                d={e.path}
                fill="none"
                stroke={stroke}
                strokeWidth="13"
                opacity=".18"
              />
            )}
            <path
              d={e.path}
              fill="none"
              stroke={stroke}
              strokeWidth={e.dashed ? 2 : 5}
              strokeDasharray={e.dashed ? "4 4" : undefined}
              opacity={e.dashed ? 0.68 : 0.9}
              markerEnd={`url(#chainArrow${tone})`}
            />
          </g>
        );
      })}
    </svg>
  );
}
