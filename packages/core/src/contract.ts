import { DEFAULT_CATEGORIES } from './categories.ts'
import { KINDS } from './kinds/index.ts'
import { sorterJsonSchema, wireDataKey } from './sorter.ts'

/**
 * Everything the server-side sorter needs, as plain JSON. `npm run gen:schema` writes it to
 * supabase/functions/_shared/sorter-contract.json so the Edge Functions (Deno) don't have to
 * import this package. A test fails if that file is out of date.
 */
export function sorterContract() {
  return {
    kinds: KINDS.map((k) => ({
      id: k.id,
      label: k.label,
      scope: k.scope,
      statuses: k.statuses,
      doneStatuses: k.doneStatuses,
      aiHint: k.aiHint,
      // Data field -> its key in the wire format's `data` object (see fromWire()).
      dataKeys: Object.fromEntries(Object.keys(k.data.shape).map((field) => [field, wireDataKey(k.id, field)])),
    })),
    defaultCategories: DEFAULT_CATEGORIES,
    outputSchema: sorterJsonSchema(),
  }
}
