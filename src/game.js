const crypto = require('crypto');
const { CATEGORIES, categoryList, randomCategoryId, pickWord } = require('./words');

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
    this.phase = 'lobby'; // lobby | reveal | clues | voting | guess | result
    this.settings = { category: 'random', impostors: 1, hint: true };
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
    this.checkProgress();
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

    const r = this.round;
    if (r && p.inRound && this.phase !== 'lobby' && this.phase !== 'result') {
      if (r.impostorIds.includes(id)) {
        // se fue un impostor: se cancela la ronda
        this.round = null;
        this.phase = 'lobby';
        for (const q of this.players.values()) q.inRound = false;
        this.notice = `${p.name} era el impostor y se fue. Ronda cancelada.`;
        return;
      }
      r.order = r.order.filter((x) => x !== id);
      r.ready.delete(id);
      delete r.votes[id];
      for (const [voter, target] of Object.entries(r.votes)) if (target === id) delete r.votes[voter];
      if (this.inRoundIds().length < MIN_PLAYERS) {
        this.round = null;
        this.phase = 'lobby';
        for (const q of this.players.values()) q.inRound = false;
        this.notice = 'Quedan muy pocos jugadores. Ronda cancelada.';
        return;
      }
      this.checkProgress();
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
    if (this.phase !== 'lobby' && this.phase !== 'result') fail('Espera que termine la ronda');
    if (s.category !== undefined) {
      if (s.category !== 'random' && !CATEGORIES[s.category]) fail('Categoría no existe');
      this.settings.category = s.category;
    }
    if (s.impostors !== undefined) {
      const n = parseInt(s.impostors, 10);
      if (!(n >= 1 && n <= 3)) fail('Impostores: entre 1 y 3');
      this.settings.impostors = n;
    }
    if (s.hint !== undefined) this.settings.hint = !!s.hint;
    this.touch();
  }

  maxImpostorsFor(n) {
    return Math.max(1, Math.floor((n - 1) / 2));
  }

  // ---------- ronda ----------
  inRoundIds() {
    return [...this.players.values()].filter((p) => p.inRound).map((p) => p.id);
  }

  activeIds() {
    // jugadores de la ronda que están conectados (los que cuentan para avanzar)
    return [...this.players.values()].filter((p) => p.inRound && p.online).map((p) => p.id);
  }

  startRound(byId) {
    this.requireHost(byId);
    if (this.phase !== 'lobby' && this.phase !== 'result') fail('Ya hay una ronda en curso');
    if (this.phase === 'result') this.applyDelta();

    const online = [...this.players.values()].filter((p) => p.online);
    if (online.length < MIN_PLAYERS) fail(`Se necesitan al menos ${MIN_PLAYERS} jugadores conectados`);

    const numImpostors = Math.min(this.settings.impostors, this.maxImpostorsFor(online.length));
    const categoryId = this.settings.category === 'random' ? randomCategoryId() : this.settings.category;
    const word = pickWord(categoryId, this.usedWords);

    for (const p of this.players.values()) p.inRound = p.online;
    const ids = online.map((p) => p.id);
    const impostorIds = shuffle(ids).slice(0, numImpostors);
    let order = shuffle(ids);
    // que el impostor no empiece dando la pista (sería muy difícil)
    if (impostorIds.includes(order[0])) {
      const firstInnocent = order.findIndex((x) => !impostorIds.includes(x));
      [order[0], order[firstInnocent]] = [order[firstInnocent], order[0]];
    }

    this.roundNumber++;
    this.round = {
      number: this.roundNumber,
      categoryId,
      word,
      impostorIds,
      order,
      ready: new Set(),
      votes: {},
      expelledId: null,
      tie: false,
      guess: null,
      outcome: null,
      delta: {},
      accepted: false,
    };
    this.phase = 'reveal';
    this.notice = null;
    this.touch();
  }

  setReady(id) {
    if (this.phase !== 'reveal') return;
    const p = this.getPlayer(id);
    if (!p.inRound) fail('Estás mirando esta ronda');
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
    this.phase = 'voting';
  }

  vote(id, targetId) {
    if (this.phase !== 'voting') fail('No es momento de votar');
    const p = this.getPlayer(id);
    if (!p.inRound) fail('Estás mirando esta ronda');
    const t = this.players.get(targetId);
    if (!t || !t.inRound) fail('Ese jugador no está en la ronda');
    if (targetId === id) fail('No puedes votar por ti mismo, sapo');
    this.round.votes[id] = targetId;
    this.checkProgress();
  }

  closeVoting(byId) {
    this.requireHost(byId);
    if (this.phase !== 'voting') fail('No hay votación abierta');
    this.resolveVotes();
  }

  // avanza solo cuando todos los conectados ya hicieron su parte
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
    if (entries.length === 0 || (entries.length > 1 && entries[0][1] === entries[1][1])) {
      r.tie = true;
      r.expelledId = null;
      this.finish('tie');
      return;
    }
    r.expelledId = entries[0][0];
    if (r.impostorIds.includes(r.expelledId)) {
      this.phase = 'guess';
    } else {
      this.finish('innocent');
    }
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

  // el anfitrión puede dar por buena una respuesta (por si escribió raro)
  acceptGuess(byId) {
    this.requireHost(byId);
    if (this.phase !== 'result' || this.round.outcome !== 'caught' || !this.round.guess) fail('No hay respuesta que aceptar');
    this.round.accepted = true;
    this.finish('guessed');
  }

  // outcome: caught (gana el grupo) | guessed | innocent | tie (gana el impostor)
  finish(outcome) {
    const r = this.round;
    r.outcome = outcome;
    r.delta = {};
    if (outcome === 'caught') {
      for (const id of r.order) {
        if (!r.impostorIds.includes(id) && r.impostorIds.includes(r.votes[id])) r.delta[id] = 1;
      }
    } else {
      for (const id of r.impostorIds) r.delta[id] = 2;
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
    else if (this.phase !== 'lobby') this.notice = 'El anfitrión canceló la ronda.';
    this.phase = 'lobby';
    this.round = null;
    for (const p of this.players.values()) p.inRound = false;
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
    const players = [...this.players.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        online: p.online,
        score: p.score,
        inRound: p.inRound,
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

    let round = null;
    if (r) {
      round = {
        number: r.number,
        order: r.order,
        votesCount: Object.keys(r.votes).length,
        activeCount: this.activeIds().length,
        myVote: r.votes[id] || null,
        expelledId: this.phase === 'guess' || inResult ? r.expelledId : null,
      };
      if (inResult) {
        Object.assign(round, {
          word: r.word,
          category: CATEGORIES[r.categoryId].name,
          impostorIds: r.impostorIds,
          votes: r.votes,
          tally: this.tally(),
          tie: r.tie,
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
      minPlayers: MIN_PLAYERS,
      categories: categoryList(),
      secret,
      round,
      notice: this.notice,
    };
  }
}

module.exports = { Room, GameError, guessMatches, normalize, MIN_PLAYERS };
