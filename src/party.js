// Juegos para tomar: ruleta, yo nunca nunca, verdad o shot.
// Usan los jugadores y el anfitrión de la sala (Room) y guardan su estado en room.party.
const { RULETA, YO_NUNCA, VERDADES, RETOS, MAS_PROBABLE } = require('./party-content');

const GAMES = {
  impostor: { name: '🕵️ El Impostor', min: 3 },
  ruleta: { name: '🎡 Ruleta chupística', min: 2 },
  yonunca: { name: '🙊 Yo nunca nunca', min: 2 },
  verdad: { name: '🔥 Verdad o shot', min: 2 },
  masprobable: { name: '🫵 ¿Quién es más probable?', min: 3 },
  mayormenor: { name: '🃏 Mayor o menor', min: 2 },
};

const LEVELS = { suave: '🟢 Suave', picante: '🌶️ Picante' };

class PartyError extends Error {}
const fail = (msg) => {
  throw new PartyError(msg);
};

const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];

function weighted(list) {
  const total = list.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * total;
  for (const x of list) if ((r -= x.weight) < 0) return x;
  return list[list.length - 1];
}

// saca un elemento sin repetir hasta agotar la lista
function draw(list, used) {
  let pool = list.filter((x) => !used.has(x));
  if (pool.length === 0) {
    list.forEach((x) => used.delete(x));
    pool = list.slice();
  }
  const x = rand(pool);
  used.add(x);
  return x;
}

function onlineIds(room) {
  return [...room.players.values()].filter((p) => p.online).map((p) => p.id);
}

function fillOther(room, text, exceptId) {
  if (!text.includes('{otro}')) return text;
  const others = onlineIds(room).filter((id) => id !== exceptId);
  const other = others.length ? room.players.get(rand(others)).name : 'alguien';
  return text.replace(/\{otro\}/g, other);
}

const SUITS = ['♠', '♥', '♦', '♣'];
function newDeck() {
  const d = [];
  for (const suit of SUITS) for (let v = 1; v <= 13; v++) d.push({ v, suit });
  return d.sort(() => Math.random() - 0.5);
}
function drawCard(P) {
  if (P.deck.length === 0) P.deck = newDeck();
  return P.deck.pop();
}

// siguiente jugador en orden aleatorio, sin repetir hasta que pasen todos
function nextTurn(room, P) {
  P.queue = P.queue.filter((id) => room.players.has(id) && room.players.get(id).online);
  if (P.queue.length === 0) P.queue = onlineIds(room).sort(() => Math.random() - 0.5);
  if (P.queue[0] === P.targetId && P.queue.length > 1) P.queue.push(P.queue.shift());
  P.targetId = P.queue.shift();
}

function start(room, game) {
  const used = room.partyUsed || (room.partyUsed = new Set());
  const base = { game, n: 0 };
  if (game === 'ruleta') room.party = { ...base, targetId: null, text: null };
  if (game === 'yonunca') room.party = { ...base, text: null, answers: {}, revealed: false };
  if (game === 'verdad') room.party = { ...base, targetId: null, choice: null, text: null, result: null, queue: [] };
  if (game === 'masprobable') room.party = { ...base, text: null, votes: {}, revealed: false };
  if (game === 'mayormenor') room.party = { ...base, deck: [], card: null, pot: 1, targetId: null, queue: [], last: null };
  room.partyUsed = used;
  next(room);
}

function next(room) {
  const P = room.party;
  P.n++;
  if (P.game === 'ruleta') {
    // la primera vuelta solo muestra la ruleta lista; se gira con "spin"
    if (P.n === 1) return;
    const ids = onlineIds(room).filter((id) => id !== P.targetId || onlineIds(room).length === 1);
    P.targetId = rand(ids);
    P.text = fillOther(room, weighted(RULETA).text, P.targetId);
  } else if (P.game === 'yonunca') {
    P.text = draw(YO_NUNCA, room.partyUsed);
    P.answers = {};
    P.revealed = false;
  } else if (P.game === 'verdad') {
    // turnos en orden aleatorio, sin repetir hasta que pasen todos
    nextTurn(room, P);
    P.choice = null;
    P.text = null;
    P.result = null;
  } else if (P.game === 'masprobable') {
    P.text = draw(MAS_PROBABLE, room.partyUsed);
    P.votes = {};
    P.revealed = false;
  } else if (P.game === 'mayormenor') {
    if (!P.card) P.card = drawCard(P);
    nextTurn(room, P);
  }
}

function action(room, byId, act, payload = {}) {
  const P = room.party;
  if (!P || room.phase !== 'party') fail('No hay juego en curso');
  const isHost = byId === room.hostId;

  if (P.game === 'ruleta') {
    if (act !== 'spin') fail('Acción no válida');
    if (!isHost && byId !== P.targetId) fail('Gira el anfitrión o al que le tocó');
    return next(room);
  }

  if (P.game === 'yonunca') {
    if (act === 'answer') {
      if (P.revealed) fail('Ya se revelaron las respuestas');
      P.answers[byId] = !!payload.yes;
      checkProgress(room);
      return;
    }
    if (act === 'reveal') {
      if (!isHost) fail('Solo el anfitrión');
      P.revealed = true;
      return;
    }
    if (act === 'next') {
      if (!isHost) fail('Solo el anfitrión');
      return next(room);
    }
    fail('Acción no válida');
  }

  if (P.game === 'masprobable') {
    if (act === 'vote') {
      if (P.revealed) fail('Ya se revelaron los votos');
      const t = room.players.get(payload.targetId);
      if (!t) fail('Ese jugador no está');
      if (payload.targetId === byId) fail('No te votes a ti mismo, sapo');
      P.votes[byId] = payload.targetId;
      checkProgress(room);
      return;
    }
    if (act === 'reveal') {
      if (!isHost) fail('Solo el anfitrión');
      P.revealed = true;
      return;
    }
    if (act === 'next') {
      if (!isHost) fail('Solo el anfitrión');
      return next(room);
    }
    fail('Acción no válida');
  }

  if (P.game === 'mayormenor') {
    if (act !== 'guess') fail('Acción no válida');
    if (byId !== P.targetId && !isHost) fail('No es tu turno');
    const guess = payload.guess === 'menor' ? 'menor' : 'mayor';
    const prev = P.card;
    const card = drawCard(P);
    const playerId = P.targetId;
    let outcome;
    if (card.v === prev.v) outcome = 'igual';
    else outcome = (card.v > prev.v) === (guess === 'mayor') ? 'bien' : 'mal';
    const drinks = outcome === 'mal' ? P.pot : 0;
    P.last = { playerId, guess, prev, card, outcome, drinks };
    P.pot = outcome === 'bien' ? P.pot + 1 : 1;
    P.card = card;
    P.n++;
    nextTurn(room, P);
    return;
  }

  if (P.game === 'verdad') {
    if (act === 'choose') {
      if (byId !== P.targetId) fail('No es tu turno');
      if (P.choice) fail('Ya elegiste');
      const choice = payload.choice === 'reto' ? 'reto' : 'verdad';
      const level = LEVELS[room.settings.level] ? room.settings.level : 'suave';
      const list = (choice === 'reto' ? RETOS : VERDADES)[level];
      P.choice = choice;
      P.text = draw(list, room.partyUsed);
      return;
    }
    if (act === 'result') {
      if (!isHost && byId !== P.targetId) fail('Lo marca el anfitrión o el jugador');
      if (!P.choice) fail('Primero tiene que elegir');
      P.result = payload.result === 'tomo' ? 'tomo' : 'cumplio';
      return;
    }
    if (act === 'next') {
      if (!isHost && byId !== P.targetId) fail('Pasa el anfitrión o el jugador');
      return next(room);
    }
    fail('Acción no válida');
  }
}

// avanza solo si todos los conectados ya respondieron
function checkProgress(room) {
  const P = room.party;
  if (!P || P.revealed) return;
  const box = P.game === 'yonunca' ? P.answers : P.game === 'masprobable' ? P.votes : null;
  if (!box) return;
  const ids = onlineIds(room);
  if (ids.length && ids.every((id) => id in box)) P.revealed = true;
}

function onRemove(room, id) {
  const P = room.party;
  if (!P) return;
  if (P.game === 'yonunca') {
    delete P.answers[id];
    checkProgress(room);
  }
  if (P.game === 'masprobable') {
    delete P.votes[id];
    for (const [v, t] of Object.entries(P.votes)) if (t === id) delete P.votes[v];
    checkProgress(room);
  }
  if (P.game === 'verdad') {
    P.queue = P.queue.filter((x) => x !== id);
    if (P.targetId === id) next(room);
  }
  if (P.game === 'mayormenor') {
    P.queue = P.queue.filter((x) => x !== id);
    if (P.targetId === id) nextTurn(room, P);
  }
  if (P.game === 'ruleta' && P.targetId === id) P.targetId = null;
}

function view(room, meId) {
  const P = room.party;
  if (!P) return null;
  const v = { game: P.game, n: P.n };
  if (P.game === 'ruleta') Object.assign(v, { targetId: P.targetId, text: P.text });
  if (P.game === 'yonunca') {
    Object.assign(v, {
      text: P.text,
      revealed: P.revealed,
      answeredCount: Object.keys(P.answers).length,
      onlineCount: onlineIds(room).length,
      myAnswer: meId in P.answers ? P.answers[meId] : null,
      yes: P.revealed ? Object.keys(P.answers).filter((id) => P.answers[id]) : null,
    });
  }
  if (P.game === 'verdad') Object.assign(v, { targetId: P.targetId, choice: P.choice, text: P.text, result: P.result });
  if (P.game === 'masprobable') {
    const tally = {};
    if (P.revealed) for (const t of Object.values(P.votes)) tally[t] = (tally[t] || 0) + 1;
    const max = Math.max(0, ...Object.values(tally));
    Object.assign(v, {
      text: P.text,
      revealed: P.revealed,
      votedCount: Object.keys(P.votes).length,
      onlineCount: onlineIds(room).length,
      myVote: P.votes[meId] || null,
      votes: P.revealed ? P.votes : null,
      tally: P.revealed ? tally : null,
      losers: P.revealed && max > 0 ? Object.keys(tally).filter((id) => tally[id] === max) : [],
    });
  }
  if (P.game === 'mayormenor') Object.assign(v, { targetId: P.targetId, card: P.card, pot: P.pot, last: P.last });
  return v;
}

module.exports = { GAMES, LEVELS, PartyError, start, action, checkProgress, onRemove, view };
