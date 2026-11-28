import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createGameServer } from '../server/index.js';
import { INPUT_BITS } from '../shared/constants.js';

function connectClient(baseUrl, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${baseUrl}?name=${encodeURIComponent(name)}`);
    const inbox = [];
    const waiters = [];

    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString('utf8'));
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx !== -1) {
        const w = waiters.splice(idx, 1)[0];
        w.resolve(msg);
      } else {
        inbox.push(msg);
      }
    });

    ws.on('error', reject);
    ws.on('open', async () => {
      const welcome = await waitFor((m) => m.type === 'welcome');
      resolve({ ws, welcome, waitFor, send });
    });

    function send(obj) {
      ws.send(JSON.stringify(obj));
    }

    function waitFor(pred, timeoutMs = 4000) {
      const existing = inbox.findIndex(pred);
      if (existing !== -1) {
        return Promise.resolve(inbox.splice(existing, 1)[0]);
      }
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const i = waiters.findIndex((w) => w.resolve === res);
          if (i !== -1) waiters.splice(i, 1);
          rej(new Error(`Timed out waiting for message after ${timeoutMs}ms`));
        }, timeoutMs);
        waiters.push({
          pred,
          resolve: (m) => {
            clearTimeout(timer);
            res(m);
          }
        });
      });
    }
  });
}

test('Render health endpoint, rooms API, private room multiplayer match, spectator, and forfeit', async () => {
  const srv = createGameServer();
  await new Promise((res) => srv.server.listen(0, '127.0.0.1', res));
  const { port } = srv.server.address();
  const httpBase = `http://127.0.0.1:${port}`;
  const wsBase = `ws://127.0.0.1:${port}`;

  try {
    // 1. Health & rooms check
    const healthRes = await fetch(`${httpBase}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');

    // 2. Connect two players + one spectator
    const p1 = await connectClient(wsBase, 'Alpha');
    const p2 = await connectClient(wsBase, 'Beta');
    const spec = await connectClient(wsBase, 'Watcher');

    // Ping/pong test
    p1.send({ type: 'ping', clientTime: 1234 });
    const pong = await p1.waitFor((m) => m.type === 'pong');
    assert.equal(pong.clientTime, 1234);

    // 3. P1 creates a public room
    p1.send({ type: 'create_room', fighterId: 'kairo', stageId: 'foundry', roundsToWin: 2, isPublic: true });
    const joined1 = await p1.waitFor((m) => m.type === 'room_joined');
    assert.equal(joined1.slot, 0);
    const code = joined1.code;

    // Public room browser shows it
    p2.send({ type: 'list_rooms' });
    const roomsList = await p2.waitFor((m) => m.type === 'rooms_list');
    assert.ok(roomsList.rooms.some((r) => r.code === code && r.playerCount === 1));

    // 4. P2 joins room by code
    p2.send({ type: 'join_room', code, fighterId: 'umbra' });
    const joined2 = await p2.waitFor((m) => m.type === 'room_joined');
    assert.equal(joined2.slot, 1);

    // 5. Both players ready -> match auto-starts
    p1.send({ type: 'set_ready', ready: true });
    p2.send({ type: 'set_ready', ready: true });

    const [start1, start2] = await Promise.all([
      p1.waitFor((m) => m.type === 'match_start'),
      p2.waitFor((m) => m.type === 'match_start')
    ]);
    assert.equal(start1.yourSlot, 0);
    assert.equal(start2.yourSlot, 1);
    assert.equal(start1.stageId, 'foundry');

    // 6. Spectator joins active match and receives live match_start + snapshot
    spec.send({ type: 'join_room', code });
    const specStart = await spec.waitFor((m) => m.type === 'match_start');
    assert.equal(specStart.yourSlot, -1);

    // 7. Send real combat inputs & verify authoritative snapshots arrive with acks
    p1.send({ type: 'input', seq: 1, mask: INPUT_BITS.RIGHT | INPUT_BITS.DASH });
    p2.send({ type: 'input', seq: 1, mask: INPUT_BITS.LEFT });

    const snap1 = await p1.waitFor((m) => m.type === 'snapshot' && m.s.ack?.[0] >= 1);
    const snapSpec = await spec.waitFor((m) => m.type === 'snapshot');
    assert.ok(Array.isArray(snap1.s.f) && snap1.s.f.length === 2);
    assert.ok(snapSpec.s.t > 0);

    // 8. Forfeit triggers match_over, then rematch voting returns to active match!
    p2.send({ type: 'forfeit' });
    const over1 = await p1.waitFor((m) => m.type === 'match_over');
    assert.equal(over1.winnerSlot, 0);

    p1.send({ type: 'rematch_vote', vote: 'rematch' });
    const rv = await p2.waitFor((m) => m.type === 'rematch_status');
    assert.deepEqual(rv.votes, ['rematch', null]);

    p2.send({ type: 'rematch_vote', vote: 'rematch' });
    const [rematchStart1, rematchStart2] = await Promise.all([
      p1.waitFor((m) => m.type === 'match_start'),
      p2.waitFor((m) => m.type === 'match_start')
    ]);
    assert.equal(rematchStart1.yourSlot, 0);
    assert.equal(rematchStart2.yourSlot, 1);

    // 9. Mid-match disconnect cleanly notifies remaining fighter & returns room to lobby
    p2.ws.close();
    const oppLeft = await p1.waitFor((m) => m.type === 'opponent_left');
    assert.ok(oppLeft.message.includes('Beta'));

    p1.ws.close();
    spec.ws.close();
  } finally {
    await srv.close();
  }
});

test('Quick Match pairs two queued players automatically into a room', async () => {
  const srv = createGameServer();
  await new Promise((res) => srv.server.listen(0, '127.0.0.1', res));
  const { port } = srv.server.address();
  const wsBase = `ws://127.0.0.1:${port}`;

  try {
    const a = await connectClient(wsBase, 'QueueOne');
    const b = await connectClient(wsBase, 'QueueTwo');

    a.send({ type: 'quick_match', fighterId: 'zephyr' });
    const qa = await a.waitFor((m) => m.type === 'queue_status');
    assert.equal(qa.inQueue, true);

    b.send({ type: 'quick_match', fighterId: 'pyra' });
    const [foundA, foundB] = await Promise.all([
      a.waitFor((m) => m.type === 'match_found'),
      b.waitFor((m) => m.type === 'match_found')
    ]);
    assert.equal(foundA.code, foundB.code);

    // Quick match players arrive ready and auto-start immediately!
    const [startA, startB] = await Promise.all([
      a.waitFor((m) => m.type === 'match_start'),
      b.waitFor((m) => m.type === 'match_start')
    ]);
    assert.notEqual(startA.yourSlot, startB.yourSlot);

    a.ws.close();
    b.ws.close();
  } finally {
    await srv.close();
  }
});
