// The idea map: open ideas in a box per category, with lines for the links between them.
// Picking one highlights what it connects to and opens it below.
import { ArrowLeft } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ItemEditor } from '../components/Item.tsx'
import { layoutMap, mapContent, type IdeaMap, type MapNode } from '../lib/map.ts'
import { otherEnd } from '../lib/related.ts'
import { useAppState } from '../lib/store.ts'

/** The width of an element, kept up to date. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

function Node({
  node,
  selected,
  faded,
  onSelect,
}: {
  node: MapNode
  selected: boolean
  faded: boolean
  onSelect: () => void
}) {
  const { item, x, y, w, h, lines } = node
  const className = ['map-node', selected && 'selected', faded && 'faded', item.kind !== 'idea' && 'other']
    .filter(Boolean)
    .join(' ')
  return (
    <g
      className={className}
      role="button"
      tabIndex={0}
      aria-label={item.title}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onSelect()
      }}
    >
      <title>{item.title}</title>
      <rect x={x} y={y} width={w} height={h} rx={12} style={{ stroke: node.colour ?? undefined }} />
      <text x={x + w / 2} textAnchor="middle" aria-hidden="true">
        {lines.map((line, i) => (
          <tspan key={i} x={x + w / 2} y={y + h / 2 + 4.5 + (i - (lines.length - 1) / 2) * 16}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
}

export function MapSvg({ map, selectedId, onSelect }: { map: IdeaMap; selectedId: string | null; onSelect: (id: string) => void }) {
  const near = new Set(selectedId ? map.edges.flatMap((e) => otherEnd(e.link, selectedId) ?? []) : [])
  return (
    <svg
      className="map"
      width={map.width}
      height={map.height}
      viewBox={`0 0 ${map.width} ${map.height}`}
      role="group"
      aria-label="Ideas by category, with the links between them"
    >
      {map.clusters.map((c) => (
        <g key={c.key} className="map-cluster">
          <rect x={c.x} y={c.y} width={c.w} height={c.h} rx={16} />
          <circle cx={c.x + 20} cy={c.y + 23} r={5} style={{ fill: c.colour ?? 'var(--faint)' }} />
          <text x={c.x + 33} y={c.y + 28}>
            {c.label}
          </text>
        </g>
      ))}
      {map.edges.map(({ link, path }) => {
        const mine = selectedId !== null && otherEnd(link, selectedId) !== null
        const className = ['map-link', link.source, mine && 'selected', selectedId && !mine && 'faded'].filter(Boolean).join(' ')
        return <path key={link.id} className={className} d={path} />
      })}
      {map.nodes.map((node) => (
        <Node
          key={node.item.id}
          node={node}
          selected={node.item.id === selectedId}
          faded={selectedId !== null && node.item.id !== selectedId && !near.has(node.item.id)}
          onSelect={() => onSelect(node.item.id)}
        />
      ))}
    </svg>
  )
}

export function IdeasView() {
  const { items, links, categories, ready } = useAppState()
  const [picked, setPicked] = useState<string | null>(null)
  const { ref, width } = useWidth()
  const content = useMemo(() => mapContent(items, links), [items, links])
  const map = useMemo(() => (width > 0 ? layoutMap(content, categories, width) : null), [content, categories, width])
  // Finished or deleted while it was open: nothing is picked any more.
  const selected = content.items.find((i) => i.id === picked) ?? null

  return (
    <section aria-labelledby="ideas-heading">
      <div className="section-head">
        <h2 id="ideas-heading">Idea map</h2>
        <a className="ghost small" href="#categories">
          <ArrowLeft size={14} />
          Categories
        </a>
      </div>
      {content.items.length === 0 ? (
        ready && <p className="empty">No open ideas yet. Dump a few and Kuteos will map how they connect.</p>
      ) : (
        <p className="muted small map-hint">
          Tap an idea to see what it connects to. Dashed lines are links Kuteos suggested.
        </p>
      )}
      <div ref={ref}>
        {map && content.items.length > 0 && (
          <MapSvg
            map={map}
            selectedId={selected?.id ?? null}
            onSelect={(id) => setPicked((current) => (current === id ? null : id))}
          />
        )}
      </div>
      {selected && (
        <div className="map-detail">
          <ItemEditor key={selected.id} item={selected} onClose={() => setPicked(null)} />
        </div>
      )}
    </section>
  )
}
