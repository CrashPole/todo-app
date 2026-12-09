import { esc, safeUrl } from '../lib/html.js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../lib/supabase.js'
import { uid } from '../lib/ids.js'

// Feeds are fetched through a Supabase Edge Function; rss2json is the fallback.
const RSS_PROXY_URL = `${SUPABASE_URL}/functions/v1/rss-proxy`
const RSS2JSON_URL = 'https://api.rss2json.com/v1/api.json?rss_url='
const FETCH_TIMEOUT_MS = 10_000
const SOURCE_COLORS = ['#7F77DD', '#5BA4A4', '#E07B53', '#A3C26A', '#D97BB6', '#E8A838', '#6495C8']

const sourceColor = (i) => SOURCE_COLORS[i % SOURCE_COLORS.length]

function timeAgo(dateStr) {
  const date = new Date(dateStr)
  if (isNaN(date)) return ''
  const s = Math.floor((Date.now() - date) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

async function fetchFeed(source) {
  if (RSS_PROXY_URL) {
    try {
      return await fetchViaProxy(source)
    } catch (e) {
      console.warn('Edge function unavailable, falling back to rss2json:', e.message)
    }
  }
  return fetchViaRss2Json(source)
}

async function fetchViaProxy(source) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(`${RSS_PROXY_URL}?url=${encodeURIComponent(source.url)}`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    })
    if (!res.ok) throw Error(`Edge function returned ${res.status}`)
    const json = await res.json()
    if (!json.ok) throw Error(json.error || 'Edge function error')
    return json.items.map((item) => ({
      source: source.name || source.url,
      title: item.title || '',
      link: item.link || '',
      pubDate: item.pubDate || '',
      image: item.thumbnail || null,
    }))
  } finally {
    clearTimeout(timer)
  }
}

async function fetchViaRss2Json(source) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const json = await (await fetch(RSS2JSON_URL + encodeURIComponent(source.url), { signal: controller.signal })).json()
    if (json.status !== 'ok') throw Error(json.message || 'Feed returned an error')
    return json.items.slice(0, 20).map((item) => ({
      source: source.name || source.url,
      title: item.title || '',
      link: item.link || '',
      pubDate: item.pubDate || '',
      image: item.thumbnail || item.enclosure?.link || null,
    }))
  } finally {
    clearTimeout(timer)
  }
}

// News page: RSS sources on the left, merged article feed on the right.
export function renderNews(state, onChange) {
  const wrap = document.createElement('div')
  wrap.className = 'news-wrap'

  const aside = document.createElement('div')
  aside.className = 'news-aside'
  const asideHead = document.createElement('div')
  asideHead.className = 'news-aside-head'
  asideHead.innerHTML = '<span class="news-aside-title">Sources</span>'
  const refreshBtn = document.createElement('button')
  refreshBtn.className = 'news-refresh-btn'
  refreshBtn.title = 'Refresh feeds'
  refreshBtn.textContent = '↻'
  asideHead.appendChild(refreshBtn)

  const addForm = document.createElement('div')
  addForm.className = 'news-add-form'
  const urlInput = document.createElement('input')
  urlInput.className = 'news-input'
  urlInput.placeholder = 'RSS feed URL'
  urlInput.type = 'url'
  const nameInput = document.createElement('input')
  nameInput.className = 'news-input news-name-input'
  nameInput.placeholder = 'Name (optional)'
  const addBtn = document.createElement('button')
  addBtn.className = 'news-add-btn'
  addBtn.textContent = 'Add source'
  addForm.append(urlInput, nameInput, addBtn)

  const sourceList = document.createElement('div')
  sourceList.className = 'news-source-list'
  aside.append(asideHead, addForm, sourceList)

  const feedArea = document.createElement('div')
  feedArea.className = 'news-feed-area'
  const feedHead = document.createElement('div')
  feedHead.className = 'news-feed-head'
  const feedTitle = document.createElement('span')
  feedTitle.className = 'news-feed-title'
  feedTitle.textContent = 'Latest articles'
  const feedCount = document.createElement('span')
  feedCount.className = 'news-count'
  feedHead.append(feedTitle, feedCount)
  const articlesEl = document.createElement('div')
  articlesEl.className = 'news-articles'
  feedArea.append(feedHead, articlesEl)
  wrap.append(aside, feedArea)

  let articles = []

  function showStatus(html) {
    articlesEl.innerHTML = `<div class="news-status">${html}</div>`
  }

  function renderArticles() {
    articlesEl.innerHTML = ''
    feedCount.textContent = articles.length ? `${articles.length} articles` : ''
    if (!articles.length) {
      showStatus(state.newsSources.length ? 'No articles found. Try refreshing.' : 'Add an RSS feed to get started.')
      return
    }
    articles.forEach((article) => {
      const card = document.createElement('div')
      card.className = 'news-card'
      const srcIndex = state.newsSources.findIndex(
        (s) => (s.name || '') === article.source || s.url.includes(article.source),
      )
      const color = sourceColor(srcIndex >= 0 ? srcIndex : 0)

      if (article.image) {
        const imgWrap = document.createElement('div')
        imgWrap.className = 'news-card-img'
        const img = document.createElement('img')
        img.src = safeUrl(article.image)
        img.alt = ''
        img.onerror = () => imgWrap.remove()
        imgWrap.appendChild(img)
        card.appendChild(imgWrap)
      }

      const cardBody = document.createElement('div')
      cardBody.className = 'news-card-body'
      const meta = document.createElement('div')
      meta.className = 'news-card-meta'
      meta.innerHTML = `<span class="news-card-source" style="color:${color}">${esc(article.source)}</span>${
        article.pubDate ? `<span class="news-card-date">${timeAgo(article.pubDate)}</span>` : ''
      }`
      const link = document.createElement('a')
      link.className = 'news-card-title'
      link.href = safeUrl(article.link)
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.textContent = article.title

      const saveBtn = document.createElement('button')
      const isSaved = () => state.books?.some((b) => b.url === article.link)
      const refreshSaveBtn = () => {
        saveBtn.className = 'news-save-btn' + (isSaved() ? ' saved' : '')
        saveBtn.title = isSaved() ? 'Saved to Reading List' : 'Save to Reading List'
        saveBtn.textContent = isSaved() ? '🔖 Saved' : '🔖 Save'
      }
      refreshSaveBtn()
      saveBtn.addEventListener('click', () => {
        if (isSaved()) return
        state.books ||= []
        state.books.unshift({
          id: uid(),
          type: 'article',
          title: article.title,
          url: article.link,
          source: article.source,
          status: 'want',
          addedAt: new Date().toISOString(),
        })
        onChange(state)
        refreshSaveBtn()
      })
      cardBody.append(meta, link, saveBtn)
      card.appendChild(cardBody)
      articlesEl.appendChild(card)
    })
  }

  async function loadFeeds() {
    if (!state.newsSources.length) {
      articles = []
      renderArticles()
      return
    }
    showStatus('<span class="news-spinner"></span> Loading feeds…')
    let results
    try {
      results = await Promise.allSettled(state.newsSources.map(fetchFeed))
    } catch (e) {
      showStatus(`Failed to load feeds: ${esc(e.message)}`)
      return
    }
    articles = []
    const failures = []
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') articles.push(...result.value)
      else failures.push({ src: state.newsSources[i], reason: result.reason?.message || 'Unknown error' })
    })
    articles.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate))
    renderArticles()
    if (failures.length) {
      const note = document.createElement('div')
      note.className = 'news-error-note'
      note.textContent = `${failures.length} feed(s) failed to load:`
      failures.forEach((f) => {
        const detail = document.createElement('div')
        detail.className = 'news-error-detail'
        detail.textContent = `${f.src.name || f.src.url}: ${f.reason}`
        note.appendChild(detail)
      })
      articlesEl.insertBefore(note, articlesEl.firstChild)
    }
  }

  function renderSources() {
    sourceList.innerHTML = ''
    if (!state.newsSources.length) {
      const tip = document.createElement('p')
      tip.className = 'news-source-tip'
      tip.textContent = 'No sources yet. Add an RSS URL above.'
      sourceList.appendChild(tip)
      return
    }
    state.newsSources.forEach((source, i) => {
      const row = document.createElement('div')
      row.className = 'news-source-row'
      const dot = document.createElement('span')
      dot.className = 'news-source-dot'
      dot.style.background = sourceColor(i)
      const label = document.createElement('span')
      label.className = 'news-source-label'
      label.textContent = source.name || source.url
      const remove = document.createElement('button')
      remove.className = 'news-source-rm'
      remove.title = 'Remove'
      remove.textContent = '×'
      remove.addEventListener('click', () => {
        state.newsSources.splice(i, 1)
        onChange(state)
        renderSources()
        loadFeeds()
      })
      row.append(dot, label, remove)
      sourceList.appendChild(row)
    })
  }

  addBtn.addEventListener('click', () => {
    const url = urlInput.value.trim()
    const name = nameInput.value.trim()
    if (!url) return
    state.newsSources.push({ url, name })
    onChange(state)
    urlInput.value = ''
    nameInput.value = ''
    renderSources()
    loadFeeds()
  })
  urlInput.addEventListener('keydown', (e) => e.key === 'Enter' && addBtn.click())
  refreshBtn.addEventListener('click', loadFeeds)

  renderSources()
  loadFeeds()
  // Redraws its own parts; a full redraw would re-download every feed.
  wrap._updatesItself = true
  return wrap
}
