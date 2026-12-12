# Kuteos as a life organiser

Kuteos started as a brain-dump to-do app ([PLAN.md](PLAN.md), phases 0–6). This plan grows it into
the place the owner opens every morning and evening: practices with streaks, reading and research
picked for the day, inspiration, and the numbers behind it all. Written 12 December 2026 from the
owner's wish list.

## Who it is for, and what it should feel like
The owner is research-oriented, reads a lot, meditates, journals, practises gratitude, runs, and
likes habits, routines, numbers and personal development. Kuteos should:
- **Start the day.** One screen in the morning: a quote, today's paper, the news, what to do,
  and which practices are still open.
- **Close the day.** In the evening: gratitude, a journal entry, the day's numbers.
- **Count things honestly.** Streaks, minutes, kilometres, pages and papers, shown as plain
  numbers and simple charts, exportable for anyone who wants to analyse them.
- **Stay calm.** The Warm Rooms design ([DESIGN.md](DESIGN.md)): no guilt, no red, no badges
  shouting. A broken streak is shown kindly, with the longest streak beside it.

## The app, in five tabs
The phone's bottom bar holds five tabs; capture (type, talk, paste) stays one tap away on every tab.

| Tab | What's in it |
| --- | --- |
| **Today** (new home) | The dashboard: see below. |
| **Do** | Now, Categories (with the Idea map), Jobs, Dumps: everything Kuteos does today. |
| **Read** | Reading list, Quotes, News, Papers, Shelf (books, podcasts, audiobooks). |
| **Practice** | Meditate (timer and calendar), Gratitude, Journal, Habits and routines. |
| **Numbers** | Streaks and charts for every practice and area, with CSV export. |

### Today, the dashboard
From top to bottom, each block a tap away from its tab:
1. **Greeting:** date, time of day (morning, afternoon, evening), and how the day's
   routine is going: "2 of 4 morning practices done".
2. **Capture:** the dump box, small, opens full size on tap.
3. **Reminders:** practices of the current routine not done yet ("Gratitude: three good
   things", "Journal tonight"), each one tap to start.
4. **Quote of the day,** from the owner's own quotes.
5. **Streaks:** Meditation (days), Gratitude (days), Journal (days), Running (weeks, and
   kilometres this week from Strava). Tap Meditation to open the Meditate tab with minutes per day.
6. **Now:** the next three things to do.
7. **Read today:** one research paper picked for the owner's interests, one article from the
   reading list, and the top headlines from the chosen publishers.
8. **Encouragement:** one line, grounded in real numbers ("12 days of meditation, longest yet").
9. **Suggestion of the week:** a book, podcast or audiobook, with why it was picked.
10. **This week in numbers:** tasks done, minutes meditated, km run, articles and papers read.

In the evening the order shifts: reminders for gratitude and journal first, the day's numbers next.

## The pieces

### Habits and routines (the core everything else counts on)
- A habit has a name, a cadence (daily, or weekly with a target such as 3 runs or 20 km), a
  routine (morning, evening or any time) and a source: logged by hand, or filled in
  automatically by the meditation timer, a gratitude or journal entry, Strava, or reading.
- Built-in habits: Meditate, Gratitude, Journal, Run, Read. The owner can add their own
  (stretch, no phone after 22:00, …) and tick them on Today.
- Streaks: current, longest, and "days this month", counted in the owner's own time zone.
  One missed day can be marked as a rest day without breaking the streak (optional, off by default).
- **Data:** `habits`, and `habit_logs` (habit, local date, value such as minutes or km,
  source, link to the session or entry). The streak and totals logic lives in `packages/core`,
  pure and heavily tested, so the dashboard, Numbers and reminders all agree.

### Meditate
- Timer with presets (5, 10, 20 min, custom), an optional warm-up, interval bells, and start and
  end bells made with Web Audio (no sound files). The screen stays awake while it runs.
- Each session is saved with its length; the Meditate tab shows a calendar of minutes per day,
  the streak, and totals per week and month. Sessions from another app can be added by hand.
- Limit on the web: a phone may pause the timer when the screen locks. The timer counts from
  the start time, so the logged length stays right, but the end bell can be late. The iPhone
  app (N2) fixes this with a local notification.

### Gratitude
- A quick "three good things" card: three short lines, done. Counts toward the gratitude streak.
- Past entries can be read back by week; one random old entry now and then on Today.

### Journal
- Forms: Diary, Affirmations, Short story, Free write. (A brain dump stays the dump box: it gets
  sorted into tasks; a journal entry does not.)
- An optional prompt of the day; word count; a streak.
- **Private by default:** journal and gratitude entries are never sent to the AI sorter or any
  outside service. A "sort this into tasks" button on an entry sends that one entry, only when tapped.

### Quotes
- A new item kind, `quote` (text, author, source, link). Paste one into the Quotes page, or into
  the dump box: the sorter recognises a quote and files it.
- Quote of the day: chosen from the owner's quotes, least recently shown first, favourites more
  often. The same quote shows on every device that day.

### Reading list (exists), News and Papers
- **News:** the owner picks publishers; Kuteos reads their RSS feeds on the server a few times a
  day and shows the headlines. A headline can be saved to the reading list in one tap.
- **Papers:** the owner lists research interests (keywords, a few papers they like, optionally
  their ORCID). Each morning Kuteos searches OpenAlex and arXiv (free, no key) for recent
  papers, ranks them by similarity to the interests with the free embedding model Kuteos already
  uses, and picks one, preferring open access. Save, skip or "more like this" teaches the ranking.
- **Article of the day:** one item from the owner's own reading list: the oldest unread one, or
  one related to what they've been working on.

### Shelf: books, podcasts, audiobooks
- A new kind, `book` (type book, podcast, audiobook; author; status want, reading, done).
- One suggestion a week, by the AI from the owner's interests, quotes and finished reads, checked
  against Open Library or the Apple Podcasts directory (free) so every suggestion is a real title
  with a link. Never invented.

### Rain and weather
- A tile on Today: will it rain in the next two hours? A bar for every five minutes against light,
  moderate and heavy lines, and one plain sentence: "Dry until 17:30", "Light rain from 16:25 for
  20 minutes". Beside it the temperature and the wind (Beaufort). Tap it for the full two hours and
  the next 24, hour by hour.
- Where: the device's location when the owner allows it, or a place picked by name; kept on that
  device, not on the server.
- Data, free and without a key: Buienradar's five-minute radar forecast for the Netherlands and
  Belgium (credited as its terms ask), and Open-Meteo elsewhere and for temperature, wind and the
  24-hour view. Fetched through an Edge Function, which also caches.
- Later: a "good window for a run" hint beside the Run habit, and a rain warning as a notification (W1).

### Encouragement
- One line a day, made from the owner's real numbers and their own quotes. Plain and specific,
  never generic praise. Templates first; the AI only rewrites the wording if the owner wants.

### Running, from Strava
- Connect with Strava (OAuth). Kuteos reads runs: date, distance, time, elevation. Weekly streak:
  weeks in a row with at least one run (or a weekly km target). Kilometres this week on Today,
  weekly and monthly charts in Numbers.
- Strava's terms require the "Connect with Strava" button and "Powered by Strava" mark. The
  access tokens stay on the server, never in the browser.

### Numbers
- One chart per habit and area: minutes meditated, km run, gratitude and journal days, tasks
  done, articles and papers read, quotes saved; ranges 7 days, 30 days, 12 months; plain SVG.
- CSV export of every log, for the owner's own analysis.
- A Sunday weekly review: the week's numbers and a short journal prompt.

### Reminders
- First in the app: the reminder strip on Today.
- Later as notifications: a morning nudge at the owner's chosen time (web push on an installed
  iPhone home-screen app and desktop browsers; native notifications in the desktop app).

## Settings this needs
A `profiles` table, one row per user: time zone, morning and evening times, research interests,
chosen news feeds, Strava connection state, notification choices. A Settings screen behind the
account button.

## Order of work
Each step ends with something usable, and the design runs one step ahead of the build.

1. **Finish the restyle** (D4, Gemini), and the open small chunks (P9, P11).
2. **Groundwork:** settings (`profiles`), habits and streak logic, the five-tab layout with a
   first Today. Gemini designs Today, Practice and Numbers in Warm Rooms meanwhile (D5).
3. **Practice:** Meditate, Gratitude, Journal, routines and the reminder strip.
4. **Inspiration:** Quotes and quote of the day, the morning picks, Papers, News.
5. **Shelf and encouragement.**
6. **Strava.**
7. **Numbers** and the weekly review.
8. **Notifications.**

The switch-over (S1) can happen any time after step 2; the iPhone app (N2) any time the Mac is
free. The queue in [NIGHTLY.md](NIGHTLY.md) holds the chunks.

## What the owner provides
- **Research interests:** keywords and a few papers you like (or your ORCID). Needed for Papers.
- **News publishers:** which ones. Most have RSS; for the few that don't, Kuteos says so.
- **Strava:** create a free API application at strava.com/settings/api when we reach that step;
  its client id and secret go into Supabase secrets.
- **Notifications:** allow them on each device when we reach that step.

## Costs
Nothing new to pay for. OpenAlex, arXiv, RSS, Open Library, the Apple Podcasts directory and the
Strava API are free; ranking uses the free embedding model already in Supabase; the weekly
suggestion and optional encouragement wording use Gemini Flash under the existing cap (a few cents
a month). Supabase's free plan covers the scheduled jobs.
