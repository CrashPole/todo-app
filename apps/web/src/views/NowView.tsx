import { useMemo } from 'react'
import { DumpBox } from '../components/DumpBox.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { PendingCaptures, Tray } from '../components/Tray.tsx'
import { activeCategories, isDone, localDate, nextUpItems, nowItems, todayHeading } from '../lib/logic.ts'
import { useAppState } from '../lib/store.ts'

export function NowView() {
  const { items, categories, ready } = useAppState()
  const today = localDate()
  const now = useMemo(() => nowItems(items, today), [items, today])
  const nextUp = useMemo(() => nextUpItems(items, now.items), [items, now.items])
  const hasAny = items.some((i) => i.reviewed)
  const rooms = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      if (!isDone(item) && item.category_id) counts.set(item.category_id, (counts.get(item.category_id) ?? 0) + 1)
    }
    return activeCategories(categories).map((c) => ({ category: c, open: counts.get(c.id) ?? 0 }))
  }, [categories, items])

  return (
    <>
      <div className="now-intro">
        <header className="now-head">
          <h1 className="now-title">Today’s table</h1>
          <span className="now-date">{todayHeading()}</span>
        </header>
        {rooms.length > 0 && (
          <nav className="room-strip" aria-label="Rooms">
            {rooms.map(({ category, open }) => (
              <a
                key={category.id}
                className="room-pill"
                href={`#categories/${encodeURIComponent(category.id)}`}
              >
                <span className="dot" style={{ background: category.colour ?? 'var(--faint)' }} />
                <span>{category.name}</span>
                {open > 0 && <span className="room-count">{open}</span>}
              </a>
            ))}
          </nav>
        )}
      </div>
      <DumpBox autoFocus />
      <PendingCaptures />
      <Tray />
      <section className="now-section" aria-labelledby="now-heading">
        <div className="section-head">
          <h2 id="now-heading">Now</h2>
          {now.items.length > 0 && <span className="muted small">In view today</span>}
        </div>
        {now.items.length > 0 ? (
          <ul className="items">
            {now.items.map((item) => (
              <ItemRowView key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          ready &&
          nextUp.length === 0 && (
            <p className="empty">
              {hasAny
                ? 'Nothing pressing. Pinned, high-priority and this week’s items show up here.'
                : 'Nothing here yet. Dump whatever is on your mind above and Kuteos will sort it.'}
            </p>
          )
        )}
        {now.more > 0 && (
          <p className="more">
            {now.more} more waiting in <a href="#categories">Categories</a>.
          </p>
        )}
      </section>
      {nextUp.length > 0 && (
        <section className="now-section" aria-labelledby="next-up-heading">
          <div className="section-head">
            <h2 id="next-up-heading">Next up</h2>
          </div>
          <ul className="items">
            {nextUp.map((item) => (
              <ItemRowView key={item.id} item={item} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
