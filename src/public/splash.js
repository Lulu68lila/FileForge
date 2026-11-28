// Startup screen controlled by the main process via window.fileforgeSplash.set(...).
;(function () {
  var params = new URLSearchParams(location.search)
  var version = params.get('v')
  if (version) document.getElementById('version').textContent = 'Version ' + version
  window.fileforgeSplash = {
    set: function (status, progress) {
      document.getElementById('status').textContent = status
      var fill = document.getElementById('fill')
      if (typeof progress === 'number') {
        fill.classList.remove('indeterminate')
        fill.style.transform = 'scaleX(' + Math.max(0.02, Math.min(1, progress)) + ')'
      } else {
        fill.classList.add('indeterminate')
        fill.style.transform = ''
      }
    }
  }
})()
