;(() => {
  const s = window.screen
  const short = Math.min((s && s.width) || 0, (s && s.height) || 0)
  const fine = typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  if (!(short > 0 && short <= 500 && (navigator.maxTouchPoints || 0) > 0 && !fine)) return
  const rawPath = (location.hash || '').replace(/^#/, '').split('?')[0]
  const path = (rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath) || '/'
  if (!(path === '/' || path === '/contact-detail' || path.charAt(0) !== '/')) return
  const meta = document.querySelector('meta[name="viewport"]')
  if (meta) meta.setAttribute('content', 'width=1440, viewport-fit=cover')
})()
