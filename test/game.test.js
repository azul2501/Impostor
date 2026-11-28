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

// helper: todos los vivos votan por target (target vota por otro vivo)
function allVote(room, target) {
  const alive = [...room.round.alive];
  for (const id of alive) {
    if (!room.round.alive.has(id) || room.phase !== 'voting') break;
    const t = id === target ? alive.find((x) => x !== target) : target;
    room.vote(id, t);
  }
}

test('agarran al impostor en la primera vuelta y no adivina', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  ids.forEach((id) => room.setReady(id));
  assert.strictEqual(room.phase, 'clues');
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  allVote(room, imp);
  assert.strictEqual(room.phase, 'guess');
  room.submitGuess(imp, 'zzzzzz');
  assert.strictEqual(room.round.outcome, 'caught');
  room.startRound(host);
  for (const id of ids) assert.strictEqual(room.players.get(id).score, id === imp ? 0 : 1);
});

test('botan inocente: sigue la partida con otra vuelta y el botado no vota', () => {
  const { room, host } = setup(5);
  room.startRound(host);
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  const victim = innocents(room).find((x) => x !== host);
  allVote(room, victim);
  assert.strictEqual(room.phase, 'eliminated');
  assert.strictEqual(room.round.last.id, victim);
  assert.strictEqual(room.round.last.wasImpostor, false);
  assert.ok(!room.round.alive.has(victim));
  room.nextTurn(host);
  assert.strictEqual(room.phase, 'clues');
  assert.strictEqual(room.round.turn, 2);
  assert.ok(!room.viewFor(host).round.order.includes(victim));
  room.startVoting(host);
  assert.throws(() => room.vote(victim, imp), /botaron/);
  assert.throws(() => room.vote(imp, victim), /ya no está/);
});

test('empate: no sale nadie y se sigue', () => {
  const { room, host, ids } = setup(4);
  room.startRound(host);
  room.startVoting(host);
  room.vote(ids[0], ids[1]);
  room.vote(ids[1], ids[0]);
  room.closeVoting(host);
  assert.strictEqual(room.phase, 'eliminated');
  assert.strictEqual(room.round.last.tie, true);
  assert.strictEqual(room.round.alive.size, 4);
});

test('impostor gana si quedan 1 contra 1', () => {
  const { room, host } = setup(4);
  room.startRound(host);
  const imp = room.round.impostorIds[0];
  const inn = innocents(room);
  // vuelta 1: botan un inocente (quedan 3: 1 imp + 2 inn)
  room.startVoting(host);
  allVote(room, inn[0]);
  assert.strictEqual(room.phase, 'eliminated');
  room.nextTurn(host);
  room.startVoting(host);
  allVote(room, inn[1]);
  assert.strictEqual(room.phase, 'result');
  assert.strictEqual(room.round.outcome, 'survived');
  assert.strictEqual(room.round.delta[imp], 2);
});

test('impostor adivina con error de tipeo', () => {
  const { room, host } = setup(4);
  room.startRound(host);
  room.round.word = 'Lomo saltado';
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  allVote(room, imp);
  room.submitGuess(imp, 'lomo saltao');
  assert.strictEqual(room.round.outcome, 'guessed');
  assert.strictEqual(room.round.delta[imp], 3);
});

test('sin última chance: botar al impostor termina directo', () => {
  const { room, host } = setup(4);
  room.updateSettings(host, { lastChance: false });
  room.startRound(host);
  room.startVoting(host);
  allVote(room, room.round.impostorIds[0]);
  assert.strictEqual(room.round.outcome, 'caught');
});

test('2 impostores: botar a uno no termina la partida', () => {
  const { room, host } = setup(7);
  room.updateSettings(host, { impostors: 2 });
  room.startRound(host);
  assert.strictEqual(room.round.impostorIds.length, 2);
  room.startVoting(host);
  allVote(room, room.round.impostorIds[0]);
  assert.strictEqual(room.phase, 'eliminated');
  assert.strictEqual(room.viewFor(host).round.impostorsLeft, 1);
});

test('sin revelar rol: no se filtra si el botado era impostor', () => {
  const { room, host } = setup(7);
  room.updateSettings(host, { impostors: 2, revealRole: false });
  room.startRound(host);
  room.startVoting(host);
  allVote(room, room.round.impostorIds[0]);
  const other = innocents(room)[0];
  const v = room.viewFor(other);
  assert.strictEqual(v.round.last.wasImpostor, undefined);
  assert.strictEqual(v.round.impostorsLeft, undefined);
  assert.ok(v.round.history.every((h) => h.wasImpostor === undefined));
});

test('anfitrión acepta respuesta y no se duplican puntos', () => {
  const { room, host } = setup(4);
  room.startRound(host);
  room.startVoting(host);
  const imp = room.round.impostorIds[0];
  allVote(room, imp);
  room.submitGuess(imp, 'algo raro');
  room.acceptGuess(host);
  room.backToLobby(host);
  room.backToLobby(host);
  assert.strictEqual(room.players.get(imp).score, 3);
  assert.strictEqual([...room.players.values()].reduce((s, p) => s + p.score, 0), 3);
});

test('si se va un inocente y quedan 1 contra 1, gana el impostor', () => {
  const { room, host } = setup(3);
  room.startRound(host);
  const leaver = innocents(room).find((x) => x !== host) || innocents(room)[0];
  room.removePlayer(leaver);
  assert.strictEqual(room.phase, 'result');
  assert.strictEqual(room.round.outcome, 'survived');
});

// ---------- juegos para tomar ----------
function partySetup(game, n = 3) {
  const s = setup(n);
  s.room.updateSettings(s.host, { game });
  s.room.startRound(s.host);
  return s;
}

test('ruleta: gira el anfitrión o al que le tocó, nunca repite al mismo seguido', () => {
  const { room, host, ids } = partySetup('ruleta', 4);
  assert.strictEqual(room.phase, 'party');
  room.partyAction(host, 'spin');
  let prev = room.party.targetId;
  assert.ok(ids.includes(prev) && room.party.text && !room.party.text.includes('{otro}'));
  for (let i = 0; i < 30; i++) {
    const other = ids.find((x) => x !== host && x !== room.party.targetId);
    assert.throws(() => room.partyAction(other, 'spin'), /anfitrión/);
    room.partyAction(room.party.targetId, 'spin');
    assert.notStrictEqual(room.party.targetId, prev);
    prev = room.party.targetId;
  }
});

test('yo nunca: se revela cuando todos responden y muestra quiénes', () => {
  const { room, host, ids } = partySetup('yonunca', 3);
  room.partyAction(ids[0], 'answer', { yes: true });
  room.partyAction(ids[1], 'answer', { yes: false });
  assert.strictEqual(room.viewFor(ids[2]).party.yes, null);
  room.partyAction(ids[2], 'answer', { yes: true });
  const v = room.viewFor(ids[1]).party;
  assert.ok(v.revealed);
  assert.deepStrictEqual(v.yes.sort(), [ids[0], ids[2]].sort());
  const first = room.party.text;
  room.partyAction(host, 'next');
  assert.notStrictEqual(room.party.text, first);
  assert.strictEqual(room.viewFor(host).party.myAnswer, null);
});

test('yo nunca: un desconectado no traba la revelación', () => {
  const { room, ids } = partySetup('yonunca', 3);
  room.disconnect(ids[2]);
  room.partyAction(ids[0], 'answer', { yes: true });
  room.partyAction(ids[1], 'answer', { yes: true });
  assert.ok(room.party.revealed);
});

test('verdad o shot: turnos para todos antes de repetir', () => {
  const { room, host, ids } = partySetup('verdad', 4);
  const seen = [];
  for (let i = 0; i < 4; i++) {
    const t = room.party.targetId;
    seen.push(t);
    const other = ids.find((x) => x !== t);
    assert.throws(() => room.partyAction(other, 'choose', { choice: 'verdad' }), /turno/);
    room.partyAction(t, 'choose', { choice: i % 2 ? 'reto' : 'verdad' });
    assert.ok(room.party.text);
    room.partyAction(host, 'result', { result: 'tomo' });
    room.partyAction(t, 'next');
  }
  assert.strictEqual(new Set(seen).size, 4);
});

test('verdad o shot: si se va el del turno pasa al siguiente', () => {
  const { room, host } = partySetup('verdad', 4);
  let t = room.party.targetId;
  if (t === host) { room.partyAction(host, 'choose', { choice: 'verdad' }); room.partyAction(host, 'next'); t = room.party.targetId; }
  room.kick(host, t);
  assert.ok(room.party.targetId && room.party.targetId !== t);
});

test('juegos para tomar: volver al lobby y cambiar de juego', () => {
  const { room, host } = partySetup('ruleta', 2);
  assert.throws(() => room.updateSettings(host, { game: 'impostor' }), /lobby/);
  room.backToLobby(host);
  assert.strictEqual(room.phase, 'lobby');
  assert.strictEqual(room.notice, null);
  room.updateSettings(host, { game: 'impostor' });
  assert.throws(() => room.startRound(host), /al menos 3/);
});

test('no tomo', () => {
  const { room, ids } = setup(3);
  room.setSober(ids[1], true);
  assert.strictEqual(room.viewFor(ids[0]).players[1].sober, true);
});

test('más probable: el más votado toma, empates toman todos', () => {
  const { room, host, ids } = partySetup('masprobable', 4);
  assert.throws(() => room.partyAction(ids[0], 'vote', { targetId: ids[0] }), /sapo/);
  room.partyAction(ids[0], 'vote', { targetId: ids[1] });
  room.partyAction(ids[1], 'vote', { targetId: ids[0] });
  room.partyAction(ids[2], 'vote', { targetId: ids[1] });
  assert.strictEqual(room.viewFor(host).party.votes, null);
  room.partyAction(ids[3], 'vote', { targetId: ids[0] });
  const v = room.viewFor(host).party;
  assert.ok(v.revealed);
  assert.deepStrictEqual(v.losers.sort(), [ids[0], ids[1]].sort());
  room.partyAction(host, 'next');
  assert.strictEqual(room.party.revealed, false);
});

test('mayor o menor: el pozo crece al acertar y se toma al fallar', () => {
  const { room, host } = partySetup('mayormenor', 3);
  for (let i = 0; i < 200; i++) {
    const P = room.party;
    const pot = P.pot;
    const prev = P.card.v;
    const t = P.targetId;
    // eligir a propósito según la carta para cubrir todos los casos
    const guess = prev >= 7 ? 'menor' : 'mayor';
    room.partyAction(t, 'guess', { guess });
    const L = room.party.last;
    assert.strictEqual(L.playerId, t);
    if (L.outcome === 'bien') assert.strictEqual(room.party.pot, pot + 1);
    else assert.strictEqual(room.party.pot, 1);
    if (L.outcome === 'mal') assert.strictEqual(L.drinks, pot);
    if (L.card.v === prev) assert.strictEqual(L.outcome, 'igual');
    assert.notStrictEqual(room.party.targetId, t);
  }
});

test('cambiar de juego en vivo manda a todos al nuevo juego', () => {
  const { room, host, ids } = partySetup('ruleta', 3);
  assert.throws(() => room.switchGame(ids[1], 'yonunca'), /anfitrión/);
  room.switchGame(host, 'yonunca');
  assert.strictEqual(room.phase, 'party');
  assert.strictEqual(room.viewFor(ids[2]).party.game, 'yonunca');
  room.switchGame(host, 'impostor');
  assert.strictEqual(room.phase, 'lobby');
  room.startRound(host);
  assert.throws(() => room.switchGame(host, 'ruleta'), /Impostor/);
});
