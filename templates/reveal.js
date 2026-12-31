// The JavaScript on the visitor-facing site (8.5): enhancements, and the page
// works without any of them. Without it, every section is visible (the `js` class
// is what hides them in the first place) and Load more is a plain link.
(function () {
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !('IntersectionObserver' in window)) return;
  var targets = document.querySelectorAll('.reveal');
  if (!targets.length) return;
  document.documentElement.className += ' js';
  var io = new IntersectionObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      if (!entries[i].isIntersecting) continue;
      entries[i].target.classList.add('is-visible');
      io.unobserve(entries[i].target);
    }
  }, { rootMargin: '0px 0px -10% 0px' });
  for (var i = 0; i < targets.length; i++) io.observe(targets[i]);
  // Nothing stays hidden because of us. If the observer never fires — a headless
  // renderer, a page that is never scrolled — everything shows anyway.
  setTimeout(function () {
    document.documentElement.className = document.documentElement.className.replace(' js', '');
  }, 2000);
})();

// Load more (9.2): fetch the next listing page and append its cards in place.
// The address is never changed, so a reload starts again at the first set. Any
// failure falls back to following the link, which is what it is underneath.
(function () {
  var link = document.querySelector('[data-load-more]');
  var grid = document.querySelector('.listing .grid');
  if (!link || !grid || !window.fetch || !window.DOMParser) return;
  var status = document.querySelector('[data-load-more-status]');
  link.addEventListener('click', function (e) {
    // A new tab or window is a request for the page itself: leave it a link.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (link.getAttribute('aria-busy') === 'true') return;
    link.setAttribute('aria-busy', 'true');
    fetch(link.href).then(function (res) {
      if (!res.ok) throw new Error(res.status);
      return res.text();
    }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var cards = doc.querySelectorAll('.listing .grid > *');
      var first = null;
      for (var i = 0; i < cards.length; i++) {
        var card = document.importNode(cards[i], true);
        var img = card.querySelector('[fetchpriority]');
        if (img) img.removeAttribute('fetchpriority');
        grid.appendChild(card);
        if (!first) first = card;
      }
      var next = doc.querySelector('[data-load-more]');
      if (next) {
        link.href = next.getAttribute('href');
        link.setAttribute('aria-label', next.getAttribute('aria-label'));
        link.querySelector('.load-more-count').textContent = next.querySelector('.load-more-count').textContent;
        link.removeAttribute('aria-busy');
      } else {
        link.parentNode.removeChild(link);
      }
      if (status) status.textContent = cards.length + (next ? ' more loaded.' : ' more loaded. That is everything.');
      // The reader carries on from the first new card, and the page stays put (L4).
      var target = first && first.querySelector('a');
      if (target) target.focus({ preventScroll: true });
    }).catch(function () { window.location.href = link.href; });
  });
})();

// The live 3D of the home banner (templates/3d/hero.js), fetched after the page has
// finished, and only when the visitor has not asked for less motion or less data.
// The photograph underneath is the banner until then, and without it.
(function () {
  var src = document.currentScript && document.currentScript.getAttribute('data-scene');
  if (!src || !document.querySelector('[data-model]') || !window.WebGL2RenderingContext) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (navigator.connection && navigator.connection.saveData) return;
  function get() { import(src).catch(function () {}); }
  window.addEventListener('load', function () {
    if (window.requestIdleCallback) requestIdleCallback(get, { timeout: 1500 }); else setTimeout(get, 300);
  });
})();
