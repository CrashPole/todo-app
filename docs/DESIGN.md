# Kuteos 2 — Design Directions

> **Goal:** Make Kuteos feel like a calm, warm, personal lifestyle space — something you *want* to open with morning coffee and again while winding down at night — rather than a productivity spreadsheet or a wall of overdue red checkboxes.

---

## 1. What Kuteos should feel like

Most task apps treat a human life like an engineering backlog: stark white grids, loud red overdue badges, dense toolbars, and guilt metrics. Kuteos starts from the opposite truth — **a brain dump is an act of relief.** You unload half-formed thoughts from a walk home, late-night reflections, favours for people you love, articles worth savouring, and ideas that unexpectedly connect.

Kuteos should feel:
- **Unrushed and forgiving.** Past dates stay quiet (never red alarms). Empty states feel spacious, not accusing. Nothing shouts for attention.
- **Warm and tactile.** Surfaces should feel like linen paper, sunlit plaster, or a quiet room by a lamp — never sterile hospital white or cold pure `#000000`.
- **Personal, not corporate.** Category colours should feel mineral and botanical rather than neon SaaS tags. The voice of the UI stays plain, gentle, and human.
- **Effortless to enter.** Opening the app puts you straight into a welcoming place to speak or type, with zero ceremony before a thought fades.
- **Equally natural at 07:30 and 23:30.** Light mode feels like daylight by a window; dark mode feels like a warm bedside lamp, never a harsh terminal.

### Who it is for
- **The owner:** Daily morning check-ins, walk-home voice dumps, PhD & work notes, side-project ideas connecting on the Idea map, saved Substack articles, job tracking, and thoughtful reminders for Aysegul and friends.
- **Family and friends:** People who aren't looking to adopt a "productivity system." The app must feel immediately approachable, gentle, and self-explanatory on a phone without jargon or setup friction.

### Guardrails that never change
Every direction below preserves all functional and technical constraints:
1. **Every feature keeps working:** Now, DumpBox (text, live voice + audio recording, link preview, offline outbox), Just sorted review tray, Categories (with AI suggestions), Idea map, Reading, Jobs board, Dumps history, and Auth.
2. **Phone first, great on desktop:** Comfortable at `375 px` (thumb-zone bottom navigation, `16 px` inputs so iOS Safari never zooms) and poised at `1280 px` (header tabs, wider canvas for Jobs and Idea map).
3. **Light and dark modes:** First-class palettes for both, following `prefers-color-scheme`.
4. **Accessible by default:** WCAG AA contrast (`>= 4.5:1` for text, `>= 3:1` for interactive outlines), crisp `:focus-visible` rings, semantic landmarks & screen-reader labels, and full `@media (prefers-reduced-motion: reduce)` support.
5. **Zero heavy UI libraries:** Pure CSS custom properties, native system typography (instant offline PWA load), existing Lucide icons, and lightweight SVG.

---

## 2. Brand mark (black & white)

Across all three directions, the Kuteos logo moves from the old purple stick-figure `K` to a **monochrome black-and-white architectural monogram**:
- A clean obsidian (`#111111`) rounded square with a crisp white sculpted `K` (inverting to `#FFFFFF` with `#111111` mark on dark surfaces).
- A deliberate optical negative-space split separates the straight vertical spine from the flowing right-hand chevron — keeping the mark sharp at `16 px` favicon size and poised at `512 px` app-icon size.
- Files: [docs/design/logo.svg](design/logo.svg) · [docs/design/logo-preview.html](design/logo-preview.html) (light/dark, scale legibility, and before/after comparison).

---

## 3. Three distinct directions

Each direction has a self-contained phone-size mockup (`375 px` viewport, with interactive **Now**, **Capture**, **Idea map**, and **Light / Dark** toggles) that you can open directly in any browser:

| Direction | Metaphor | Primary feel | Mockup |
| --- | --- | --- | --- |
| **1. Morning Paper** *(Recommended)* | Personal broadsheet & linen notebook | Editorial, literary, warm parchment & terracotta ink | [docs/design/morning-paper.html](design/morning-paper.html) |
| **2. Warm Rooms** | Sunlit house with quiet rooms | Architectural, serene, limestone & botanical sage | [docs/design/warm-rooms.html](design/warm-rooms.html) |
| **3. Dusk & Dawn** | Pocket sanctuary shaped by time of day | Atmospheric, poetic, pearl dawn & twilight velvet | [docs/design/dusk-and-dawn.html](design/dusk-and-dawn.html) |

---

### Direction 1: Morning Paper *(Recommended)*
**Mockup:** [docs/design/morning-paper.html](design/morning-paper.html)

**The idea:** Imagine a favourite cloth-bound notebook laid open beside your morning cup of coffee — and again on the nightstand before sleep. Thoughts aren't "tickets"; they are clippings, notes, and quiet intentions settled onto warm paper.

- **How the day is framed:**
  - *Morning:* A quiet editorial masthead (`Saturday, 12 December` with a soft `Morning` note) opens straight onto a warm cotton writing sheet for your brain dump. Below it, **Just sorted** reads like folded paper slips waiting for a quick glance, and **Now** is a calm short list separated by delicate hairline rules — like a page in a daily diary.
  - *Evening wind-down:* Dark mode becomes candlelit espresso-charcoal (`#171411`) with warm parchment ink (`#EFE8DC`) and soft ember terracotta (`#E08963`) — gentle on tired eyes during an 11 pm unload.
- **How life areas are shown (Journal tabs & chapters):**
  - Categories appear as tactile **linen bookmarker tabs** with mineral ink dots (terracotta, sage, dusty slate, ochre, rose, plum) and editorial serif chapter headings.
  - Works harmoniously across every view: **Reading** feels like a literary digest, **Dumps** reads like a voice-and-text journal, and **Jobs** feels like neat index cards on a desk.
- **Typography:**
  - Native high-craft editorial serif (`Iowan Old Style`, `Charter`, `Georgia`, `Palatino`, serif) for headings, the date masthead, and cluster titles; clean humanist system sans for item rows, inputs, and chips; tabular figures for timers and counts. Zero font downloads needed.
- **Palette:**
  - *Light:* Unbleached linen `#F6F1E7`, cotton paper `#FCF9F2`, warm oat `#EFE8DA`, charcoal-sepia `#25211C`, warm stone `#6A6156`, terracotta ink `#B85D3B`.
  - *Dark:* Espresso ink `#171411`, dark walnut `#211D18`, warm umber `#2B251F`, parchment `#EFE8DC`, taupe `#ABA194`, ember clay `#E08963`.
- **Capture, motion & sound:**
  - *Capture:* Uncluttered stationery sheet with a warm terracotta mic button that breathes slowly while listening (no alarming neon red). Pasting a URL surfaces a quiet bookmark ribbon (`Will read substack.com`).
  - *Motion:* Paper-settling ease (`cubic-bezier(0.22, 1, 0.36, 1)`, `220–280 ms`). Items settle gently into place when kept; reduced motion collapses to instant opacity changes.
  - *Sound (optional, opt-in via Web Audio — zero external audio files):* Soft acoustic foley — a muted wooden desk tap when recording begins, a quiet paper-hush when a dump finishes sorting, and a crisp graphite check tick when marking something done.
- **Idea map:** Looks like **pinned index cards & ink threads on a linen notebook spread** — warm paper category folios, serif folio headers, solid terracotta threads for confirmed links, dashed graphite threads for AI suggestions, and solid opaque cards when unfocused so lines never obscure titles.

---

### Direction 2: Warm Rooms
**Mockup:** [docs/design/warm-rooms.html](design/warm-rooms.html)

**The idea:** Inspired by calm Scandinavian interiors (Kinfolk, Muji). Your life isn't a flat list; it's a sunlit house with distinct rooms (`Work`, `Business ideas`, `Academia`, `Personal errands`, `For Aysegul`, `For others`), and **Now** is the **entryway table** where only today's keys, notes, and mail sit out in view.

- **How the day is framed:**
  - *Morning:* Airy limestone background with soft rounded stone surfaces (`22–26 px` radii). The capture box feels like a smooth ceramic catch-all bowl at the top of the entryway; **Just sorted** sits just below like incoming letters waiting to be carried to their rooms.
  - *Evening wind-down:* Twilight pine-slate (`#131715`) with mossy charcoal rooms and soft lichen-sage accents (`#7FB89E`), turning the house quiet for the night.
- **How life areas are shown (Rooms):**
  - Categories feel like **distinct sunlit rooms**, each tinted with a gentle wash of its mineral colour and anchored by soft pill controls and generous padding. Less about hairlines and ink, more about soft surfaces and calm spacing.
- **Typography:**
  - Rounded-friendly humanist sans throughout (`SF Pro Rounded` / `system-ui`), calm medium weights (`500–600`), generous line-height (`1.55`), and airy uppercase micro-labels (`0.72rem`, wide tracking) for room names and kind groups.
- **Palette:**
  - *Light:* Limestone `#F4F2EC`, warm plaster `#FDFCF9`, pebble `#EAE6DC`, deep moss `#1F2421`, olive stone `#5F6861`, botanical sage `#3A6653`.
  - *Dark:* Pine night `#131715`, deep slate-moss `#1B211E`, soft moss card `#242C28`, mist ivory `#EAECE8`, lichen `#9AA69D`, sunlit sage `#7FB89E`.
- **Capture, motion & sound:**
  - *Capture:* Softly elevated cushion card with a sage-stone mic button that expands an organic concentric ripple while listening, and a warm amber pebble indicator for offline/pending uploads.
  - *Motion:* Buoyant, water-settling spring curve (`cubic-bezier(0.34, 1.2, 0.64, 1)`, `260 ms`), subtle press feedback on pebbles and room pills, full reduced-motion fallback.
  - *Sound (optional, opt-in via Web Audio):* Soft ceramic/marimba harmonics — a warm low fifth on mic start, a gentle two-note interval when sorting finishes, and a muted pebble click on completion.
- **Idea map:** Looks like **architectural room enclosures with botanical arcs** — softly tinted rounded room zones, curved sage & dashed-ochre connectors, pill-edged cards, and a serene focus spotlight when tapping an idea.

---

### Direction 3: Dusk & Dawn
**Mockup:** [docs/design/dusk-and-dawn.html](design/dusk-and-dawn.html)

**The idea:** Shaped by the natural rhythm of morning and night (inspired by calm weather journals and pocket reflection apps). Rather than paper or architecture, the interface carries a subtle **time-of-day atmosphere** — a whisper of apricot-pearl dawn in light mode, and velvet twilight indigo with warm lantern gold in dark mode.

- **How the day is framed:**
  - *Morning:* A delicate sunrise wash at the top of the screen greets you (`Good morning · Saturday 12 Dec`) above a porcelain floating capture card, making a 30-second morning check-in feel like a small ritual.
  - *Evening wind-down:* Dark mode is the hero experience here — deep indigo-velvet (`#11121B`) with a subtle horizon glow and warm lantern-gold highlights (`#E6B26D`), built specifically for clearing your mind before bed.
- **How life areas are shown (Atmospheric bands & constellations):**
  - Life areas use luminous soft dots and subtle tonal bands. Keeps a direct visual lineage to Kuteos's existing violet brand mark (`#7F77DD`), evolved into richer twilight indigo and warm gold rather than default purple.
- **Typography:**
  - Expressive editorial serif for the greeting and view titles paired with crisp UI sans for everything functional — poetic at the top of each screen, effortlessly scannable underneath.
- **Palette:**
  - *Light:* Pearl alabaster `#F7F5F2` with a soft sunrise wash `#FBF2E8` at the top, pure porcelain `#FFFFFF`, warm mist `#EFECE7`, twilight ink `#1F1E2A`, dusk muted `#646278`, deep twilight indigo `#524B9E` + warm amber highlight `#B5722B`.
  - *Dark:* Velvet midnight `#11121B` with a `#1B1D30` horizon glow, indigo-slate `#1A1B27`, elevated dusk `#242636`, starlight `#EEECF7`, silver-lavender `#A2A0BC`, soft periwinkle `#A8A0F5` + lantern gold `#E6B26D`.
- **Capture, motion & sound:**
  - *Capture:* Floating translucent porcelain/velvet capture card with a luminous indigo-gold breathing aura while recording and a calm slow shimmer while Kuteos sorts.
  - *Motion:* Slow, tidal fades and gentle drifts (`320–400 ms`), soft focus halo transitions; immediately simplified under `prefers-reduced-motion`.
  - *Sound (optional, opt-in via Web Audio):* Soft glass-harp sine swells — a quiet breath-in chime on record start, a warm lantern harmonic when items land in the tray, and a tiny water-drop tick when done.
- **Idea map:** Looks like **a starry twilight constellation chart** — delicate luminous curves, soft halos on the picked idea and its linked neighbours, crisp opaque cards against a serene dusk or pearl canvas.

---

## 4. Recommendation

**Start with Direction 1: *Morning Paper*, borrowing one light touch from *Dusk & Dawn*.**

Why *Morning Paper* fits Kuteos best:
1. **Furthest from a to-do list, closest to daily life.** Warm linen, editorial serif headings, and terracotta ink immediately signal *"personal journal and thinking space"* rather than *"task tracker."*
2. **Elevates every single view in Kuteos 2.** Because Kuteos isn't just tasks — it's voice transcripts (**Dumps**), Substack essays (**Reading**), late-night thoughts (**Idea map**), and life notes (**Categories**) — an editorial paper aesthetic makes long text and ideas genuinely enjoyable to read, not just check off.
3. **Welcoming to family and friends.** Everyone knows how a warm notebook feels. There is no visual steepness, no dark-tech aesthetic to get used to, and light/dark both stay cozy and high-contrast.
4. **Effortless to build cleanly in D3 & D4.** Uses zero external fonts (fast offline PWA), maps cleanly onto CSS custom properties in `apps/web/src/style.css`, and requires zero layout gymnastics or heavy libraries.

**Suggested mix-in (optional):**
- Borrow *Dusk & Dawn*'s gentle **time-of-day framing** in the `Now` header (*Morning* / *Afternoon* / *Evening* beside the date, and a slightly warmer evening tone in dark mode) without adding complex sky gradients.
- Keep **optional capture sounds** off by default (a simple quiet toggle later, or omitted until wanted) so Kuteos never surprises someone in a quiet room.

---

## 5. Choice (for D2)

*Owner: after reviewing this doc and opening the three HTML mockups in `docs/design/`, write your pick (or mix-and-match notes) here and change **D3** to `gemini` in `docs/NIGHTLY.md`.*

- **Chosen direction:** Warm Rooms (the owner's pick, 12 December).
- **Things to keep / tweak:** use its palette, rounded type, room tints and Idea map as described in section 3. Use the new black-and-white logo ([logo.svg](design/logo.svg)) for the app icon, favicon and header. Sounds stay off.

---

## 6. Life organiser mockups (D5 — Warm Rooms)

Self-contained phone (`375 px`) and desktop (`1280 px`), light and dark mockups extending Warm Rooms into the five-tab life organiser described in [LIFE.md](LIFE.md):

- **Today dashboard (all 10 blocks, Morning & Evening order):** [docs/design/life-today.html](design/life-today.html)
- **Practice (Meditate timer & calendar, Gratitude, Private Journal):** [docs/design/life-practice.html](design/life-practice.html)
- **Numbers (Streaks, 7d / 30d / 12m plain SVG charts, CSV export, Sunday weekly review):** [docs/design/life-numbers.html](design/life-numbers.html)
