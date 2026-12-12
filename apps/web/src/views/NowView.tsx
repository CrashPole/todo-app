import { useMemo } from 'react'
import { DumpBox } from '../components/DumpBox.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { PendingCaptures, Tray } from '../components/Tray.tsx'
import { localDate, nextUpItems, nowItems, todayHeading } from '../lib/logic.ts'
import { useAppState } from '../lib/store.ts'

export function NowView() {
  const { items, ready } = useAppState()
  const today = localDate()
  const now = useMemo(() => nowItems(items, today), [items, today])
  const nextUp = useMemo(() => nextUpItems(items, now.items), [items, now.items])
  const hasAny = items.some((i) => i.reviewed)

  return (
    <>
      <DumpBox autoFocus />
      <PendingCaptures />
      <Tray />
      <section aria-labelledby="now-heading">
        <div className="section-head">
          <h2 id="now-heading">Now</h2>
          <span className="muted small">{todayHeading()}</span>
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
        <section aria-labelledby="next-up-heading">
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
