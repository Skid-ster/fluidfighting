export class NetClient {
  constructor() {
    this.ws = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
    this.playerId = null;
    this.playerName = localStorage.getItem('ff_name') || '';
    this.onlineCount = 0;
    this.pingMs = 0;

    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.intentionalClose = false;

    // Static hosting (GitHub Pages / local file) has no WebSocket backend:
    // degrade gracefully into full offline mode instead of endless reconnects.
    this.staticHost = window.location.protocol === 'file:'
      || window.location.hostname.endsWith('.github.io');

    this.listeners = new Map();
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  _emit(event, data) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(data);
      } catch (err) {
        console.error('[NetClient listener error]', err);
      }
    }
  }

  connect() {
    if (this.staticHost) {
      this.status = 'offline';
      this._emit('status', { status: 'offline' });
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.intentionalClose = false;
    this.status = 'connecting';
    this._emit('status', { status: this.status, attempts: this.reconnectAttempts });

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const query = this.playerName ? `?name=${encodeURIComponent(this.playerName)}` : '';
    const url = `${proto}//${window.location.host}${query}`;

    try {
      this.ws = new WebSocket(url);
    } catch {
      this._scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.status = 'connected';
      this.reconnectAttempts = 0;
      this._emit('status', { status: 'connected' });
      this._startPingLoop();
      this.send({ type: 'ping', clientTime: performance.now() });
    });

    this.ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || !msg.type) return;

      if (msg.type === 'welcome') {
        this.playerId = msg.playerId;
        if (!this.playerName) this.playerName = msg.name;
        this.onlineCount = msg.onlineCount || 1;
      } else if (msg.type === 'pong') {
        if (msg.clientTime) {
          this.pingMs = Math.max(1, Math.round(performance.now() - msg.clientTime));
        }
        if (typeof msg.onlineCount === 'number') {
          this.onlineCount = msg.onlineCount;
        }
      } else if (msg.type === 'server_stats') {
        if (typeof msg.onlineCount === 'number') {
          this.onlineCount = msg.onlineCount;
        }
      }

      this._emit(msg.type, msg);
      this._emit('message', msg);
    });

    this.ws.addEventListener('close', () => {
      this._stopPingLoop();
      this.status = 'disconnected';
      this._emit('status', { status: 'disconnected' });
      if (!this.intentionalClose) {
        this._scheduleReconnect();
      }
    });

    this.ws.addEventListener('error', () => {
      // close event handles reconnect
    });
  }

  _startPingLoop() {
    this._stopPingLoop();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', clientTime: performance.now() });
      }
    }, 2500);
  }

  _stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  _scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectAttempts++;
    const delay = Math.min(8000, 700 * Math.pow(1.45, Math.min(6, this.reconnectAttempts)));
    this._emit('reconnecting', { delayMs: Math.round(delay), attempt: this.reconnectAttempts });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  setName(name, fighterId) {
    this.playerName = name;
    localStorage.setItem('ff_name', name);
    this.send({ type: 'set_name', name, fighterId });
  }
}
