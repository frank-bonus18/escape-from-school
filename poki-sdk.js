// Poki SDK → 创游 Builda SDK 适配层
// 游戏代码里的 PokiSDK.* 调用全部转接到平台 SDK，不再访问任何第三方服务。
(function () {
  if (window.PokiSDK) return;
  var B = window.Builda || null;
  var cfg = { debug: false };
  // 广告总开关：先关掉（不看广告也直接给奖励），回头要接广告把它改成 true
  var ADS_ENABLED = false;

  function safe(fn, fallback) {
    try { return fn(); } catch (e) { return fallback; }
  }
  function lang() {
    var v = safe(function () { return B && B.runtime && B.runtime.language(); }, 'zh');
    return (v || 'zh').split('-')[0];
  }
  function track(name, attrs) {
    safe(function () { if (B && B.trackEvent) B.trackEvent(name, attrs || {}); });
  }
  function log(name, msg, attrs, level) {
    safe(function () { if (B && B.logEvent) B.logEvent(name, msg, attrs || {}, level || 'info'); });
  }

  window.PokiSDK = {
    init: function () { return Promise.resolve(); },
    initQC: function () { return Promise.resolve(); },
    setDebug: function (v) { cfg.debug = !!v; },
    getDebug: function () { return cfg.debug; },
    setVolume: function () {},
    _setConfig: function () {},

    gameLoadingFinished: function () { log('game.loaded', 'loading finished'); return Promise.resolve(); },
    gameplayStart: function () { },
    gameplayStop: function () { },

    // 插屏广告：ADS_ENABLED=false 时直接放行
    commercialBreak: function () {
      if (!ADS_ENABLED || !B || !B.ad || !B.ad.showRewardAd) return Promise.resolve();
      return B.ad.showCommercialBreak && B.ad.showCommercialBreak('poki_interstitial')
        ? B.ad.showCommercialBreak('poki_interstitial').catch(function () {})
        : Promise.resolve();
    },

    // 激励广告：ADS_ENABLED=false 时直接判定成功（奖励照给、不弹广告）
    rewardedBreak: function () {
      if (!ADS_ENABLED) { log('ad.rewarded_skipped', 'ads disabled, reward granted'); return Promise.resolve(true); }
      if (!B || !B.ad || !B.ad.showRewardAd) return Promise.resolve(false);
      return B.ad.showRewardAd('poki_rewarded', { timeoutMs: 120000 })
        .then(function (r) { return !!(r && r.ok && r.data && (r.data.rewarded !== false)); })
        .catch(function () { return false; });
    },

    // 身份：平台账号
    login: function () {
      if (!B || !B.whoami) return Promise.resolve(null);
      return B.whoami().then(function (r) {
        if (!r || !r.ok) return null;
        var d = r.data || {};
        return { username: d.name || d.userName || '', id: d.id || '', avatar: d.avatar || '' };
      }).catch(function () { return null; });
    },
    getUser: function () { return window.PokiSDK.login(); },
    isUserAccountAvailable: function () { return !!(B && B.whoami); },

    // 外部链接：平台内禁止跳外链
    openExternalLink: function () { log('game.blocked_external_link', 'external link blocked', {}, 'warn'); return Promise.resolve(); },

    shareableURL: function () { return function () { return location.href; }; },
    getURLParam: function (k) {
      try { return new URLSearchParams(location.search).get(k); } catch (e) { return null; }
    },
    getLanguage: function () { return lang(); }
  };
})();
