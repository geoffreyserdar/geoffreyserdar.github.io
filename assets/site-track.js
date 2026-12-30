/* Shared tracking: Google Ads form conversion, GA4 tel/sms taps, UTM + gclid persistence. */
(function () {
  var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'msclkid'];
  var STORE_KEY = 'gs_attrib_v1';
  var CONV_SEND_TO = 'AW-17849235035/jRxICLmDpr0cENvslr9C';
  var GA4_ID = 'G-250YS9FRRM';
  var TTL_MS = 30 * 24 * 60 * 60 * 1000;

  function readStore() {
    try {
      var ss = sessionStorage.getItem(STORE_KEY);
      if (ss) return JSON.parse(ss) || {};
    } catch (_) {}
    try {
      var ls = localStorage.getItem(STORE_KEY);
      if (ls) {
        var obj = JSON.parse(ls);
        if (obj && (!obj._ts || Date.now() - obj._ts < TTL_MS)) return obj;
      }
    } catch (_) {}
    return {};
  }

  function writeStore(data) {
    data._ts = Date.now();
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (_) {}
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (_) {}
  }

  var attrib = readStore();
  try {
    var params = new URLSearchParams(window.location.search);
    var changed = false;
    KEYS.forEach(function (k) {
      var v = params.get(k);
      if (v) { attrib[k] = v; changed = true; }
    });
    if (!attrib.landing_page) { attrib.landing_page = window.location.pathname; changed = true; }
    if (!attrib.initial_referrer && document.referrer && document.referrer.indexOf(window.location.hostname) === -1) {
      attrib.initial_referrer = document.referrer;
      changed = true;
    }
    if (changed) writeStore(attrib);
  } catch (_) {}

  function populateForms() {
    var forms = document.querySelectorAll('form');
    forms.forEach(function (form) {
      KEYS.forEach(function (k) {
        if (!attrib[k]) return;
        var input = form.querySelector('input[name="' + k + '"]');
        if (!input) {
          input = document.createElement('input');
          input.type = 'hidden';
          input.name = k;
          form.appendChild(input);
        }
        if (!input.value) input.value = attrib[k];
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', populateForms);
  } else {
    populateForms();
  }
  document.addEventListener('submit', populateForms, true);

  var lastConvTs = 0;
  function wrapGtag() {
    if (typeof window.gtag !== 'function' || window.gtag.__gsWrapped) return;
    var orig = window.gtag;
    window.gtag = function () {
      try {
        if (arguments[0] === 'event' && arguments[1] === 'conversion' && arguments[2] && arguments[2].send_to === CONV_SEND_TO) {
          lastConvTs = Date.now();
        }
      } catch (_) {}
      return orig.apply(this, arguments);
    };
    window.gtag.__gsWrapped = true;
  }
  wrapGtag();

  function fireAdsConversion() {
    wrapGtag();
    if (Date.now() - lastConvTs < 5000) return;
    lastConvTs = Date.now();
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'conversion', { send_to: CONV_SEND_TO, value: 1.0, currency: 'USD' });
      }
    } catch (_) {}
  }

  if (typeof window.fetch === 'function' && !window.fetch.__gsTrackWrapped) {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var isFormspree = url.indexOf('formspree.io/f/mpqerwwk') !== -1;
      if (isFormspree && init && init.body) {
        try {
          if (typeof init.body === 'string' && init.body.trim().charAt(0) === '{') {
            var parsed = JSON.parse(init.body);
            KEYS.forEach(function (k) {
              if (attrib[k] && (!parsed[k] || parsed[k] === 'direct' || parsed[k] === 'none')) {
                parsed[k] = attrib[k];
              }
            });
            init = Object.assign({}, init, { body: JSON.stringify(parsed) });
          } else if (typeof FormData !== 'undefined' && init.body instanceof FormData) {
            KEYS.forEach(function (k) {
              if (attrib[k] && !init.body.get(k)) init.body.set(k, attrib[k]);
            });
          }
        } catch (_) {}
      }
      var p = origFetch(input, init);
      if (isFormspree) {
        p.then(function (res) {
          if (res && res.ok) {
            setTimeout(fireAdsConversion, 150);
          }
        }).catch(function () {});
      }
      return p;
    };
    window.fetch.__gsTrackWrapped = true;
  }

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = (a.getAttribute('href') || '').trim();
    var lower = href.toLowerCase();
    if (lower.indexOf('tel:') !== 0 && lower.indexOf('sms:') !== 0) return;
    var isTel = lower.indexOf('tel:') === 0;
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', isTel ? 'phone_tap' : 'sms_tap', {
          send_to: GA4_ID,
          link_url: href,
          link_text: (a.textContent || '').trim().slice(0, 80),
          page_path: window.location.pathname
        });
      }
    } catch (_) {}
  }, true);
})();

