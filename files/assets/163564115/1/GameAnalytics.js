// GameAnalytics → 创游 Builda 事件适配层
// 第三方统计接口保留同名，但全部走平台 trackEvent/logEvent，不再向 GameAnalytics 发任何请求。
(function () {
  if (window.GameAnalytics) return;
  var B = window.Builda || null;

  function send(name, attrs, level, msg) {
    try {
      if (!B) return;
      if (B.trackEvent) B.trackEvent(name, attrs || {});
      if (msg && B.logEvent) B.logEvent(name, msg, attrs || {}, level || 'info');
    } catch (e) {}
  }
  function cb(c) { if (typeof c === 'function') { try { c({}); } catch (e) {} } }
  function flat() {
    var out = {};
    for (var i = 0; i < arguments.length; i++) {
      var o = arguments[i];
      if (o && typeof o === 'object') for (var k in o) if (o[k] != null && typeof o[k] !== 'object') out[k] = o[k];
    }
    return out;
  }

  window.GameAnalytics = {
    isInitialized: true,
    initialize: function (a, b, c) { send('ga.init', {}, 'info'); cb(c || b); },

    addAdEvent: function (a, b, c) { send('ad.' + String(a || 'event'), flat(b, c)); },
    addDesignEvent: function (a, b, c) { send('design.' + String(a || 'event'), flat(c, b)); },
    addBusinessEvent: function (a) { send('business.event', flat(a)); },
    addErrorEvent: function (a, b, c) { send('error.' + String(a || 'severe'), flat(b, c), 'error', 'game error: ' + String(b || '')); },
    addProgressionEvent: function (a, b, c, d, e) { send('progress.' + String(a || 'event'), flat({ p1: b, p2: c, p3: d }, e)); },
    addResourceEvent: function (a, b, c, d) { send('resource.' + String(a || 'event'), flat(b, d)); },

    setEnabledEventSubmission: function () {},
    setCustomDimension01: function () {},
    setCustomDimension02: function () {},
    setCustomDimension03: function () {},
    setBuild: function () {}
  };
})();
