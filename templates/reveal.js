// The only JavaScript on the visitor-facing site (8.5). Without it, every section
// is visible: the `js` class is what hides them in the first place.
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
