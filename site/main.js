// Points the download buttons at the newest release. The HTML already links to a
// known-good version, so if GitHub's API is unreachable or rate-limited nothing breaks.
const REPO = 'Lulu68lila/FileForge'

function formatSize(bytes) {
  return `${Math.round(bytes / 1e6)} Mo`
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

function setText(selector, text) {
  for (const el of document.querySelectorAll(selector)) el.textContent = text
}

async function showLatestRelease() {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' }
  })
  if (!response.ok) return
  const release = await response.json()
  const installer = release.assets?.find((a) => /^FileForge-Setup-.+\.exe$/.test(a.name))
  if (!installer || !installer.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/`)) return

  const version = String(release.tag_name).replace(/^v/, '')
  for (const link of document.querySelectorAll('.js-download')) link.href = installer.browser_download_url
  setText('.js-version', `Version ${version}`)
  setText('.js-size', formatSize(installer.size))
  setText('.js-file', installer.name)
  if (release.published_at) setText('.js-date', formatDate(release.published_at))
}

showLatestRelease().catch(() => {})
