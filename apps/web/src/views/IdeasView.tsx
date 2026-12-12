// The idea map: open ideas in a box per category, with lines for the links between them.
// Picking one highlights what it connects to and opens it below.
import { ArrowLeft } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ItemEditor } from '../components/Item.tsx'
import { layoutMap, mapContent, NODE_FONT_SIZE, type IdeaMap, type MapNode, type MeasureText } from '../lib/map.ts'
import { otherEnd } from '../lib/related.ts'
import { useAppState } from '../lib/store.ts'

/** The width of an element and a text measurer using its computed font, kept up to date. */
function useMapMetrics() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [measure, setMeasure] = useState<MeasureText | undefined>(undefined)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setWidth(Math.floor(el.clientWidth))
    update()

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const fontFamily = getComputedStyle(el).fontFamily || 'sans-serif'
      ctx.font = `${NODE_FONT_SIZE}px ${fontFamily}`
      if (ctx.measureText('M').width > 0) {
        setMeasure(() => (text: string) => {
          const metrics = ctx.measureText(text)
          const ink =
            Number.isFinite(metrics.actualBoundingBoxLeft) && Number.isFinite(metrics.actualBoundingBoxRight)
              ? metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
              : 0
          return Math.max(metrics.width, ink)
        })
      }
    }

    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width, measure }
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
  const clipId = `map-node-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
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
      <defs>
        <clipPath id={clipId}>
          <rect x={x + 4} y={y + 2} width={Math.max(0, w - 8)} height={Math.max(0, h - 4)} rx={12} />
        </clipPath>
      </defs>
      <rect x={x} y={y} width={w} height={h} rx={16} style={{ stroke: node.colour ?? undefined }} />
      <text x={x + w / 2} textAnchor="middle" aria-hidden="true" clipPath={`url(#${clipId})`}>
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
          <rect
            x={c.x}
            y={c.y}
            width={c.w}
            height={c.h}
            rx={22}
            style={c.colour ? { fill: `color-mix(in srgb, ${c.colour} 10%, var(--surface))` } : undefined}
          />
          <circle cx={c.x + 20} cy={c.y + 22} r={4.5} style={{ fill: c.colour ?? 'var(--faint)' }} />
          <text x={c.x + 32} y={c.y + 26}>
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
  const { ref, width, measure } = useMapMetrics()
  const content = useMemo(() => mapContent(items, links), [items, links])
  const map = useMemo(() => (width > 0 ? layoutMap(content, categories, width, measure) : null), [content, categories, width, measure])
  // Finished or deleted while it was open: nothing is picked any more.
  const selected = content.items.find((i) => i.id === picked) ?? null

  return (
    <section aria-labelledby="ideas-heading">
      <div className="section-head">
        <h1 id="ideas-heading" className="page-title">Idea map</h1>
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
