import {
  FIGHTERS,
  FIGHTER_IDS,
  STAGES,
  STAGE_IDS,
  TICK_RATE
} from '../shared/constants.js';
import { Simulation } from '../shared/simulation.js';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function sanitizeName(raw, fallback = 'WaveDrifter') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[^\w\s\-_.!]/g, '').trim().slice(0, 16);
  return cleaned || fallback;
}

function sanitizeChat(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 80);
}

export class RoomManager {
  constructor() {
    this.clients = new Map(); // clientId -> ClientSession
    this.rooms = new Map(); // code -> Room
    this.queue = []; // array of clientId
    this.nextClientNum = 1;
  }

  registerClient(ws, initialName) {
    const id = `p${this.nextClientNum++}_${Math.random().toString(36).slice(2, 6)}`;
    const client = {
      id,
      ws,
      name: sanitizeName(initialName, `Drifter#${100 + this.nextClientNum}`),
      fighterId: 'kairo',
      roomCode: null,
      slot: -1, // 0, 1, or -1 (spectator / none)
      ready: false,
      latestMask: 0,
      lastSeq: 0,
      rematchVote: null,
      isAlive: true,
      lastSeen: Date.now()
    };
    this.clients.set(id, client);
    this.send(client, {
      type: 'welcome',
      playerId: client.id,
      name: client.name,
      onlineCount: this.clients.size,
      serverTime: Date.now()
    });
    this._broadcastQueueStats();
    return client;
  }

  unregisterClient(clientId) {
    const client = this.clients.get(clientId);
    if (!client) return;

    this.leaveQueue(clientId, false);
    this.leaveRoom(clientId);
    this.clients.delete(clientId);
    this._broadcastQueueStats();
  }

  handleMessage(clientId, rawText) {
    const client = this.clients.get(clientId);
    if (!client) return;
    client.lastSeen = Date.now();

    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'ping':
        this.send(client, {
          type: 'pong',
          clientTime: msg.clientTime || 0,
          serverTime: Date.now(),
          onlineCount: this.clients.size
        });
        break;

      case 'set_name':
        client.name = sanitizeName(msg.name, client.name);
        if (FIGHTERS[msg.fighterId]) {
          client.fighterId = msg.fighterId;
        }
        this.send(client, { type: 'name_updated', name: client.name });
        if (client.roomCode) {
          this._broadcastRoomState(this.rooms.get(client.roomCode));
        }
        break;

      case 'quick_match': {
        if (FIGHTERS[msg.fighterId]) {
          client.fighterId = msg.fighterId;
        }
        this.joinQueue(client);
        break;
      }

      case 'cancel_match':
        this.leaveQueue(client.id, true);
        break;

      case 'create_room': {
        if (FIGHTERS[msg.fighterId]) client.fighterId = msg.fighterId;
        const room = this.createRoom(client, {
          stageId: msg.stageId,
          roundsToWin: msg.roundsToWin,
          isPublic: msg.isPublic !== false
        });
        this.send(client, { type: 'room_joined', code: room.code, slot: 0 });
        this._broadcastRoomState(room);
        break;
      }

      case 'join_room': {
        if (FIGHTERS[msg.fighterId]) client.fighterId = msg.fighterId;
        this.joinRoom(client, String(msg.code || '').toUpperCase().trim());
        break;
      }

      case 'list_rooms':
        this.send(client, {
          type: 'rooms_list',
          rooms: this.getPublicRoomsSummary(),
          onlineCount: this.clients.size
        });
        break;

      case 'leave_room':
        this.leaveRoom(client.id);
        this.send(client, { type: 'room_left' });
        break;

      case 'select_fighter': {
        if (!FIGHTERS[msg.fighterId]) return;
        client.fighterId = msg.fighterId;
        const room = this.rooms.get(client.roomCode);
        if (room && room.status === 'lobby') {
          this._broadcastRoomState(room);
        }
        break;
      }

      case 'select_stage': {
        const room = this.rooms.get(client.roomCode);
        if (!room || room.status !== 'lobby') return;
        if (room.hostId !== client.id) return;
        if (STAGES[msg.stageId]) room.stageId = msg.stageId;
        if (msg.roundsToWin !== undefined) {
          const r = Number(msg.roundsToWin);
          if ([1, 2, 3].includes(r)) room.roundsToWin = r;
        }
        if (typeof msg.isPublic === 'boolean') room.isPublic = msg.isPublic;
        this._broadcastRoomState(room);
        break;
      }

      case 'set_ready': {
        const room = this.rooms.get(client.roomCode);
        if (!room || room.status !== 'lobby' || client.slot < 0) return;
        client.ready = Boolean(msg.ready);
        this._broadcastRoomState(room);
        // Auto-start when both slots are occupied and ready!
        if (room.slots[0] && room.slots[1] && room.slots[0].ready && room.slots[1].ready) {
          this.startMatch(room);
        }
        break;
      }

      case 'start_match': {
        const room = this.rooms.get(client.roomCode);
        if (!room || room.status !== 'lobby') return;
        if (room.hostId !== client.id) return;
        if (!room.slots[0] || !room.slots[1]) {
          this.send(client, { type: 'error', code: 'NEED_OPPONENT', message: 'Waiting for an opponent to join.' });
          return;
        }
        this.startMatch(room);
        break;
      }

      case 'input': {
        const room = this.rooms.get(client.roomCode);
        if (!room || room.status !== 'fighting' || client.slot < 0) return;
        const seq = Number(msg.seq) || 0;
        if (seq >= client.lastSeq) {
          client.lastSeq = seq;
          client.latestMask = (Number(msg.mask) | 0) & 0x7FF;
        }
        break;
      }

      case 'forfeit': {
        const room = this.rooms.get(client.roomCode);
        if (!room || room.status !== 'fighting' || client.slot < 0) return;
        this._stopRoomLoop(room);
        const winnerSlot = 1 - client.slot;
        room.status = 'postmatch';
        room.sim.winnerSlot = winnerSlot;
        room.sim.phase = 'matchOver';
        this._broadcastMatchOver(room, `${client.name} forfeited`);
        break;
      }

      case 'rematch_vote': {
        const room = this.rooms.get(client.roomCode);
        if (!room || room.status !== 'postmatch' || client.slot < 0) return;
        const vote = msg.vote === 'lobby' ? 'lobby' : 'rematch';
        client.rematchVote = vote;

        if (vote === 'lobby') {
          this._returnRoomToLobby(room);
          return;
        }

        const p0 = room.slots[0];
        const p1 = room.slots[1];
        this._broadcastToRoom(room, {
          type: 'rematch_status',
          votes: [p0?.rematchVote || null, p1?.rematchVote || null]
        });

        if (p0 && p1 && p0.rematchVote === 'rematch' && p1.rematchVote === 'rematch') {
          this.startMatch(room);
        }
        break;
      }

      case 'chat': {
        const room = this.rooms.get(client.roomCode);
        if (!room) return;
        const text = sanitizeChat(msg.text);
        if (!text) return;
        this._broadcastToRoom(room, {
          type: 'chat',
          fromId: client.id,
          fromName: client.name,
          slot: client.slot,
          text,
          ts: Date.now()
        });
        break;
      }

      default:
        break;
    }
  }

  joinQueue(client) {
    if (client.roomCode) {
      this.leaveRoom(client.id);
    }
    if (!this.queue.includes(client.id)) {
      this.queue.push(client.id);
    }
    this.send(client, {
      type: 'queue_status',
      inQueue: true,
      position: this.queue.indexOf(client.id) + 1,
      onlineCount: this.clients.size
    });
    this._tryPairQueue();
  }

  leaveQueue(clientId, notify = true) {
    const idx = this.queue.indexOf(clientId);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
    }
    if (notify) {
      const client = this.clients.get(clientId);
      if (client) {
        this.send(client, { type: 'queue_status', inQueue: false, onlineCount: this.clients.size });
      }
    }
  }

  _tryPairQueue() {
    while (this.queue.length >= 2) {
      const id0 = this.queue.shift();
      const id1 = this.queue.shift();
      const c0 = this.clients.get(id0);
      const c1 = this.clients.get(id1);
      if (!c0 || !c1) {
        if (c0) this.queue.unshift(id0);
        if (c1) this.queue.unshift(id1);
        continue;
      }

      const stageId = STAGE_IDS[Math.floor(Math.random() * STAGE_IDS.length)];
      const room = this.createRoom(c0, { stageId, roundsToWin: 2, isPublic: false, isQuickMatch: true });
      this.joinRoom(c1, room.code);
      this.send(c0, { type: 'match_found', code: room.code });
      this.send(c1, { type: 'match_found', code: room.code });
      this.startMatch(room);
    }
  }

  _generateCode() {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return Math.random().toString(36).slice(2, 7).toUpperCase();
  }

  createRoom(hostClient, opts = {}) {
    if (hostClient.roomCode) {
      this.leaveRoom(hostClient.id);
    }
    this.leaveQueue(hostClient.id, false);

    const code = this._generateCode();
    const room = {
      code,
      hostId: hostClient.id,
      stageId: STAGES[opts.stageId] ? opts.stageId : 'sanctum',
      roundsToWin: [1, 2, 3].includes(Number(opts.roundsToWin)) ? Number(opts.roundsToWin) : 2,
      isPublic: opts.isPublic !== false,
      isQuickMatch: Boolean(opts.isQuickMatch),
      status: 'lobby', // 'lobby' | 'fighting' | 'postmatch'
      slots: [hostClient, null],
      spectators: new Set(),
      sim: null,
      loopTimer: null,
      lastTickTime: 0,
      accumulator: 0,
      createdAt: Date.now()
    };

    hostClient.roomCode = code;
    hostClient.slot = 0;
    hostClient.ready = Boolean(opts.isQuickMatch);
    hostClient.latestMask = 0;
    hostClient.lastSeq = 0;
    hostClient.rematchVote = null;

    this.rooms.set(code, room);
    return room;
  }

  joinRoom(client, code) {
    const room = this.rooms.get(code);
    if (!room) {
      this.send(client, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Room "${code}" not found.` });
      return;
    }

    if (client.roomCode === code) return;
    if (client.roomCode) {
      this.leaveRoom(client.id);
    }
    this.leaveQueue(client.id, false);

    client.roomCode = code;
    client.ready = false;
    client.latestMask = 0;
    client.lastSeq = 0;
    client.rematchVote = null;

    if (!room.slots[0]) {
      room.slots[0] = client;
      client.slot = 0;
    } else if (!room.slots[1]) {
      room.slots[1] = client;
      client.slot = 1;
      if (room.isQuickMatch) {
        client.ready = true;
      }
    } else {
      client.slot = -1;
      room.spectators.add(client);
    }

    this.send(client, { type: 'room_joined', code: room.code, slot: client.slot });
    this._broadcastRoomState(room);

    // If room is currently mid-match and client joined as spectator, send match_start so they see the arena immediately!
    if (room.status === 'fighting' && room.sim && client.slot === -1) {
      this.send(client, {
        type: 'match_start',
        stageId: room.stageId,
        roundsToWin: room.roundsToWin,
        yourSlot: -1,
        players: this._serializeSlots(room),
        initialSnapshot: room.sim.getSnapshot()
      });
    }
  }

  leaveRoom(clientId) {
    const client = this.clients.get(clientId);
    if (!client || !client.roomCode) return;

    const room = this.rooms.get(client.roomCode);
    client.roomCode = null;
    const prevSlot = client.slot;
    client.slot = -1;
    client.ready = false;
    client.latestMask = 0;
    client.rematchVote = null;

    if (!room) return;

    if (prevSlot === 0 || prevSlot === 1) {
      room.slots[prevSlot] = null;
    } else {
      room.spectators.delete(client);
    }

    // If room is completely empty, clean it up immediately
    const hasPlayers = Boolean(room.slots[0] || room.slots[1]);
    if (!hasPlayers && room.spectators.size === 0) {
      this._stopRoomLoop(room);
      this.rooms.delete(room.code);
      return;
    }

    // Reassign host if needed
    if (room.hostId === clientId) {
      const nextHost = room.slots[0] || room.slots[1] || room.spectators.values().next().value;
      if (nextHost) {
        room.hostId = nextHost.id;
      }
    }

    // Promote a spectator into the empty fighter slot if in lobby
    if (room.status === 'lobby' && (!room.slots[0] || !room.slots[1]) && room.spectators.size > 0) {
      const promoted = room.spectators.values().next().value;
      room.spectators.delete(promoted);
      const openSlot = !room.slots[0] ? 0 : 1;
      room.slots[openSlot] = promoted;
      promoted.slot = openSlot;
      promoted.ready = false;
      this.send(promoted, { type: 'room_joined', code: room.code, slot: openSlot });
    }

    // If a fighter left mid-match or post-match, stop loop & return to lobby
    if ((prevSlot === 0 || prevSlot === 1) && room.status !== 'lobby') {
      this._stopRoomLoop(room);
      room.status = 'lobby';
      room.sim = null;
      if (room.slots[0]) room.slots[0].ready = false;
      if (room.slots[1]) room.slots[1].ready = false;
      this._broadcastToRoom(room, {
        type: 'opponent_left',
        message: `${client.name} left the match.`
      });
    }

    this._broadcastRoomState(room);
  }

  startMatch(room) {
    if (!room.slots[0] || !room.slots[1]) return;
    this._stopRoomLoop(room);

    const p0 = room.slots[0];
    const p1 = room.slots[1];
    p0.latestMask = 0;
    p1.latestMask = 0;
    p0.lastSeq = 0;
    p1.lastSeq = 0;
    p0.ready = false;
    p1.ready = false;
    p0.rematchVote = null;
    p1.rematchVote = null;

    room.status = 'fighting';
    room.sim = new Simulation({
      stageId: room.stageId,
      fighterIds: [p0.fighterId, p1.fighterId],
      roundsToWin: room.roundsToWin,
      useFluidSolver: true
    });

    const playersInfo = this._serializeSlots(room);
    const initialSnap = room.sim.getSnapshot();

    for (const c of this._roomMembers(room)) {
      this.send(c, {
        type: 'match_start',
        stageId: room.stageId,
        roundsToWin: room.roundsToWin,
        yourSlot: c.slot,
        players: playersInfo,
        initialSnapshot: initialSnap
      });
    }

    const stepMs = 1000 / TICK_RATE;
    room.lastTickTime = performance.now();
    room.accumulator = 0;

    room.loopTimer = setInterval(() => {
      if (room.status !== 'fighting' || !room.sim) {
        this._stopRoomLoop(room);
        return;
      }

      const now = performance.now();
      let elapsed = now - room.lastTickTime;
      room.lastTickTime = now;
      if (elapsed > 100) elapsed = 100; // Clamp huge GC/pause spikes
      room.accumulator += elapsed;

      let stepped = false;
      const batchFluidEvents = [];
      const batchGameEvents = [];
      while (room.accumulator >= stepMs) {
        room.accumulator -= stepMs;
        const m0 = room.slots[0]?.latestMask || 0;
        const m1 = room.slots[1]?.latestMask || 0;
        room.sim.step([m0, m1]);
        if (room.sim.fluidEvents.length) batchFluidEvents.push(...room.sim.fluidEvents);
        if (room.sim.gameEvents.length) batchGameEvents.push(...room.sim.gameEvents);
        stepped = true;

        if (room.sim.phase === 'matchOver') {
          break;
        }
      }

      if (stepped) {
        const snap = room.sim.getSnapshot();
        snap.fe = batchFluidEvents;
        snap.ge = batchGameEvents;
        snap.ack = [room.slots[0]?.lastSeq || 0, room.slots[1]?.lastSeq || 0];
        this._broadcastToRoom(room, { type: 'snapshot', s: snap });

        if (room.sim.phase === 'matchOver') {
          this._stopRoomLoop(room);
          room.status = 'postmatch';
          this._broadcastMatchOver(room);
        }
      }
    }, 15);
  }

  _returnRoomToLobby(room) {
    this._stopRoomLoop(room);
    room.status = 'lobby';
    room.sim = null;
    for (const slotPlayer of room.slots) {
      if (slotPlayer) {
        slotPlayer.ready = false;
        slotPlayer.rematchVote = null;
      }
    }
    this._broadcastToRoom(room, { type: 'returned_to_lobby' });
    this._broadcastRoomState(room);
  }

  _broadcastMatchOver(room, reason = null) {
    const sim = room.sim;
    const stats = sim.fighters.map((f, idx) => ({
      slot: idx,
      name: room.slots[idx]?.name || `Player ${idx + 1}`,
      fighterId: f.fighterId,
      roundsWon: f.roundsWon,
      totalDamageDealt: f.totalDamageDealt,
      maxComboDealt: f.maxComboDealt,
      parriesLanded: f.parriesLanded
    }));
    this._broadcastToRoom(room, {
      type: 'match_over',
      winnerSlot: sim.winnerSlot,
      reason,
      stats
    });
  }

  _stopRoomLoop(room) {
    if (room.loopTimer) {
      clearInterval(room.loopTimer);
      room.loopTimer = null;
    }
  }

  _serializeSlots(room) {
    return room.slots.map((p, idx) =>
      p
        ? {
            id: p.id,
            slot: idx,
            name: p.name,
            fighterId: p.fighterId,
            ready: p.ready
          }
        : null
    );
  }

  _broadcastRoomState(room) {
    if (!room) return;
    const payload = {
      type: 'room_state',
      code: room.code,
      hostId: room.hostId,
      stageId: room.stageId,
      roundsToWin: room.roundsToWin,
      isPublic: room.isPublic,
      status: room.status,
      players: this._serializeSlots(room),
      spectatorCount: room.spectators.size
    };
    this._broadcastToRoom(room, payload);
  }

  _roomMembers(room) {
    const list = [];
    if (room.slots[0]) list.push(room.slots[0]);
    if (room.slots[1]) list.push(room.slots[1]);
    for (const s of room.spectators) list.push(s);
    return list;
  }

  _broadcastToRoom(room, obj) {
    const encoded = JSON.stringify(obj);
    for (const member of this._roomMembers(room)) {
      if (member.ws.readyState === 1) {
        member.ws.send(encoded);
      }
    }
  }

  _broadcastQueueStats() {
    const payload = JSON.stringify({
      type: 'server_stats',
      onlineCount: this.clients.size,
      activeRooms: this.rooms.size
    });
    for (const c of this.clients.values()) {
      if (c.ws.readyState === 1) {
        c.ws.send(payload);
      }
    }
  }

  getPublicRoomsSummary() {
    const out = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic) continue;
      const playerCount = (room.slots[0] ? 1 : 0) + (room.slots[1] ? 1 : 0);
      out.push({
        code: room.code,
        hostName: room.slots[0]?.name || room.slots[1]?.name || 'Host',
        stageId: room.stageId,
        stageName: STAGES[room.stageId]?.name || room.stageId,
        status: room.status,
        playerCount,
        spectatorCount: room.spectators.size
      });
    }
    return out;
  }

  send(client, obj) {
    if (client && client.ws && client.ws.readyState === 1) {
      client.ws.send(JSON.stringify(obj));
    }
  }

  pruneStaleClients() {
    for (const client of this.clients.values()) {
      if (!client.isAlive) {
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        this.unregisterClient(client.id);
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // ignore
      }
    }
  }

  getHealthStats() {
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      playersOnline: this.clients.size,
      activeRooms: this.rooms.size,
      queueLength: this.queue.length
    };
  }
}
