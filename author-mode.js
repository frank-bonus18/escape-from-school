// 作者模式（自由飞行摄像机 + 穿墙）—— 仅作者使用的隐藏功能
// 开启：① 屏幕左上角 2.5 秒内连点 5 下  ② 桌面 Ctrl+Shift+F  ③ 链接加 ?author=1
// 飞行中：左摇杆 / WASD 平移，右侧 ↑↓ 升降，屏幕拖动转视角，Shift/Ctrl 加速
// 关闭后摄像机自动挂回角色，正常跟随。
(function () {
  if (window.__AuthorMode) return;
  var AM = { on: false, speed: 16, boost: 3.5, ticks: 0 };
  window.__AuthorMode = AM;

  // ---------- 提示条 ----------
  var tip = null;
  function toast(msg) {
    if (!document.body) return;
    if (!tip) {
      tip = document.createElement('div');
      tip.style.cssText = 'position:fixed;left:50%;top:12%;transform:translateX(-50%);z-index:99999;' +
        'background:rgba(15,15,20,.86);color:#fff;font:600 14px/1.4 system-ui,-apple-system,"PingFang SC",sans-serif;' +
        'padding:9px 16px;border-radius:999px;pointer-events:none;transition:opacity .25s;white-space:nowrap;' +
        'box-shadow:0 6px 20px rgba(0,0,0,.45)';
      document.body.appendChild(tip);
    }
    tip.textContent = msg;
    tip.style.opacity = '1';
    clearTimeout(tip._t);
    tip._t = setTimeout(function () { tip.style.opacity = '0'; }, 2000);
  }

  // ---------- 触控 UI：左摇杆 + 升降 ----------
  var pad = null, padKnob = null, padVec = { x: 0, y: 0 }, padId = null, mask = null;
  var btnUp = null, btnDown = null, upHeld = false, downHeld = false;

  function buildUI() {
    if (pad) return;
    pad = document.createElement('div');
    pad.id = 'author-fly-pad';
    pad.style.cssText = 'position:fixed;left:18px;bottom:96px;width:128px;height:128px;border-radius:50%;' +
      'background:rgba(20,20,28,.4);border:2px solid rgba(255,255,255,.28);z-index:99998;touch-action:none;' +
      'display:none;align-items:center;justify-content:center';
    padKnob = document.createElement('div');
    padKnob.style.cssText = 'width:52px;height:52px;border-radius:50%;background:rgba(255,255,255,.7);' +
      'box-shadow:0 3px 10px rgba(0,0,0,.4);pointer-events:none';
    pad.appendChild(padKnob);

    function mk(label, bottom) {
      var b = document.createElement('div');
      b.textContent = label;
      b.style.cssText = 'position:fixed;right:22px;bottom:' + bottom + 'px;width:58px;height:58px;border-radius:50%;' +
        'background:rgba(20,20,28,.45);border:2px solid rgba(255,255,255,.3);color:#fff;z-index:99998;' +
        'display:none;align-items:center;justify-content:center;font:700 22px/1 system-ui;touch-action:none';
      return b;
    }
    btnUp = mk('↑', 166);
    btnDown = mk('↓', 98);
    mask = document.createElement('div');
    mask.id = 'author-look-mask';
    mask.style.cssText = 'position:fixed;inset:0;z-index:99990;background:transparent;touch-action:none;display:none';
    document.body.appendChild(mask);
    bindLook(mask);
    document.body.appendChild(pad);
    document.body.appendChild(btnUp);
    document.body.appendChild(btnDown);

    function knobAt(t) {
      var r = pad.getBoundingClientRect();
      var dx = (t.clientX - (r.left + r.width / 2)) / (r.width / 2);
      var dy = (t.clientY - (r.top + r.height / 2)) / (r.height / 2);
      var len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      padVec.x = dx; padVec.y = dy;
      padKnob.style.transform = 'translate(' + (dx * 34) + 'px,' + (dy * 34) + 'px)';
    }
    pad.addEventListener('pointerdown', function (e) {
      padId = e.pointerId;
      try { pad.setPointerCapture(padId); } catch (err) {}
      knobAt(e); e.preventDefault();
    });
    pad.addEventListener('pointermove', function (e) { if (padId === e.pointerId) { knobAt(e); e.preventDefault(); } });
    function padEnd(e) { if (padId !== e.pointerId) return; padId = null; padVec.x = 0; padVec.y = 0; padKnob.style.transform = 'translate(0,0)'; }
    pad.addEventListener('pointerup', padEnd);
    pad.addEventListener('pointercancel', padEnd);

    function hold(el, set) {
      el.addEventListener('pointerdown', function (e) { set(true); e.preventDefault(); });
      el.addEventListener('pointerup', function () { set(false); });
      el.addEventListener('pointercancel', function () { set(false); });
      el.addEventListener('pointerleave', function () { set(false); });
    }
    hold(btnUp, function (v) { upHeld = v; });
    hold(btnDown, function (v) { downHeld = v; });
  }

  function showUI(v) {
    buildUI();
    var d = v ? 'flex' : 'none';
    pad.style.display = d; btnUp.style.display = d; btnDown.style.display = d;
    mask.style.display = v ? 'block' : 'none';
    if (!v) { padVec.x = 0; padVec.y = 0; upHeld = downHeld = false; }
  }

  // ---------- 拖动转视角（touch + mouse，避开 canvas 的 pointer 捕获） ----------
  var drag = { on: false, x0: 0, y0: 0, yaw0: 0, pitch0: 0 };

  function inUI(el) {
    if (!el) return false;
    if (pad && pad.contains(el)) return true;
    if ((btnUp && btnUp.contains(el)) || (btnDown && btnDown.contains(el))) return true;
    return false;
  }
  function dragStart(x, y) {
    if (!AM.on) return;
    drag.on = true;
    drag.x0 = x; drag.y0 = y;
    drag.yaw0 = AM.yaw || 0; drag.pitch0 = AM.pitch || 0;
  }
  function dragMove(x, y) {
    if (!AM.on || !drag.on) return;
    var dx = x - drag.x0, dy = y - drag.y0;
    AM.lastDrag = [Math.round(dx), Math.round(dy)];
    AM.yaw = drag.yaw0 - dx * 0.22;
    AM.pitch = Math.max(-89, Math.min(89, drag.pitch0 - dy * 0.22));
  }
  function dragEnd() { drag.on = false; }

  // 全部挂在飞行遮罩上：不会被游戏 canvas 的 pointer 捕获吃掉事件
  function bindLook(el) {
    el.addEventListener('touchstart', function (e) {
      if (!e.touches.length) return;
      dragStart(e.touches[0].clientX, e.touches[0].clientY);
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchmove', function (e) {
      if (!e.touches.length) return;
      dragMove(e.touches[0].clientX, e.touches[0].clientY);
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchend', dragEnd);
    el.addEventListener('touchcancel', dragEnd);

    el.addEventListener('mousedown', function (e) { dragStart(e.clientX, e.clientY); });
    el.addEventListener('mousemove', function (e) { dragMove(e.clientX, e.clientY); });
    el.addEventListener('mouseup', dragEnd);
    el.addEventListener('mouseleave', dragEnd);
  }

  // ---------- 实体 ----------
  function app() { return window.pc && pc.app; }
  function camera() { var a = app(); return a && a.root ? a.root.findByName('Camera') : null; }

  var saved = null, hooked = false, fwd = null, right = null;

  // PlayCanvas 的 update 事件每帧触发（用引擎时钟，不依赖 requestAnimationFrame 是否被浏览器节流）
  function hook() {
    var a = app();
    if (!a || hooked) return;
    hooked = true;
    a.on('update', function (dt) {
      try { step(dt || a.deltaTime || 0.016); }
      catch (e) { AM.lastErr = String(e && e.message || e) + ' @ ' + (e && e.stack ? e.stack.split('\n')[1] : ''); }
    });
  }

  function playerCtrls(pl) {
    var out = [];
    if (!pl || !pl.script) return out;
    for (var k in pl.script) {
      if (/playercontroller/i.test(k) && pl.script[k]) out.push(pl.script[k]);
    }
    return out;
  }

  function body() {
    var a = app(); if (!a || !a.root) return null;
    var p = a.root.findByName('Player');
    return (p && p.rigidbody) ? p : null;
  }

  function step(dtIn) {
    AM.ticks++;
    if (!AM.on) return;
    // 回到主菜单就自动退出作者模式，免得遮罩挡住菜单点击
    if (AM.ticks % 30 === 0) {
      var a = app();
      if (a && a.root && a.root.findByName('MainMenuManager')) { disable(); return; }
    }
    var cam = camera();
    AM.dbg = { cam: cam ? cam.name : null, root: !!app(), hooked: hooked };
    if (!cam) return;
    var dt = Math.min(0.05, dtIn || 0.016);

    var ix = padVec.x, iz = -padVec.y, iy = 0;
    // 直接用键码，避免不同 PlayCanvas 版本 KEY_* 常量缺失导致 isPressed 抛错
    var kb = pc.app.keyboard, boost = false;
    if (kb) {
      if (kb.isPressed(87) || kb.isPressed(38)) iz += 1;   // W / ↑
      if (kb.isPressed(83) || kb.isPressed(40)) iz -= 1;   // S / ↓
      if (kb.isPressed(68) || kb.isPressed(39)) ix += 1;   // D / →
      if (kb.isPressed(65) || kb.isPressed(37)) ix -= 1;   // A / ←
      if (kb.isPressed(32)) iy += 1;                        // 空格
      if (kb.isPressed(67)) iy -= 1;                        // C 下降
      boost = kb.isPressed(16) || kb.isPressed(17);         // Shift / Ctrl
    }
    if (upHeld) iy += 1;
    if (downHeld) iy -= 1;
    AM.lastInput = [ix, iz, iy];

    var sp = AM.speed * (boost ? AM.boost : 1);
    var yaw = AM.yaw || 0, pitch = AM.pitch || 0;
    var cp = Math.cos(pitch * Math.PI / 180), spy = Math.sin(pitch * Math.PI / 180);
    var cy = Math.cos(yaw * Math.PI / 180), sy = Math.sin(yaw * Math.PI / 180);
    if (!fwd) { fwd = new pc.Vec3(); right = new pc.Vec3(); }
    fwd.set(-sy * cp, spy, -cy * cp);
    right.set(cy, 0, -sy);

    // 移动的是「人物本体」（穿墙），相机跟到身后
    var pl = body();
    var base = pl ? pl.getPosition() : cam.getPosition();
    var nx = base.x + (fwd.x * iz + right.x * ix) * sp * dt;
    var ny = base.y + (fwd.y * iz + iy) * sp * dt;
    var nz = base.z + (fwd.z * iz + right.z * ix) * sp * dt;
    if (pl) {
      if (!AM._v) AM._v = new pc.Vec3();
      AM._v.set(nx, ny, nz);
      try { pl.rigidbody.teleport(AM._v); } catch (e) { pl.setPosition(nx, ny, nz); }
      AM.lastPos = [nx, ny, nz];
    }

    // 相机：人物身后 6 米、上方 1.6 米，沿视线方向
    var d = 6.2, hgt = 1.6;
    var cx = nx - fwd.x * d, cy = ny - fwd.y * d + hgt, cz = nz - fwd.z * d;
    cam.setPosition(cx, cy, cz);
    cam.setEulerAngles(pitch, yaw, 0);
  }

  // ---------- 开关 ----------
  function enable() {
    var cam = camera();
    if (!cam) { toast('作者模式：先进关卡再开'); return; }
    if (AM.on) return;
    var pl = body();
    saved = {
      lpos: cam.getLocalPosition().clone(),
      lrot: cam.getLocalEulerAngles().clone(),
      player: pl,
      rbType: pl && pl.rigidbody ? pl.rigidbody.type : null
    };
    if (pl && pl.rigidbody) pl.rigidbody.type = 'kinematic';
    var ctl = playerCtrls(pl);
    for (var ci = 0; ci < ctl.length; ci++) ctl[ci].enabled = false;
    // 只停掉相机跟随脚本，不改父子关系（改父子会被关卡逻辑回收实体）
    var cc = cam.script && cam.script.cameraController;
    var mc = cam.script && cam.script.mobileCameraController;
    if (cc) cc.enabled = false;
    if (mc) mc.enabled = false;
    var e = cam.getEulerAngles();
    AM.pitch = e.x; AM.yaw = e.y;
    AM.on = true;
    showUI(true);
    hook();
    toast('作者模式 ON · 本体飞行 / 穿墙');
  }

  function disable() {
    if (!AM.on) return;
    var cam = camera();
    AM.on = false;
    showUI(false);
    if (saved && saved.player && saved.player.rigidbody) {
      saved.player.rigidbody.type = saved.rbType || 'dynamic';
      var ctl2 = playerCtrls(saved.player);
      for (var cj = 0; cj < ctl2.length; cj++) ctl2[cj].enabled = true;
    }
    if (cam && saved) {
      cam.setLocalPosition(saved.lpos);
      cam.setLocalEulerAngles(saved.lrot);
      var cc = cam.script && cam.script.cameraController;
      var mc = cam.script && cam.script.mobileCameraController;
      if (cc) cc.enabled = true;
      if (mc) mc.enabled = true;
    }
    saved = null;
    toast('作者模式 OFF · 已恢复');
  }

  function toggle() { AM.on ? disable() : enable(); }

  // ---------- 隐藏手势 / 快捷键 ----------
  var taps = [], zone = 72;
  window.addEventListener('pointerdown', function (e) {
    if (e.clientX > zone || e.clientY > zone) return;
    var t = Date.now();
    taps = taps.filter(function (x) { return t - x < 2500; });
    taps.push(t);
    if (taps.length >= 5) { taps = []; toggle(); }
  }, true);
  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey && e.shiftKey && (e.key === 'F' || e.key === 'f')) { e.preventDefault(); toggle(); }
  });

  function qs(n) { var m = new RegExp('[?&]' + n + '=([^&]*)').exec(location.search); return m ? decodeURIComponent(m[1]) : null; }
  if (qs('author') === '1') {
    var tries = 0;
    var iv = setInterval(function () {
      if (++tries > 120) { clearInterval(iv); return; }
      var a = app();
      if (a && a.root && body() && !a.root.findByName('MainMenuManager')) { clearInterval(iv); enable(); }
    }, 800);
  }

  AM.enable = enable; AM.disable = disable; AM.toggle = toggle;
})();
