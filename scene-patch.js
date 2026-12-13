// 关卡微调补丁：按名字移除实体（作者指定删除的物件）
// 用法：把要删掉的实体名写进 REMOVE 列表；进关卡后自动清理。
(function () {
  var REMOVE = ['Gate_0'];   // 破墙关第一道闸门
  var done = {}, tries = 0;

  function sweep() {
    if (!window.pc || !pc.app || !pc.app.root) return;
    for (var i = 0; i < REMOVE.length; i++) {
      var name = REMOVE[i];
      if (done[name]) continue;
      var e = pc.app.root.findByName(name);
      if (e) {
        try { e.destroy(); done[name] = true; } catch (err) {}
      }
    }
  }

  var iv = setInterval(function () {
    sweep();
    if (++tries > 240) clearInterval(iv);   // 最多盯 2 分钟（切关卡会重建实体）
  }, 500);
})();
