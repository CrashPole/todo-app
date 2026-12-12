// The unsent dump draft is kept per account, so a shared device never shows one
// person's half-typed dump to the next.
export const OLD_DRAFT_KEY = 'kuteos.draft'

export const draftKey = (userId: string) => `kuteos.draft.${userId}`

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Reads this user's draft. A draft saved before drafts were per account moves over once. */
export function loadDraft(store: Store, userId: string): string {
  const key = draftKey(userId)
  const own = store.getItem(key)
  if (own !== null) return own
  const old = store.getItem(OLD_DRAFT_KEY)
  if (old === null) return ''
  store.removeItem(OLD_DRAFT_KEY)
  if (old) store.setItem(key, old)
  return old
}

export function saveDraft(store: Store, userId: string, text: string): void {
  if (text) store.setItem(draftKey(userId), text)
  else store.removeItem(draftKey(userId))
}
