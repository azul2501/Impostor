const crypto = require('crypto');
const party = require('./party');
const { CATEGORIES, categoryList, mixList, resolveCategory, isValidChoice, pickWord } = require('./words');

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 20;
const HOST_GRACE_MS = 20000; // si el anfitrión se desconecta, esperamos esto antes de pasar el mando

class GameError extends Error {}
const fail = (msg) => {
  throw new GameError(msg);
};

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

// Acepta errores de tipeo pequeños: 1 letra en palabras de 5+, 2 en palabras de 9+
function guessMatches(guess, word) {
  const g = normalize(guess);
  const w = normalize(word);
  if (!g) return false;
  if (g === w) return true;
  const tolerance = w.length >= 9 ? 2 : w.length >= 5 ? 1 : 0;
  return levenshtein(g, w) <= tolerance;
}

function cleanName(name) {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  if (!n) fail('Ponte un nombre, pe');
  return n;
}

class Room {
  constructor(code, { onChange = () => {}, timers = { setTimeout, clearTimeout } } = {}) {
    this.code = code;
    this.onChange = onChange;
    this.timers = timers;
    this.players = new Map(); // id -> player
    this.hostId = null;
    this.phase = 'lobby'; // lobby | party | reveal | clues | voting | eliminated | guess | result
    this.settings = { game: 'impostor', level: 'suave', category: 'patas', impostors: 1, hint: true, revealRole: true, lastChance: true };
    this.round = null;
    this.roundNumber = 0;
    this.usedWords = new Set();
    this.hostTimer = null;
    this.lastActivity = Date.now();
    this.notice = null; // mensaje corto para todos (ej. "Se fue el impostor")
  }

  touch() {
    this.lastActivity = Date.now();
  }

  // ---------- jugadores ----------
  addPlayer(name, socketId) {
    if (this.players.size >= MAX_PLAYERS) fail('La sala está llena');
    let base = cleanName(name);
    let finalName = base;
    let n = 2;
    const taken = () => [...this.players.values()].some((p) => p.name.toLowerCase() === finalName.toLowerCase());
    while (taken()) finalName = `${base} ${n++}`;

    const id = crypto.randomUUID();
    this.players.set(id, {
      id,
      name: finalName,
      socketId,
      online: true,
      score: 0,
      inRound: false,
      sober: false, // 'no tomo'
      joinedAt: Date.now(),
    });
    if (!this.hostId) this.hostId = id;
    this.touch();
    return id;
  }

  getPlayer(id) {
    const p = this.players.get(id);
    if (!p) fail('No estás en esta sala');
    return p;
  }

  reconnect(id, socketId) {
    const p = this.getPlayer(id);
    p.socketId = socketId;
    p.online = true;
    if (id === this.hostId) this.clearHostTimer();
    if (!this.hostOnline()) this.transferHost();
    this.touch();
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.online = false;
    p.socketId = null;
    if (id === this.hostId) this.startHostTimer();
    if (this.phase === 'party') party.checkProgress(this);
    else this.checkProgress();
  }

  hostOnline() {
    const h = this.players.get(this.hostId);
    return !!(h && h.online);
  }

  startHostTimer() {
    this.clearHostTimer();
    this.hostTimer = this.timers.setTimeout(() => {
      this.hostTimer = null;
      if (!this.hostOnline()) {
        this.transferHost();
        this.onChange(this);
      }
    }, HOST_GRACE_MS);
  }

  clearHostTimer() {
    if (this.hostTimer) {
      this.timers.clearTimeout(this.hostTimer);
      this.hostTimer = null;
    }
  }

  transferHost(preferredId) {
    const candidates = [...this.players.values()]
      .filter((p) => p.online && p.id !== this.hostId)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    const next = (preferredId && this.players.get(preferredId)) || candidates[0];
    if (next) {
      this.hostId = next.id;
      this.clearHostTimer();
    } else if (!this.players.has(this.hostId)) {
      this.hostId = null;
    }
  }

  requireHost(id) {
    if (id !== this.hostId) fail('Solo el anfitrión puede hacer eso');
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    if (id === this.hostId) {
      this.transferHost();
      if (!this.players.has(this.hostId)) this.hostId = this.players.size ? [...this.players.keys()][0] : null;
    }

    if (this.phase === 'party') {
      party.onRemove(this, id);
      this.touch();
      return;
    }
    const r = this.round;
    if (r && p.inRound && this.phase !== 'lobby' && this.phase !== 'result') {
      if (r.impostorIds.includes(id) && r.alive.has(id)) {
        // se fue un impostor que seguía en juego: se cancela la partida
        this.round = null;
        this.phase = 'lobby';
        for (const q of this.players.values()) q.inRound = false;
        this.notice = `${p.name} era el impostor y se fue. Partida cancelada.`;
        return;
      }
      r.alive.delete(id);
      r.order = r.order.filter((x) => x !== id);
      r.ready.delete(id);
      delete r.votes[id];
      for (const [voter, target] of Object.entries(r.votes)) if (target === id) delete r.votes[voter];
      if (this.phase === 'guess' && r.expelledId === id) this.finish('caught');
      else if (this.phase !== 'guess' && !this.checkWin(null)) this.checkProgress();
    }
    this.touch();
  }

  kick(byId, targetId) {
    this.requireHost(byId);
    if (byId === targetId) fail('No te puedes botar a ti mismo');
    this.getPlayer(targetId);
    this.removePlayer(targetId);
  }

  makeHost(byId, targetId) {
    this.requireHost(byId);
    const t = this.getPlayer(targetId);
    if (!t.online) fail('Ese jugador está desconectado');
    this.hostId = targetId;
    this.clearHostTimer();
  }

  // ---------- configuración ----------
  updateSettings(byId, s = {}) {
    this.requireHost(byId);
    if (this.phase !== 'lobby' && this.phase !== 'result') fail('Vuelve al lobby para cambiar esto');
    if (s.category !== undefined) {
      if (!isValidChoice(s.category)) fail('Categoría no existe');
      this.settings.category = s.category;
    }
    if (s.impostors !== undefined) {
      const n = parseInt(s.impostors, 10);
      if (!(n >= 1 && n <= 3)) fail('Impostores: entre 1 y 3');
      this.settings.impostors = n;
    }
    if (s.game !== undefined) {
      if (!party.GAMES[s.game]) fail('Juego no existe');
      this.settings.game = s.game;
    }
    if (s.level !== undefined) {
      if (!party.LEVELS[s.level]) fail('Nivel no existe');
      this.settings.level = s.level;
    }
    for (const k of ['hint', 'revealRole', 'lastChance']) if (s[k] !== undefined) this.settings[k] = !!s[k];
    this.touch();
  }

  // con N jugadores, los impostores tienen que ser menos que los inocentes
  maxImpostorsFor(n) {
    return Math.max(1, Math.floor((n - 1) / 2));
  }

  // ---------- partida ----------
  inRoundIds() {
    return [...this.players.values()].filter((p) => p.inRound).map((p) => p.id);
  }

  isAlive(id) {
    return !!(this.round && this.round.alive.has(id));
  }

  activeIds() {
    // vivos y conectados: los que cuentan para avanzar
    return [...this.players.values()].filter((p) => p.inRound && p.online && this.isAlive(p.id)).map((p) => p.id);
  }

  makeOrder() {
    const r = this.round;
    const order = shuffle([...r.alive]);
    // que el impostor no empiece dando la pista
    if (r.impostorIds.includes(order[0])) {
      const i = order.findIndex((x) => !r.impostorIds.includes(x));
      if (i > 0) [order[0], order[i]] = [order[i], order[0]];
    }
    return order;
  }

  startRound(byId) {
    this.requireHost(byId);
    if (this.phase !== 'lobby' && this.phase !== 'result') fail('Ya hay una partida en curso');
    if (this.phase === 'result') this.applyDelta();

    const online = [...this.players.values()].filter((p) => p.online);
    const min = party.GAMES[this.settings.game].min;
    if (online.length < min) fail(`Se necesitan al menos ${min} jugadores conectados`);

    if (this.settings.game !== 'impostor') {
      this.round = null;
      for (const p of this.players.values()) p.inRound = false;
      this.phase = 'party';
      this.notice = null;
      party.start(this, this.settings.game);
      this.touch();
      return;
    }

    const numImpostors = Math.min(this.settings.impostors, this.maxImpostorsFor(online.length));
    const categoryId = resolveCategory(this.settings.category);
    const word = pickWord(categoryId, this.usedWords);

    for (const p of this.players.values()) p.inRound = p.online;
    const ids = online.map((p) => p.id);

    this.roundNumber++;
    this.round = {
      number: this.roundNumber,
      categoryId,
      word,
      impostorIds: shuffle(ids).slice(0, numImpostors),
      alive: new Set(ids),
      turn: 1, // vuelta de pistas + votación
      order: [],
      ready: new Set(),
      votes: {},
      last: null, // resultado de la última votación
      history: [], // [{turn, id|null, wasImpostor}]
      expelledId: null,
      guess: null,
      outcome: null,
      delta: {},
      accepted: false,
    };
    this.round.order = this.makeOrder();
    this.phase = 'reveal';
    this.notice = null;
    this.touch();
  }

  setReady(id) {
    if (this.phase !== 'reveal') return;
    const p = this.getPlayer(id);
    if (!p.inRound) fail('Estás mirando esta partida');
    this.round.ready.add(id);
    this.checkProgress();
  }

  startClues(byId) {
    this.requireHost(byId);
    if (this.phase !== 'reveal') fail('No se puede ahora');
    this.phase = 'clues';
  }

  startVoting(byId) {
    this.requireHost(byId);
    if (this.phase !== 'clues' && this.phase !== 'reveal') fail('No se puede ahora');
    this.round.votes = {};
    this.phase = 'voting';
  }

  // después de una eliminación (o empate), otra vuelta de pistas
  nextTurn(byId) {
    this.requireHost(byId);
    if (this.phase !== 'eliminated') fail('No se puede ahora');
    const r = this.round;
    r.turn++;
    r.votes = {};
    r.last = null;
    r.order = this.makeOrder();
    this.phase = 'clues';
    this.touch();
  }

  vote(id, targetId) {
    if (this.phase !== 'voting') fail('No es momento de votar');
    const p = this.getPlayer(id);
    if (!p.inRound) fail('Estás mirando esta partida');
    if (!this.isAlive(id)) fail('Ya te botaron, solo miras 💀');
    if (!this.isAlive(targetId)) fail('Ese jugador ya no está en juego');
    if (targetId === id) fail('No puedes votar por ti mismo, sapo');
    this.round.votes[id] = targetId;
    this.checkProgress();
  }

  closeVoting(byId) {
    this.requireHost(byId);
    if (this.phase !== 'voting') fail('No hay votación abierta');
    this.resolveVotes();
  }

  checkProgress() {
    const active = this.activeIds();
    if (!this.round || active.length === 0) return;
    if (this.phase === 'reveal' && active.every((id) => this.round.ready.has(id))) {
      this.phase = 'clues';
    } else if (this.phase === 'voting' && active.every((id) => this.round.votes[id])) {
      this.resolveVotes();
    }
  }

  tally() {
    const counts = {};
    for (const t of Object.values(this.round.votes)) counts[t] = (counts[t] || 0) + 1;
    return counts;
  }

  resolveVotes() {
    const r = this.round;
    const counts = this.tally();
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const tie = entries.length === 0 || (entries.length > 1 && entries[0][1] === entries[1][1]);
    const id = tie ? null : entries[0][0];
    const wasImpostor = !!id && r.impostorIds.includes(id);

    r.last = { turn: r.turn, id, tie, wasImpostor, votes: { ...r.votes }, tally: counts };
    r.history.push({ turn: r.turn, id, wasImpostor });
    if (id) r.alive.delete(id);

    if (!this.checkWin(id)) this.phase = 'eliminated';
    this.touch();
  }

  // revisa si terminó la partida. lastId = el que acaban de botar (si hubo)
  checkWin(lastId) {
    const r = this.round;
    const impAlive = r.impostorIds.filter((x) => r.alive.has(x)).length;
    const innAlive = r.alive.size - impAlive;
    if (impAlive === 0) {
      if (this.settings.lastChance && lastId && r.impostorIds.includes(lastId)) {
        r.expelledId = lastId;
        this.phase = 'guess';
      } else {
        this.finish('caught');
      }
      return true;
    }
    if (impAlive >= innAlive) {
      this.finish('survived');
      return true;
    }
    return false;
  }

  submitGuess(id, text) {
    if (this.phase !== 'guess') fail('No es momento de adivinar');
    if (id !== this.round.expelledId) fail('Solo el impostor atrapado adivina');
    const guess = String(text || '').trim().slice(0, 40);
    if (!guess) fail('Escribe una palabra');
    this.round.guess = guess;
    this.finish(guessMatches(guess, this.round.word) ? 'guessed' : 'caught');
  }

  skipGuess(byId) {
    this.requireHost(byId);
    if (this.phase !== 'guess') fail('No se puede ahora');
    this.finish('caught');
  }

  acceptGuess(byId) {
    this.requireHost(byId);
    if (this.phase !== 'result' || this.round.outcome !== 'caught' || !this.round.guess) fail('No hay respuesta que aceptar');
    this.round.accepted = true;
    this.finish('guessed');
  }

  // outcome: caught (ganan inocentes) | guessed | survived (ganan impostores)
  finish(outcome) {
    const r = this.round;
    r.outcome = outcome;
    r.delta = {};
    if (outcome === 'caught') {
      for (const id of this.inRoundIds()) if (!r.impostorIds.includes(id)) r.delta[id] = 1;
    } else {
      for (const id of r.impostorIds) if (this.players.has(id)) r.delta[id] = 2;
      if (outcome === 'guessed' && r.expelledId) r.delta[r.expelledId] = 3;
    }
    this.phase = 'result';
    this.touch();
  }

  applyDelta() {
    if (!this.round || this.round.applied) return;
    for (const [id, pts] of Object.entries(this.round.delta)) {
      const p = this.players.get(id);
      if (p) p.score += pts;
    }
    this.round.applied = true;
  }

  backToLobby(byId) {
    this.requireHost(byId);
    if (this.phase === 'result') this.applyDelta();
    else if (this.phase !== 'lobby' && this.phase !== 'party') this.notice = 'El anfitrión canceló la partida.';
    this.phase = 'lobby';
    this.party = null;
    this.round = null;
    for (const p of this.players.values()) p.inRound = false;
  }

  // el anfitrión cambia de juego y a todos los manda directo
  switchGame(byId, game) {
    this.requireHost(byId);
    if (!party.GAMES[game]) fail('Juego no existe');
    if (this.round && !['lobby', 'result'].includes(this.phase)) fail('Termina la partida del Impostor primero');
    if (this.phase === 'result') this.applyDelta();
    this.settings.game = game;
    this.round = null;
    this.party = null;
    for (const p of this.players.values()) p.inRound = false;
    if (game === 'impostor') {
      this.phase = 'lobby';
      return;
    }
    this.phase = 'lobby';
    this.startRound(byId);
  }

  partyAction(id, act, payload) {
    this.getPlayer(id);
    try {
      party.action(this, id, act, payload);
    } catch (e) {
      if (e instanceof party.PartyError) fail(e.message);
      throw e;
    }
    this.touch();
  }

  setSober(id, sober) {
    this.getPlayer(id).sober = !!sober;
  }

  resetScores(byId) {
    this.requireHost(byId);
    if (this.phase !== 'lobby') fail('Solo en el lobby');
    for (const p of this.players.values()) p.score = 0;
  }

  // ---------- lo que ve cada jugador ----------
  viewFor(id) {
    const me = this.players.get(id);
    const r = this.round;
    const inResult = this.phase === 'result';
    const showRoles = inResult || this.settings.revealRole;
    const players = [...this.players.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        online: p.online,
        score: p.score,
        inRound: p.inRound,
        sober: p.sober,
        alive: this.isAlive(p.id),
        ready: !!(r && r.ready.has(p.id)),
        voted: !!(r && r.votes[p.id]),
      }));

    let secret = null;
    if (r && me) {
      if (!me.inRound) secret = { role: 'spectator' };
      else if (r.impostorIds.includes(id))
        secret = { role: 'impostor', category: this.settings.hint ? CATEGORIES[r.categoryId].name : null };
      else secret = { role: 'player', word: r.word, category: CATEGORIES[r.categoryId].name };
    }

    const hideRole = (e) => (e && !showRoles ? { ...e, wasImpostor: undefined } : e);

    let round = null;
    if (r) {
      round = {
        number: r.number,
        turn: r.turn,
        order: r.order.filter((x) => r.alive.has(x)),
        votesCount: Object.keys(r.votes).length,
        activeCount: this.activeIds().length,
        myVote: r.votes[id] || null,
        impostorsLeft: r.impostorIds.filter((x) => r.alive.has(x)).length,
        last: this.phase === 'eliminated' || this.phase === 'guess' || inResult ? hideRole(r.last) : null,
        history: r.history.map(hideRole),
        expelledId: this.phase === 'guess' || inResult ? r.expelledId : null,
      };
      if (!showRoles) delete round.impostorsLeft;
      if (inResult) {
        Object.assign(round, {
          word: r.word,
          category: CATEGORIES[r.categoryId].name,
          impostorIds: r.impostorIds,
          guess: r.guess,
          outcome: r.outcome,
          accepted: r.accepted,
          delta: r.delta,
        });
      }
    }

    return {
      code: this.code,
      me: id,
      hostId: this.hostId,
      phase: this.phase,
      players,
      settings: this.settings,
      maxImpostors: this.maxImpostorsFor(players.filter((p) => p.online).length),
      minPlayers: party.GAMES[this.settings.game].min,
      categories: categoryList(),
      mixes: mixList(),
      games: Object.entries(party.GAMES).map(([id, g]) => ({ id, name: g.name, min: g.min })),
      levels: Object.entries(party.LEVELS).map(([id, name]) => ({ id, name })),
      party: this.phase === 'party' ? party.view(this, id) : null,
      secret,
      round,
      notice: this.notice,
    };
  }
}

module.exports = { Room, GameError, guessMatches, normalize, MIN_PLAYERS };
