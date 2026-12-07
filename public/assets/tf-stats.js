/* Tradeframe — anonymous daily counters for the public pages.
 *
 * One Firestore REST `commit` per page view that adds +1 to a few counters on
 * today's document (tradeframeStats/YYYY-MM-DD, Europe/Paris day). No cookie,
 * no identifier, no SDK, no third party. The only browser storage is a date
 * flag ("already counted today" / "already counted this visit"). The rules in
 * firestore.rules only accept +1 steps on whitelisted fields. Never blocks the
 * page, never throws, and does nothing on localhost, file:// or for bots.
 */
(function () {
  'use strict';
  try {
    var h = location.hostname;
    if (location.protocol !== 'https:') return;
    if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || /\.localhost$/.test(h)) return;
    if (navigator.webdriver) return;
    if (/bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(navigator.userAgent)) return;
  } catch (e) { return; }

  var DB = 'projects/mon-trading-journal/databases/(default)/documents';
  var URL_COMMIT = 'https://firestore.googleapis.com/v1/' + DB + ':commit';

  function parisDay() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  }

  // True the first time today in this browser (flag "tf_st_<prefix><day>").
  function firstToday(prefix, day) {
    try {
      var key = 'tf_st_' + prefix + day;
      if (localStorage.getItem(key)) return false;
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && k.indexOf('tf_st_' + prefix) === 0 && k !== key) localStorage.removeItem(k);
      }
      localStorage.setItem(key, '1');
      return true;
    } catch (e) { return false; }
  }

  // True once per browser tab session.
  function firstThisVisit(key) {
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, '1');
      return true;
    } catch (e) { return false; }
  }

  function bump(fields) {
    try {
      var body = JSON.stringify({
        writes: [{
          transform: {
            document: DB + '/tradeframeStats/' + parisDay(),
            fieldTransforms: fields.map(function (f) {
              return { fieldPath: f, increment: { integerValue: '1' } };
            })
          }
        }]
      });
      // text/plain keeps it a "simple" request: no CORS preflight, works with keepalive.
      fetch(URL_COMMIT, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: body,
        keepalive: true,
        credentials: 'omit',
        referrerPolicy: 'no-referrer'
      }).catch(function () {});
    } catch (e) { /* old browser or no network: not counted */ }
  }

  function sourceField() {
    var utm = '';
    try { utm = (new URLSearchParams(location.search).get('utm_source') || '').toLowerCase(); } catch (e) {}
    var host = '';
    if (!utm) {
      try { host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch (e) {}
      if (!host) return 'refDirect';
      if (host === location.hostname || /(^|\.)(tradeframe|mon-trading-journal)\.(web\.app|firebaseapp\.com)$/.test(host)) return null;
    }
    var s = utm || host;
    if (/google|bing|duckduckgo|qwant|ecosia|yahoo|brave|startpage|yandex|perplexity|chatgpt|openai/.test(s)) return 'refSearch';
    if (/instagram|^ig$|facebook|^fb$|t\.co$|twitter|^x$|x\.com|reddit|youtube|youtu\.be|tiktok|linkedin|discord|telegram|whatsapp|threads/.test(s)) return 'refSocial';
    return 'refOther';
  }

  function run() {
    var day = parisDay();
    var fields = ['landingViews'];
    if (firstThisVisit('tf_st_visit')) {
      fields.push('landingVisits');
      var mobile = false;
      try { mobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768; } catch (e) {}
      fields.push(mobile ? 'landingMobile' : 'landingDesktop');
      var src = sourceField();
      if (src) fields.push(src);
    }
    if (firstToday('lv:', day)) fields.push('landingVisitors');
    bump(fields);

    // A click towards the app (sign up / open the journal) is counted once per visit.
    document.addEventListener('click', function (e) {
      try {
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        var href = a.getAttribute('href') || '';
        if (!/(^|\/)app(\.html)?([?#]|$)/.test(href)) return;
        if (firstThisVisit('tf_st_cta')) bump(['ctaApp']);
      } catch (err) {}
    }, { capture: true, passive: true });
  }

  function later() {
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1500);
  }
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
})();
