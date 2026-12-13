// 联机传输层：Colyseus 兼容壳（底层走创游 Builda Online）
// 游戏里的 NetworkManager/ToyNetwork 代码一行不改，只把 Client/Room/State 接口实现到平台房间上。
(function () {
  var SDK_PATH = 'vendor/builda-online/client-sdk/h5/dist/index.js';
  var DEFAULT_GATEWAY = 'wss://builda-online.poni.fun/ws';
  var OP_MSG = 1, OP_HELLO = 2;

  var modP = null;
  function sdk() {
    if (!modP) modP = import(new URL(SDK_PATH, document.baseURI).href);
    return modP;
  }

  // 房间名 → 平台 matchKey
  function matchKeyFor(name) {
    var n = String(name || '');
    if (/dentist/i.test(n)) return 'dentist';
    if (/granma|grandma/i.test(n)) return 'granma';
    if (/wall|break/i.test(n)) return 'wall';
    return 'school';
  }

  function gatewayUrl() {
    try {
      var q = new URLSearchParams(location.search);
      var g = q.get('online_gateway');
      if (g) return g;
      var ls = localStorage.getItem('__online_gateway');
      if (ls) return ls;
    } catch (e) {}
    return DEFAULT_GATEWAY;
  }

  function currentGameId() {
    try {
      var B = window.Builda;
      if (B && B.runtime && B.runtime.gameId) {
        var v = B.runtime.gameId();
        if (v) return String(v);
      }
      var q = new URLSearchParams(location.search);
      return q.get('gameId') || 'local-game';
    } catch (e) { return 'local-game'; }
  }

  async function token() {
    var B = window.Builda;
    try {
      var q = new URLSearchParams(location.search);
      var mp = q.get('builda_mock_player');
      if (mp && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return 'local:' + mp;
    } catch (e) {}
    if (B) {
      var fn = (typeof B.requestToken === 'function') ? B.requestToken :
               (B.runtime && typeof B.runtime.requestToken === 'function') ? B.runtime.requestToken : null;
      if (fn) {
        var r = await fn.call(B);
        if (typeof r === 'string') return r;
        if (r && r.token) return r.token;
        if (r && r.ok && r.data && r.data.token) return r.data.token;
      }
    }
    return null;
  }

  // ─────────────── 状态结构（Colyseus Schema 兼容） ───────────────
  function makeObservable(target, onChangeList, keyListeners) {
    return new Proxy(target, {
      set: function (obj, key, value) {
        var old = obj[key];
        obj[key] = value;
        if (old !== value) {
          if (onChangeList) for (var i = 0; i < onChangeList.length; i++) { try { onChangeList[i](value, key); } catch (e) {} }
          var ls = keyListeners && keyListeners[key];
          if (ls) for (var j = 0; j < ls.length; j++) { try { ls[j](value, old); } catch (e) {} }
        }
        return true;
      }
    });
  }

  function Player(data) {
    var changes = [];
    var listeners = {};
    var p = makeObservable(Object.assign({}, data || {}), changes, listeners);
    p.onChange = function (cb) { if (typeof cb === 'function') changes.push(cb); return p; };
    p.listen = function (key, cb) {
      if (typeof cb !== 'function') return p;
      (listeners[key] || (listeners[key] = [])).push(cb);
      return p;
    };
    p._notifyAll = function () {
      for (var i = 0; i < changes.length; i++) { try { changes[i](); } catch (e) {} }
    };
    return p;
  }

  function PlayerMap() {
    var map = new Map();
    var addCbs = [], removeCbs = [];
    var api = {
      get size() { return map.size; },
      has: function (k) { return map.has(k); },
      get: function (k) { return map.get(k); },
      forEach: function (cb) { map.forEach(cb); },
      entries: function () { return map.entries(); },
      keys: function () { return map.keys(); },
      onAdd: function (cb) { if (typeof cb === 'function') addCbs.push(cb); return api; },
      onRemove: function (cb) { if (typeof cb === 'function') removeCbs.push(cb); return api; },
      upsert: function (id, data) {
        var existing = map.get(id);
        if (existing) {
          for (var k in data) existing[k] = data[k];
          existing._notifyAll();
          return existing;
        }
        var pl = Player(data);
        map.set(id, pl);
        for (var i = 0; i < addCbs.length; i++) { try { addCbs[i](pl, id); } catch (e) {} }
        return pl;
      },
      remove: function (id) {
        var pl = map.get(id);
        if (!pl) return;
        map.delete(id);
        for (var i = 0; i < removeCbs.length; i++) { try { removeCbs[i](pl, id); } catch (e) {} }
      }
    };
    return api;
  }

  function State() {
    var changes = [];
    var listeners = {};
    var raw = { players: PlayerMap(), hostId: '', counter: 0, isCounterStarted: false, scene: '' };
    var st = new Proxy(raw, {
      set: function (obj, key, value) {
        var old = obj[key];
        obj[key] = value;
        if (old !== value && key !== 'players') {
          for (var i = 0; i < changes.length; i++) { try { changes[i](value, key); } catch (e) {} }
          var ls = listeners[key];
          if (ls) for (var j = 0; j < ls.length; j++) { try { ls[j](value, old); } catch (e) {} }
        }
        return true;
      }
    });
    st.onChange = function (cb) { if (typeof cb === 'function') changes.push(cb); return st; };
    st.listen = function (key, cb) {
      if (typeof cb !== 'function') return st;
      (listeners[key] || (listeners[key] = [])).push(cb);
      return st;
    };
    return st;
  }

  // ─────────────── Room ───────────────
  function Room(handle, socket, info) {
    this.roomId = handle.roomId;
    this.sessionId = handle.sessionId;
    this.state = new State();
    this._handle = handle;
    this._socket = socket;
    this._handlers = {};
    this._leaveCbs = [];
    this._errorCbs = [];
    this._closed = false;
    this.matchKey = info.matchKey;
    // 原厂代码会读 room.connection.isOpen 判断是否在线
    var self = this;
    this.connection = {
      get isOpen() { return !self._closed; },
      close: function () { try { self.leave(); } catch (e) {} },
    };
    this._startPosePump();
  }

  // 原厂 NetworkManager 的 update 在本包里没被调用，皮套自己驱动它原有的发送函数
  Room.prototype._startPosePump = function () {
    var self = this;
    if (typeof setInterval !== 'function') return;
    this._poseTimer = setInterval(function () {
      if (self._closed) return;
      var app = window.pc && pc.app;
      var nm = app && app.networkManager;
      if (!nm || !nm.localPlayer) return;
      if (nm.room && nm.room !== self) return;
      try { (nm._sendPosition || nm.sendPosition).call(nm); } catch (e) {}
      try {
        if (typeof nm._sendAnimIfChanged === 'function') nm._sendAnimIfChanged();
        else if (typeof nm.sendAnimIfChanged === 'function') nm.sendAnimIfChanged();
      } catch (e) {}
    }, 100);
  };

  Room.prototype.send = function (type, data) {
    if (this._closed || !this._handle) return;
    try {
      var env = { t: String(type), d: data == null ? {} : data };
      if (data && typeof data === 'object' && data.to) env.to = String(data.to);
      this._handle.sendReliable(OP_MSG, JSON.stringify(env));
    } catch (e) {}
  };

  Room.prototype.onMessage = function (type, cb) {
    if (typeof cb !== 'function') return;
    (this._handlers[type] || (this._handlers[type] = [])).push(cb);
  };
  Room.prototype.onLeave = function (cb) { if (typeof cb === 'function') this._leaveCbs.push(cb); };
  Room.prototype.onError = function (cb) { if (typeof cb === 'function') this._errorCbs.push(cb); };
  Room.prototype.onStateChange = function () {};
  Room.prototype.removeAllListeners = function () { this._handlers = {}; };

  Room.prototype.leave = function (close) {
    var self = this;
    if (this._closed) return Promise.resolve();
    this._closed = true;
    if (this._poseTimer) { clearInterval(this._poseTimer); this._poseTimer = null; }
    var p = Promise.resolve();
    try { p = this._socket.leaveRoom(this.roomId); } catch (e) {}
    return p.catch(function () {}).then(function () {
      if (close !== false) { try { self._socket.close(); } catch (e) {} }
    });
  };

  Room.prototype._applyState = function (payload) {
    if (!payload || typeof payload !== 'object') return;
    var st = this.state;
    if (payload.players && typeof payload.players === 'object') {
      for (var id in payload.players) {
        var data = payload.players[id];
        if (data == null) st.players.remove(id);
        else st.players.upsert(id, data);
      }
    }
    if (payload.hostId !== undefined) st.hostId = payload.hostId;
    if (payload.counter !== undefined) st.counter = payload.counter;
    if (payload.isCounterStarted !== undefined) st.isCounterStarted = payload.isCounterStarted;
    if (payload.scene !== undefined) st.scene = payload.scene;
  };

  Room.prototype._dispatch = function (env) {
    if (!env || !env.t) return;
    if (env.t === '__leave' && env.d && env.d.id) { this.state.players.remove(env.d.id); return; }
    var list = this._handlers[env.t];
    if (!list) return;
    for (var i = 0; i < list.length; i++) { try { list[i](env.d, env.from); } catch (e) {} }
  };

  // ─────────────── Client ───────────────
  function Client(url) {
    this.url = url;
    this._socket = null;
    this._connecting = null;
    this._client = null;
    this._joined = {};
  }

  Client.prototype._ensureSocket = async function () {
    if (this._socket) return this._socket;
    if (this._connecting) return this._connecting;
    var self = this;
    this._connecting = (async function () {
      var s = await sdk();
      var client = new s.OnlineClient({
        gatewayUrl: gatewayUrl(),
        gameId: currentGameId(),
        defaultQueueName: 'default'
      });
      var tok = await token();
      if (!tok) throw new Error('no platform token');
      var socket = client.createSocket();
      self._client = client;
      self._socket = socket;
      await socket.connect(client.restoreSession(tok));
      return socket;
    })();
    try { return await this._connecting; } finally { this._connecting = null; }
  };

  Client.prototype._join = async function (matchKey, opts) {
    var socket = await this._ensureSocket();
    var idem = (opts && opts.idempotencyKey) || ('esc-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    var ticket = (opts && opts.roomId)
      ? await socket.joinRoomById(opts.roomId, { idempotencyKey: idem })
      : await socket.joinRoom(matchKey, { allowCreate: true, idempotencyKey: idem });
    var handle = await socket.waitAndConnectMatchedRoom(ticket, { idempotencyKey: idem + '-c' });

    var room = new Room(handle, socket, { matchKey: matchKey });

    socket.on('roomMessage', function (m) {
      if (m.roomId !== handle.roomId) return;
      var data;
      try {
        if (m.data && typeof m.data !== 'string') data = JSON.parse(new TextDecoder().decode(m.data));
        else data = m.data;
      } catch (e) { return; }
      if (m.opCode === -1 || m.opCode === -2) room._applyState(data);
      else if (m.opCode === OP_MSG) room._dispatch(data);
    });
    socket.on('roomClosed', function (e) {
      if (e.roomId !== handle.roomId) return;
      room._closed = true;
      for (var i = 0; i < room._leaveCbs.length; i++) { try { room._leaveCbs[i](0); } catch (er) {} }
    });
    socket.on('error', function (e) {
      for (var i = 0; i < room._errorCbs.length; i++) { try { room._errorCbs[i](e.code, e.message); } catch (er) {} }
    });

    // 报到：昵称 + 场景
    var name = '';
    try {
      if (window.Builda && window.Builda.whoami) {
        var w = await window.Builda.whoami();
        if (w && w.ok && w.data) name = String(w.data.name || '');
      }
    } catch (e) {}
    try {
      handle.sendReliable(OP_HELLO, JSON.stringify({ name: name || ('玩家' + String(room.sessionId).slice(-4)), scene: matchKey }));
    } catch (e) {}

    return room;
  };

  Client.prototype.joinOrCreate = function (name, opts) {
    return this._join(matchKeyFor(name), opts || {});
  };

  Client.prototype.joinById = function (roomId, opts) {
    return this._join(matchKeyFor((opts && opts.matchKey) || 'school'), Object.assign({}, opts, { roomId: roomId }));
  };

  Client.prototype.close = function () {
    try { if (this._socket) this._socket.close(); } catch (e) {}
    this._socket = null;
  };

  window.Colyseus = { Client: Client, Room: Room };
})();
