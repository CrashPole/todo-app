import { DEFAULT_CATEGORIES, KINDS } from '@kuteos/core'

// Placeholder screen from the phase 0 scaffold. Phase 1a replaces it with sign-in,
// the dump box, the "Just sorted" tray and the category views.
export function App() {
  return (
    <main className="placeholder">
      <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={48} height={48} />
      <h1>Kuteos 2</h1>
      <p>Dump everything. Kuteos sorts it.</p>
      <section>
        <h2>Categories</h2>
        <ul>
          {DEFAULT_CATEGORIES.map((c) => (
            <li key={c.name} style={{ borderColor: c.colour }}>
              {c.name}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>What it keeps</h2>
        <ul>
          {KINDS.map((k) => (
            <li key={k.id}>{k.plural}</li>
          ))}
        </ul>
      </section>
    </main>
  )
}
