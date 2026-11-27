// Runs before the app bundle: applies the last known theme so the splash screen and
// first paint never flash the wrong colours. External file because the CSP forbids
// inline scripts.
;(function () {
  try {
    var theme = localStorage.getItem('fileforge.theme') || 'dark'
    var material = localStorage.getItem('fileforge.material') || 'solid'
    if (theme === 'system') {
      theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    }
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.setAttribute('data-material', material)
  } catch (e) {
    /* storage unavailable: keep defaults */
  }
})()
