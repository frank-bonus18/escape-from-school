// 存档层：window.BuildaStorage —— 供游戏脚本替换 localStorage 使用的平台存档接口
// 有平台 privateKV 时走云存档；没有时退化为浏览器本地存储（本地调试/离线包）。
(function () {
  window.BuildaStorage = window.BuildaStorage || (function () {
    var B = window.Builda || null;
    var kv = (B && B.privateKV) ? B.privateKV : null;
    var mem = {};
    var nativeLS = null;
    try { nativeLS = window.localStorage; } catch (e) {}

    var IDX = 'esc_idx', CHUNK = 'esc_c', MAX = 24000;
    var hydrated = false, dirty = false, timer = null;

    function b64e(s) { try { return btoa(unescape(encodeURIComponent(s))); } catch (e) { return ''; } }
    function b64d(s) { try { return decodeURIComponent(escape(atob(s))); } catch (e) { return ''; } }

    function hydrate() {
      if (!kv) { hydrated = true; return; }
      kv.get(IDX, { encoding: 'base64' }).then(function (r) {
        if (!r || !r.ok || !r.data) { hydrated = true; return; }
        var idx; try { idx = JSON.parse(b64d(r.data)); } catch (e) { hydrated = true; return; }
        var n = (idx && idx.n) | 0;
        if (!n) { hydrated = true; return; }
        var ks = []; for (var i = 0; i < n; i++) ks.push(CHUNK + i);
        return kv.getMany(ks, { encoding: 'base64' }).then(function (r2) {
          if (r2 && r2.ok && r2.data && r2.data.entries) {
            var buf = '';
            for (var j = 0; j < n; j++) { var v = r2.data.entries[CHUNK + j]; if (typeof v === 'string') buf += v; }
            if (buf) { try { var o = JSON.parse(b64d(buf)); for (var k in o) if (!(k in mem)) mem[k] = o[k]; } catch (e) {} }
          }
          hydrated = true;
        });
      }).catch(function () { hydrated = true; });
    }

    function flush() {
      if (!kv || !dirty || !hydrated) return;
      dirty = false;
      var clean = {}, json, i;
      for (i in mem) if (i.indexOf('builda:') !== 0) clean[i] = mem[i];
      json = b64e(JSON.stringify(clean));
      var chunks = [];
      for (i = 0; i < json.length; i += MAX) chunks.push(json.slice(i, i + MAX));
      if (chunks.length > 90) chunks = chunks.slice(0, 90);
      var e = {};
      for (i = 0; i < chunks.length; i++) e[CHUNK + i] = chunks[i];
      e[IDX] = b64e(JSON.stringify({ n: chunks.length }));
      kv.setMany(e, { encoding: 'base64' }).then(function (r) { if (!r || !r.ok) dirty = true; })
        .catch(function () { dirty = true; });
    }

    function mark() { dirty = true; if (timer) clearTimeout(timer); timer = setTimeout(flush, 900); }

    try {
      if (nativeLS) for (var i = 0; i < nativeLS.length; i++) {
        var k = nativeLS.key(i);
        if (k != null && k.indexOf('builda:') !== 0) mem[k] = nativeLS.getItem(k);
      }
    } catch (e) {}
    hydrate();

    try {
      if (B && B.events && B.events.on) {
        B.events.on('appVisibility', function (p) { if (!p || p.visible !== true) flush(); });
        B.events.on('pausePanel', function (p) { if (p && p.visible) flush(); });
      }
    } catch (e) {}
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });
    setInterval(function () { if (dirty && hydrated) flush(); }, 15000);

    return {
      getItem: function (k) { k = String(k); return (k in mem) ? mem[k] : null; },
      setItem: function (k, v) { k = String(k); mem[k] = String(v); try { nativeLS && nativeLS.setItem(k, mem[k]); } catch (e) {} mark(); },
      removeItem: function (k) { delete mem[String(k)]; try { nativeLS && nativeLS.removeItem(String(k)); } catch (e) {} mark(); },
      clear: function () { mem = {}; try { nativeLS && nativeLS.clear(); } catch (e) {} mark(); },
      key: function (i) { var ks = Object.keys(mem); return (i >= 0 && i < ks.length) ? ks[i] : null; },
      get length() { return Object.keys(mem).length; },
      flush: flush
    };
  })();
})();
