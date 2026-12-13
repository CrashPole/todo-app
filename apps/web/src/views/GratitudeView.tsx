// The Gratitude tab, in Turkish: namaz vakitleri (first), kıble and dini günler.

import { DiniGunler } from '../components/namaz/DiniGunler.tsx'
import { Kible } from '../components/namaz/Kible.tsx'
import { Vakitler } from '../components/namaz/Vakitler.tsx'
import type { GratitudePage } from '../lib/routes.ts'

export function GratitudeView({ page }: { page: GratitudePage }) {
  return (
    <div className="namaz" lang="tr">
      {page === 'kible' ? <Kible /> : page === 'dini-gunler' ? <DiniGunler /> : <Vakitler />}
    </div>
  )
}
