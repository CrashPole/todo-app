// Writes the sorter contract for the Edge Functions. Run with: npm run gen:schema
import { writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sorterContract } from '../src/contract.ts'

export const CONTRACT_PATH = fileURLToPath(
  new URL('../../../supabase/functions/_shared/sorter-contract.json', import.meta.url),
)

export const renderContract = () => JSON.stringify(sorterContract(), null, 2) + '\n'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(CONTRACT_PATH, renderContract())
  console.log(`Wrote ${CONTRACT_PATH}`)
}
