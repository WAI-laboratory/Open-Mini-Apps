// Search and category filter for /mini-apps/. Every app is in the HTML; this only hides cards.
// The optional discovery rows above the grid come from /api/mini-apps/v1/discover.
(function () {
  var input = document.getElementById('q');
  var cards = Array.prototype.slice.call(document.querySelectorAll('#apps .card'));
  var chips = Array.prototype.slice.call(document.querySelectorAll('.chip'));
  var empty = document.getElementById('empty');
  var discover = document.getElementById('discover');
  var sections = Array.prototype.slice.call(document.querySelectorAll('[data-discover-section]'));
  var cardsById = {};
  var category = '';
  var hasDiscover = false;
  var rendered = false;

  cards.forEach(function (card) {
    var id = card.getAttribute('data-miniapp-id');
    if (id) cardsById[id] = card;
  });

  function filtering() {
    return Boolean(category) || Boolean(input.value.trim());
  }

  function apply() {
    var words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    cards.forEach(function (card) {
      var text = card.getAttribute('data-search') || '';
      var ok = (!category || card.getAttribute('data-category') === category) && words.every(function (w) { return text.indexOf(w) !== -1; });
      card.hidden = !ok;
      if (ok) shown += 1;
    });
    empty.hidden = shown !== 0;
    if (discover) discover.hidden = !hasDiscover || filtering();
  }

  function renderDiscover(data) {
    if (!discover || rendered) return;
    rendered = true;
    var shown = 0;
    ((data && data.sections) || []).forEach(function (section) {
      if (!section || typeof section.id !== 'string') return;
      var target = null;
      sections.forEach(function (candidate) {
        if (candidate.getAttribute('data-discover-section') === section.id) target = candidate;
      });
      var row = target && target.querySelector('.discover-row');
      if (!target || !row) return;
      var seen = {};
      (section.apps || []).forEach(function (app) {
        if (!app || typeof app.id !== 'string' || seen[app.id] || !cardsById[app.id]) return;
        seen[app.id] = true;
        var card = cardsById[app.id].cloneNode(true);
        card.hidden = false;
        card.setAttribute('data-miniapp-section', section.id);
        row.appendChild(card);
      });
      if (row.children.length) {
        target.hidden = false;
        shown += 1;
      }
    });
    hasDiscover = shown > 0;
    discover.hidden = !hasDiscover || filtering();
  }

  input.addEventListener('input', apply);
  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      category = chip.getAttribute('data-filter') || '';
      chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
      apply();
    });
  });
  apply();

  if (discover) {
    fetch('/api/mini-apps/v1/discover', {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
    })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (data) { if (data) renderDiscover(data); })
      .catch(function () {});
  }
})();
