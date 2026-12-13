// Builda 平台接入层：只做运行时握手，画布保持全屏（不做安全区内缩，避免黑边）
(function () {
  var B = window.Builda || null;

  // 1) 第一件事：告诉宿主游戏已启动（30 秒看门狗）
  try { if (B && B.runtime && B.runtime.ready) B.runtime.ready(); } catch (e) {}
  window.__buildaReady = true;

  // 2) 画布铺满视口：安全区/胶囊交给平台浮层自己盖在上面，游戏画面不缩
  //    注意：本脚本在 <head> 里执行，此时 document.body 可能还不存在，必须判空
  function fullBleed() {
    var html = document.documentElement;
    if (html && html.style) {
      html.style.margin = '0';
      html.style.padding = '0';
      html.style.height = '100%';
      html.style.overflow = 'hidden';
      html.style.background = '#000';
    }
    var body = document.body;
    if (body && body.style) {
      body.style.margin = '0';
      body.style.padding = '0';
      body.style.height = '100%';
      body.style.overflow = 'hidden';
      body.style.background = '#000';
    }

    var canvas = document.getElementById('application-canvas') || document.querySelector('canvas');
    if (!canvas || !canvas.style) return;
    canvas.style.setProperty('position', 'fixed', 'important');
    canvas.style.setProperty('left', '0', 'important');
    canvas.style.setProperty('top', '0', 'important');
    canvas.style.setProperty('width', '100vw', 'important');
    canvas.style.setProperty('height', '100vh', 'important');
    canvas.style.setProperty('max-width', 'none', 'important');
    canvas.style.setProperty('max-height', 'none', 'important');
    canvas.style.setProperty('margin', '0', 'important');
    canvas.style.setProperty('transform', 'none', 'important');
  }

  // body 还没解析出来时轮询等一下再排版，最多等 5 秒
  function whenBodyReady(fn) {
    if (document.body) { fn(); return; }
    var tries = 0;
    var iv = setInterval(function () {
      if (document.body || ++tries > 100) { clearInterval(iv); fn(); }
    }, 50);
  }

  whenBodyReady(fullBleed);
  window.addEventListener('resize', fullBleed);
  window.addEventListener('orientationchange', function () { setTimeout(fullBleed, 120); });
  document.addEventListener('DOMContentLoaded', fullBleed);
  window.addEventListener('load', fullBleed);
  // 引擎启动后还会改一次样式，隔一会儿再钉一次
  setTimeout(fullBleed, 400);
  setTimeout(fullBleed, 1500);

  window.BuildaBoot = { layout: fullBleed };
})();
