// Adding, renaming, recolouring and archiving categories: the checks and choices behind
// the forms. No Supabase or React in here, so it is easy to test.
import { DEFAULT_CATEGORIES } from '@kuteos/core'
import type { CategoryRow, CategoryScope } from '@kuteos/core'

/** The colours a category can have: the default categories' palette, each with a name for screen readers. */
export const CATEGORY_COLOURS: readonly { value: string; label: string }[] = (() => {
  const names = ['Blue', 'Amber', 'Violet', 'Green', 'Rose', 'Teal']
  const values = [...new Set(DEFAULT_CATEGORIES.map((c) => c.colour.toUpperCase()))]
  return values.map((value, i) => ({ value, label: names[i] ?? `Colour ${i + 1}` }))
})()

/** The longest name the database accepts. */
export const CATEGORY_NAME_MAX = 60

/** A typed name as it would be saved: trimmed, with runs of spaces made single. */
export function cleanCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

const sameName = (a: string, b: string) => cleanCategoryName(a).toLowerCase() === cleanCategoryName(b).toLowerCase()

/** The category with this name in this scope, whatever its status (names are unique per scope). */
export function findCategoryByName(
  categories: readonly CategoryRow[],
  scope: CategoryScope,
  name: string,
  exceptId?: string,
): CategoryRow | undefined {
  return categories.find((c) => c.scope === scope && c.id !== exceptId && sameName(c.name, name))
}

/**
 * Why this name can't be used, or null if it can. `exceptId` is the category being
 * renamed, so keeping its own name (or changing only its case) is fine.
 */
export function categoryNameProblem(
  categories: readonly CategoryRow[],
  scope: CategoryScope,
  name: string,
  exceptId?: string,
): string | null {
  const clean = cleanCategoryName(name)
  if (!clean) return 'Give it a name.'
  if (clean.length > CATEGORY_NAME_MAX) return `Keep it to ${CATEGORY_NAME_MAX} characters.`
  const clash = findCategoryByName(categories, scope, clean, exceptId)
  if (!clash) return null
  if (clash.status === 'archived') return `"${clash.name}" is archived. Bring it back below instead.`
  if (clash.status === 'suggested') return `"${clash.name}" is already suggested. Add it from the suggestion instead.`
  return `There's already a category called "${clash.name}".`
}

/** Where a new category goes: after the others in its scope. */
export function nextCategorySort(categories: readonly CategoryRow[], scope: CategoryScope): number {
  const sorts = categories.filter((c) => c.scope === scope).map((c) => c.sort)
  return sorts.length ? Math.max(...sorts) + 1 : 0
}

/** A colour for a new category: the palette colour used least in its scope, first one on a tie. */
export function suggestCategoryColour(categories: readonly CategoryRow[], scope: CategoryScope): string {
  const used = new Map<string, number>()
  for (const c of categories) {
    if (c.scope !== scope || c.status !== 'active' || !c.colour) continue
    const key = c.colour.toUpperCase()
    used.set(key, (used.get(key) ?? 0) + 1)
  }
  let best = CATEGORY_COLOURS[0].value
  for (const { value } of CATEGORY_COLOURS) if ((used.get(value) ?? 0) < (used.get(best) ?? 0)) best = value
  return best
}

/** Dismissed suggestions and archived categories, which can be brought back. Life first, then by name. */
export function archivedCategories(categories: readonly CategoryRow[]): CategoryRow[] {
  return categories
    .filter((c) => c.status === 'archived')
    .sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'life' ? -1 : 1) || a.name.localeCompare(b.name))
}

/** The patch for an edit: only what changed, with the name cleaned. Null when nothing changed. */
export function categoryPatch(
  category: Pick<CategoryRow, 'name' | 'colour'>,
  edit: { name?: string; colour?: string | null },
): { name?: string; colour?: string | null } | null {
  const patch: { name?: string; colour?: string | null } = {}
  if (edit.name !== undefined) {
    const name = cleanCategoryName(edit.name)
    if (name && name !== category.name) patch.name = name
  }
  if (edit.colour !== undefined && edit.colour !== category.colour) patch.colour = edit.colour
  return Object.keys(patch).length ? patch : null
}
