const test = require('node:test');
const assert = require('node:assert');
const { Room, guessMatches } = require('../src/game');

const fakeTimers = () => {
  const pending = [];
  return {
    setTimeout: (fn) => (pending.push(fn), pending.length),
    clearTimeout: (h) => (pending[h - 1] = null),
    runAll: () => pending.splice(0).forEach((f) => f && f()),
  };
};

function setup(n = 4, opts = {}) {
  const timers = fakeTimers();
  const room = new Room('ABCD', { timers, ...opts });
  const ids = Array.from({ length: n }, (_, i) => room.addPlayer(`P${i}`, `s${i}`));
  return { room, ids, host: ids[0], timers };
}

const innocents = (room) => room.round.order.filter((id) => !room.round.impostorIds.includes(id));

test('nombres repetidos se numeran', () => {
  const room = new Room('X');
  room.addPlayer('Chato', 'a');
  room.addPlayer('chato', 'b');
  const names = [...room.players.values()].map((p) => p.name);
  assert.deepStrictEqual(names, ['Chato', 'chato 2']);
});

test('no se puede empezar con menos de 3', () => {
  const { room, host } = setup(2);
  assert.throws(() => room.startRound(host), /al menos 3/);
});

test('solo el anfitrión empieza', () => {
  const { room, ids } = setup(3);
  assert.throws(() => room.startRound(ids[1]), /anfitrión/);
});

test('reparto: el impostor no ve la palabra y no empieza', () => {
  for (let k = 0; k < 30; k++) {
    const { room, host, ids } = setup(5);
    room.startRound(host);
    const imp = room.round.impostorIds[0];
    assert.strictEqual(room.round.impostorIds.length, 1);
    assert.notStrictEqual(room.round.order[0], imp);
    const v = room.viewFor(imp);
    assert.strictEqual(v.secret.role, 'impostor');
    assert.strictEqual(v.secret.word, undefined);
    assert.ok(!JSON.stringify(v).includes(room.round.word), 'el impostor no debe recibir la palabra');
    const other = ids.find((id) => id !== imp);
    assert.strictEqual(room.viewFor(other).secret.word, room.round.word);
    // nadie ve quién es impostor antes del resultado
    assert.ok(!('impostorIds' in room.viewFor(other).round));
  }
});

test('flujo completo: agarran al impostor y no adivina', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  ids.forEach((id) => room.setReady(id));
  assert.strictEqual(room.phase, 'clues');
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  ids.forEach((id) => room.vote(id, id === imp ? innocents(room)[0] : imp));
  assert.strictEqual(room.phase, 'guess');
  room.submitGuess(imp, 'zzzzzz');
  assert.strictEqual(room.phase, 'result');
  assert.strictEqual(room.round.outcome, 'caught');
  room.startRound(host); // aplica puntos
  const scores = Object.fromEntries([...room.players.values()].map((p) => [p.id, p.score]));
  assert.strictEqual(scores[imp], 0);
  ids.filter((id) => id !== imp).forEach((id) => assert.strictEqual(scores[id], 1));
});

test('impostor adivina con error de tipeo', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  room.round.word = 'Lomo saltado';
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  ids.forEach((id) => room.vote(id, id === imp ? innocents(room)[0] : imp));
  room.submitGuess(imp, 'lomo saltao');
  assert.strictEqual(room.round.outcome, 'guessed');
  assert.strictEqual(room.round.delta[imp], 3);
});

test('botan a un inocente: gana el impostor', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  const victim = innocents(room)[0];
  ids.forEach((id) => room.vote(id, id === victim ? imp : victim));
  assert.strictEqual(room.round.outcome, 'innocent');
  assert.strictEqual(room.round.delta[imp], 2);
});

test('empate: gana el impostor', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  room.startVoting(host);
  room.vote(ids[0], ids[1]);
  room.vote(ids[1], ids[0]);
  room.closeVoting(host);
  assert.strictEqual(room.round.outcome, 'tie');
});

test('anfitrión acepta respuesta y no se duplican puntos', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  ids.forEach((id) => room.vote(id, id === imp ? innocents(room)[0] : imp));
  room.submitGuess(imp, 'algo raro');
  room.acceptGuess(host);
  assert.strictEqual(room.round.outcome, 'guessed');
  room.backToLobby(host);
  room.backToLobby(host);
  assert.strictEqual(room.players.get(imp).score, 3);
  const totals = [...room.players.values()].reduce((s, p) => s + p.score, 0);
  assert.strictEqual(totals, 3);
});

test('desconectados no bloquean el avance', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  room.disconnect(ids[3]);
  ids.slice(0, 3).forEach((id) => room.setReady(id));
  assert.strictEqual(room.phase, 'clues');
});

test('reconexión mantiene el rol', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  const before = room.viewFor(ids[2]).secret;
  room.disconnect(ids[2]);
  room.reconnect(ids[2], 'nuevo');
  assert.deepStrictEqual(room.viewFor(ids[2]).secret, before);
  assert.strictEqual(room.players.get(ids[2]).socketId, 'nuevo');
});

test('anfitrión desconectado: pasa el mando tras la espera; si vuelve antes, lo conserva', () => {
  const a = setup(3);
  a.room.disconnect(a.host);
  a.room.reconnect(a.host, 'x');
  a.timers.runAll();
  assert.strictEqual(a.room.hostId, a.host);

  const b = setup(3);
  b.room.disconnect(b.host);
  b.timers.runAll();
  assert.strictEqual(b.room.hostId, b.ids[1]);
});

test('si se va el impostor se cancela la ronda', () => {
  const { room, host } = setup(5);
  room.startRound(host);
  const imp = room.round.impostorIds[0];
  if (imp === host) room.makeHost(host, room.round.order.find((x) => x !== host));
  room.removePlayer(imp);
  assert.strictEqual(room.phase, 'lobby');
  assert.match(room.notice, /impostor/);
});

test('botar a un inocente durante la votación limpia sus votos', () => {
  const { room, host } = setup(5);
  room.startRound(host);
  room.startVoting(host);
  const inn = innocents(room).filter((x) => x !== host);
  const victim = inn[0];
  room.vote(host === victim ? inn[1] : host, victim);
  room.kick(host, victim);
  assert.ok(!Object.values(room.round.votes).includes(victim));
  assert.ok(!room.round.order.includes(victim));
});

test('entrar a mitad de ronda = espectador', () => {
  const { room, host } = setup(3);
  room.startRound(host);
  room.startVoting(host);
  const late = room.addPlayer('Tarde', 'z');
  assert.strictEqual(room.viewFor(late).secret.role, 'spectator');
  assert.throws(() => room.vote(late, host), /mirando/);
});

test('no repite palabras en la sala', () => {
  const { room, host } = setup(3);
  room.updateSettings(host, { category: 'animales' });
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    room.startRound(host);
    assert.ok(!seen.has(room.round.word), 'palabra repetida');
    seen.add(room.round.word);
    room.backToLobby(host);
  }
});

test('guessMatches', () => {
  assert.ok(guessMatches('ceviche', 'Ceviche'));
  assert.ok(guessMatches('aji de gallina', 'Ají de gallina'));
  assert.ok(guessMatches('cevice', 'Ceviche'));
  assert.ok(!guessMatches('gato', 'Pato'));
  assert.ok(!guessMatches('', 'Pato'));
});
