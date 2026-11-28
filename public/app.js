/* global io */
(() => {
  const socket = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  const $app = document.getElementById('app');
  const $conn = document.getElementById('conn');
  const $toast = document.getElementById('toast');

  const SESSION_KEY = 'impostor_session';
  const NAME_KEY = 'impostor_name';

  let S = null; // estado que manda el servidor
  let lastPhase = null;
  let busy = false;
  let holding = false; // mantiene visible la carta secreta
  document.addEventListener('pointerup', () => (holding = false));
  document.addEventListener('pointercancel', () => (holding = false));

  // ---------- utilidades ----------
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // En localhost cada pestaña es un jugador distinto (para probar solo).
  // En el celular se guarda en localStorage para sobrevivir si se cierra el navegador.
  const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
  const store = IS_LOCAL ? sessionStorage : localStorage;
  const getSession = () => {
    try { return JSON.parse(store.getItem(SESSION_KEY)); } catch { return null; }
  };
  const setSession = (v) => {
    try { v ? store.setItem(SESSION_KEY, JSON.stringify(v)) : store.removeItem(SESSION_KEY); } catch {}
  };
  const getName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
  const setName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch {} };

  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2600);
  }

  function emit(event, payload = {}) {
    return new Promise((resolve) => {
      if (!socket.connected) {
        toast('Sin conexión, espera un toque…');
        return resolve({ ok: false });
      }
      socket.timeout(8000).emit(event, payload, (err, res) => {
        if (err) {
          toast('El servidor no responde, intenta otra vez');
          return resolve({ ok: false });
        }
        if (!res.ok && res.error) toast(res.error);
        resolve(res);
      });
    });
  }

  const player = (id) => S && S.players.find((p) => p.id === id);
  const nameOf = (id) => (player(id) ? player(id).name : '¿?');
  const isHost = () => S && S.hostId === S.me;
  const me = () => player(S.me);
  const amDead = () => S.round && me().inRound && !me().alive;
  const deadBanner = () => (amDead() ? `<div class="notice">💀 Ya te botaron. Solo miras, no votas.</div>` : '');

  // ---------- frases para palteados ----------
  const ROASTS = {
    caught: [
      '¡Te agarraron, pendejo! 🫵',
      'Floro nivel principiante.',
      'Más obvio que cobrador diciendo "hay sitio".',
      'Se te vio el roche desde Chosica.',
      'Ni tu mamá te cree, causa.',
    ],
    guessed: [
      'Lo agarraron, pero el pendejo se la sabía. 😎',
      'Calabaza pero con suerte.',
      'Le salió la jugada al muy pendejo.',
    ],
    survived: [
      'El impostor los paseó a todos. 😈',
      'Detectives de Gamarra, ustedes.',
      'Qué grupo más manya, ¡los floreó bonito!',
      'Se botaron entre ustedes solitos. 🤦',
    ],
    elimInnocent: [
      'Era inocente. El impostor se está muriendo de risa.',
      'Pobre causa, lo botaron por las puras.',
      'Bien hecho, genios. 👏',
    ],
    elimImpostor: ['¡Cayó uno! Pero todavía hay otro suelto. 👀', 'Uno menos. Ojo que queda otro pendejo.'],
    elimUnknown: ['¿Era o no era? 🤐 Sigan jugando.', 'Nadie sabe si le atinaron. 🤐'],
    tie: ['Empate. Nadie sale, siguen palteados.', 'Ni para ponerse de acuerdo sirven, causas.'],
  };
  const roastFor = (outcome, n) => {
    const list = ROASTS[outcome] || [''];
    return list[n % list.length];
  };

  // ---------- pantalla siempre prendida mientras juegas ----------
  let wakeLock = null;
  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      }
    } catch {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (S) keepAwake();
      if (!socket.connected) socket.connect();
    }
  });

  // ---------- pantallas ----------
  // lista de juegos para la pantalla de inicio (antes de entrar a una sala)
  const HOME_GAMES = [
    { id: 'impostor', emoji: '🕵️', name: 'El Impostor', min: 3, desc: 'Todos tienen la palabra menos uno. Boten al pendejo.' },
    { id: 'ruleta', emoji: '🎡', name: 'Ruleta chupística', min: 2, desc: 'Gira y al que le toca, castigo.' },
    { id: 'yonunca', emoji: '🙊', name: 'Yo nunca nunca', min: 2, desc: 'Los que sí lo hicieron, toman.' },
    { id: 'verdad', emoji: '🔥', name: 'Verdad o shot', min: 2, desc: 'Verdad o reto. Si no cumples, tomas.' },
    { id: 'masprobable', emoji: '🫵', name: '¿Quién es más probable?', min: 3, desc: 'Votan por un pata. El más votado toma.' },
    { id: 'mayormenor', emoji: '🃏', name: 'Mayor o menor', min: 2, desc: 'Adivina la carta o te tomas el pozo.' },
  ];

  function viewHome() {
    const params = new URLSearchParams(location.search);
    const code = (params.get('sala') || '').toUpperCase();
    const joinBox = `
      <div class="card">
        <h2>¿Ya tienen sala?</h2>
        <input id="code" class="code" maxlength="4" placeholder="ABCD" value="${esc(code)}" autocomplete="off" />
        <button data-action="join">Entrar a la sala</button>
      </div>`;
    return `
      <div class="center" style="font-size:3rem;margin-top:8px">🕵️🍻</div>
      <h1 class="center">El Impostor</h1>
      <p class="tagline center">¿Quién es el pendejo?</p>
      <div class="card">
        <label for="name">Tu apodo</label>
        <input id="name" maxlength="16" placeholder="Ej. Perra" value="${esc(getName())}" autocomplete="off" style="margin:0" />
      </div>
      ${code ? joinBox : ''}
      <h2 style="margin-top:6px">${code ? 'O crea una sala nueva' : 'Elige un juego y crea la sala'}</h2>
      <div class="home-games">
        ${HOME_GAMES.map(
          (g) => `<button class="game-card" data-action="create" data-id="${g.id}">
            <span class="ge">${g.emoji}</span>
            <span class="gt">${esc(g.name)}</span>
            <span class="gd">${esc(g.desc)}</span>
            <span class="gm">mín. ${g.min}</span>
          </button>`
        ).join('')}
      </div>
      <p class="muted small center">Puedes cambiar de juego cuando quieras dentro de la sala.</p>
      ${code ? '' : joinBox}
    `;
  }

  function viewPlayers({ showScore = true, hostTools = false, status } = {}) {
    return `<ul class="players">${S.players
      .map((p) => {
        const host = p.id === S.hostId ? ' 👑' : '';
        const you = p.id === S.me ? ' <span class="tag">(tú)</span>' : '';
        const st = status ? status(p) : '';
        const tools =
          hostTools && isHost() && p.id !== S.me
            ? `<button class="mini secondary" data-action="makeHost" data-id="${p.id}" title="Hacer anfitrión">👑</button>
               <button class="mini secondary" data-action="kick" data-id="${p.id}" title="Botar">✕</button>`
            : '';
        return `<li>
          <span class="dot ${p.online ? '' : 'off'}"></span>
          <span class="name">${S.round && p.inRound && !p.alive ? '💀 ' : ''}${esc(p.name)}${host}${you}${p.sober ? ' 💧' : ''}</span>
          ${st}
          ${showScore ? `<span class="score">${p.score}</span>` : ''}
          ${tools}
        </li>`;
      })
      .join('')}</ul>`;
  }

  function viewNotice() {
    return S.notice ? `<div class="notice">${esc(S.notice)}</div>` : '';
  }

  const GAME_INFO = {
    impostor: 'Todos tienen la palabra menos el impostor. Den pistas y boten al pendejo.',
    ruleta: 'Gira la ruleta: al que le toca, le sale un castigo. Gira el anfitrión o al que le tocó.',
    yonunca: 'Sale una frase. Los que sí lo hicieron, toman. Y todos ven quiénes fueron.',
    verdad: 'Por turnos: verdad o reto. Si no cumples, tomas.',
    masprobable: 'Sale una pregunta y todos votan por un pata. El más votado toma.',
    mayormenor: '¿La siguiente carta es mayor o menor? Si fallas, tomas todo el pozo.',
  };

  function viewGamePicker() {
    const cur = S.settings.game;
    if (!isHost()) {
      const g = S.games.find((x) => x.id === cur);
      return `<div class="card"><h2>${esc(g.name)}</h2><p class="muted" style="margin:0">${esc(GAME_INFO[cur])}</p></div>`;
    }
    return `<div class="card">
      <h2>¿A qué jugamos?</h2>
      <div class="games">${S.games
        .map((g) => `<button class="${g.id === cur ? '' : 'secondary'}" data-action="setGame" data-id="${g.id}">${esc(g.name)}</button>`)
        .join('')}</div>
      <p class="muted small" style="margin:4px 0 0">${esc(GAME_INFO[cur])}</p>
    </div>`;
  }

  function viewSober() {
    return `<div class="card toggle" style="margin-bottom:14px">
      <span>💧 Yo no tomo <span class="tag">(cambio tragos por retos o agua)</span></span>
      <input type="checkbox" data-sober="1" ${me().sober ? 'checked' : ''} />
    </div>`;
  }

  function viewLobby() {
    const online = S.players.filter((p) => p.online).length;
    const host = isHost();
    const catName =
      S.settings.category === 'random'
        ? '🎲 Aleatoria'
        : ([...S.mixes, ...S.categories].find((c) => c.id === S.settings.category) || {}).name;
    const impOptions = Array.from({ length: 3 }, (_, i) => i + 1)
      .map((n) => `<option value="${n}" ${S.settings.impostors === n ? 'selected' : ''} ${n > S.maxImpostors ? 'disabled' : ''}>${n}</option>`)
      .join('');

    const settings = host
      ? `
        <label for="cat">Categoría</label>
        <select id="cat" data-setting="category">
          <option value="random" ${S.settings.category === 'random' ? 'selected' : ''}>🎲 Aleatoria</option>
          ${S.mixes.map((m) => `<option value="${m.id}" ${S.settings.category === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          ${S.categories.map((c) => `<option value="${c.id}" ${S.settings.category === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <label for="imp">Impostores</label>
        <select id="imp" data-setting="impostors">${impOptions}</select>
        <div class="toggle">
          <span>El impostor ve la categoría</span>
          <input type="checkbox" data-setting="hint" ${S.settings.hint ? 'checked' : ''} />
        </div>
        <div class="toggle">
          <span>Revelar si el botado era impostor</span>
          <input type="checkbox" data-setting="revealRole" ${S.settings.revealRole ? 'checked' : ''} />
        </div>
        <div class="toggle">
          <span>Última chance: el impostor atrapado adivina</span>
          <input type="checkbox" data-setting="lastChance" ${S.settings.lastChance ? 'checked' : ''} />
        </div>`
      : `
        <p style="margin:0 0 6px">Categoría: <b>${esc(catName)}</b></p>
        <p style="margin:0 0 6px">Impostores: <b>${S.settings.impostors}</b></p>
        <p style="margin:0 0 6px">Pista de categoría al impostor: <b>${S.settings.hint ? 'Sí' : 'No'}</b></p>
        <p style="margin:0 0 6px">Revelar rol del botado: <b>${S.settings.revealRole ? 'Sí' : 'No'}</b></p>
        <p style="margin:0">Última chance del impostor: <b>${S.settings.lastChance ? 'Sí' : 'No'}</b></p>`;

    return `
      ${viewNotice()}
      <div class="card center">
        <div class="muted small">Código de sala</div>
        <div class="codebox">${esc(S.code)}</div>
        <button class="secondary" data-action="share">📲 Compartir link</button>
      </div>
      <div class="card">
        <h2>Jugadores (${online})</h2>
        ${viewPlayers({ hostTools: true })}
      </div>
      ${viewGamePicker()}
      ${S.settings.game === 'impostor' ? `<div class="card"><h2>Reglas</h2>${settings}</div>` : ''}
      ${S.settings.game === 'verdad' ? viewLevel() : ''}
      ${S.settings.game !== 'impostor' ? viewSober() : ''}
      ${
        host
          ? `<button data-action="start" ${online < S.minPlayers ? 'disabled' : ''}>
               ${online < S.minPlayers ? `Faltan ${S.minPlayers - online} para empezar` : '¡Empezar! 🕵️'}
             </button>
             <button class="ghost" data-action="resetScores">Reiniciar puntos</button>`
          : `<p class="center muted">Esperando que ${esc(nameOf(S.hostId))} empiece…</p>`
      }
      <button class="ghost" data-action="leave">Salir de la sala</button>
    `;
  }

  function viewLevel() {
    if (!isHost()) {
      const l = S.levels.find((x) => x.id === S.settings.level);
      return `<div class="card"><p style="margin:0">Nivel: <b>${esc(l.name)}</b></p></div>`;
    }
    return `<div class="card">
      <label for="lvl">Nivel</label>
      <select id="lvl" data-setting="level" style="margin:0">${S.levels
        .map((l) => `<option value="${l.id}" ${S.settings.level === l.id ? 'selected' : ''}>${esc(l.name)}</option>`)
        .join('')}</select>
    </div>`;
  }

  // ---------- juegos para tomar ----------
  let spinUntil = 0;
  let spinSeen = 0;
  let spinTimer = null;

  function soberNote(id) {
    const p = player(id);
    return p && p.sober ? `<p class="center small muted" style="margin:8px 0 0">💧 ${esc(p.name)} no toma: cambia los tragos por un reto o agua</p>` : '';
  }

  function partyHeader() {
    const g = S.games.find((x) => x.id === S.party.game);
    return `<h2 class="center">${esc(g.name)}</h2>`;
  }

  let showSwitcher = false;
  function viewSwitcher() {
    if (!isHost()) return '';
    if (!showSwitcher) return `<button class="secondary" data-action="toggleSwitcher">Cambiar juego 🔄</button>`;
    return `<div class="card">
      <h2>Cambiar a…</h2>
      <div class="games">${S.games
        .map((g) => `<button class="${g.id === S.settings.game ? '' : 'secondary'}" data-action="switchGame" data-id="${g.id}">${esc(g.name)}</button>`)
        .join('')}</div>
      <button class="ghost" data-action="toggleSwitcher" style="margin-top:8px">Cancelar</button>
    </div>`;
  }

  function partyFooter() {
    return `${viewSwitcher()}
      ${isHost() ? `<button class="ghost" data-action="endParty">Volver al lobby</button>` : ''}
      <div class="card" style="margin-top:8px">${viewPlayers({ showScore: false })}</div>`;
  }

  function viewRuleta() {
    const P = S.party;
    const canSpin = isHost() || P.targetId === S.me;
    const spinning = Date.now() < spinUntil;
    let body;
    if (spinning) {
      body = `<div class="spinner" style="font-size:3rem">🎡</div><div class="big" id="wheelName">…</div>`;
    } else if (!P.targetId) {
      body = `<div class="emoji">🎡</div><div class="hint">${esc(nameOf(S.hostId))} gira primero</div>`;
    } else {
      body = `<div class="hint">Le tocó a</div>
        <div class="big">${esc(nameOf(P.targetId))}${P.targetId === S.me ? ' (tú)' : ''}</div>
        <div style="font-size:1.25rem;font-weight:700;margin-top:10px">${esc(P.text)}</div>
        ${soberNote(P.targetId)}`;
    }
    return `
      ${partyHeader()}
      <div class="secret shown" style="touch-action:auto">${body}</div>
      ${canSpin ? `<button data-action="spin" ${spinning ? 'disabled' : ''}>Girar 🎡</button>` : `<p class="center muted">Gira ${esc(nameOf(P.targetId))} o el anfitrión</p>`}
      ${partyFooter()}`;
  }

  function viewYoNunca() {
    const P = S.party;
    let body;
    if (!P.revealed) {
      body = `
        <div class="row">
          <button class="${P.myAnswer === true ? '' : 'secondary'}" data-action="answer" data-id="yes">Yo sí 🍺</button>
          <button class="${P.myAnswer === false ? '' : 'secondary'}" data-action="answer" data-id="no">Yo no 😇</button>
        </div>
        <p class="center muted">${P.answeredCount}/${P.onlineCount} respondieron · nadie ve tu respuesta hasta el final</p>
        ${isHost() ? `<button class="secondary" data-action="reveal">Revelar ya</button>` : ''}`;
    } else {
      const yes = P.yes.map((id) => `${esc(nameOf(id))}${player(id) && player(id).sober ? ' 💧' : ''}`);
      body = `
        <div class="card center">
          ${
            yes.length
              ? `<div class="muted">Toman 🍺</div><div style="font-size:1.5rem;font-weight:900;margin-top:6px">${yes.join(', ')}</div>`
              : `<div style="font-size:1.4rem;font-weight:800">Nadie. Puro santito 😇</div>`
          }
        </div>
        ${isHost() ? `<button data-action="partyNext">Siguiente ➡️</button>` : `<p class="center muted">${esc(nameOf(S.hostId))} pasa a la siguiente</p>`}`;
    }
    return `
      ${partyHeader()}
      <div class="secret shown" style="min-height:180px;touch-action:auto"><div class="big" style="font-size:1.6rem">${esc(P.text)}</div></div>
      ${body}
      ${partyFooter()}`;
  }

  function viewVerdad() {
    const P = S.party;
    const mine = P.targetId === S.me;
    const canMark = isHost() || mine;
    const level = S.levels.find((x) => x.id === S.settings.level);
    let body;
    if (!P.choice) {
      body = mine
        ? `<div class="hint">Te toca 🫵</div><div class="big">¿Verdad o reto?</div>`
        : `<div class="hint">Le toca a</div><div class="big">${esc(nameOf(P.targetId))}</div><div class="hint">está eligiendo…</div>`;
    } else {
      body = `<div class="hint">${esc(nameOf(P.targetId))} · ${P.choice === 'reto' ? '🎯 Reto' : '🗣️ Verdad'}</div>
        <div class="big" style="font-size:1.5rem">${esc(P.text)}</div>`;
    }
    let buttons = '';
    if (!P.choice && mine) {
      buttons = `<div class="row">
        <button data-action="choose" data-id="verdad">🗣️ Verdad</button>
        <button data-action="choose" data-id="reto">🎯 Reto</button>
      </div>`;
    } else if (P.choice && !P.result && canMark) {
      buttons = `<div class="row">
        <button data-action="mark" data-id="cumplio">Cumplió ✅</button>
        <button class="secondary" data-action="mark" data-id="tomo">Mejor toma 🍺</button>
      </div>`;
    } else if (P.result) {
      buttons = `<div class="card center" style="font-size:1.2rem;font-weight:800">${
        P.result === 'cumplio' ? '✅ Cumplió, ¡bien ahí!' : `🍺 ${esc(nameOf(P.targetId))} prefirió tomar, cobarde`
      }${P.result === 'tomo' ? soberNote(P.targetId) : ''}</div>
      ${canMark ? `<button data-action="partyNext">Siguiente ➡️</button>` : ''}`;
    } else if (P.choice && !canMark) {
      buttons = `<p class="center muted">Si no cumple, toma 🍺</p>`;
    }
    return `
      ${partyHeader()}
      <p class="center muted small" style="margin-top:-6px">Nivel ${esc(level.name)}</p>
      <div class="secret shown" style="touch-action:auto">${body}</div>
      ${buttons}
      ${partyFooter()}`;
  }

  function viewMasProbable() {
    const P = S.party;
    let body;
    if (!P.revealed) {
      const others = S.players.filter((p) => p.id !== S.me);
      body = `<div class="votes">${others
        .map(
          (p) => `<button data-action="mpVote" data-id="${p.id}" class="${P.myVote === p.id ? 'selected' : ''}">${
            P.myVote === p.id ? '👉 ' : ''
          }${esc(p.name)}</button>`
        )
        .join('')}</div>
        <p class="center muted">${P.votedCount}/${P.onlineCount} votaron · los votos se ven al final</p>
        ${isHost() ? `<button class="secondary" data-action="reveal">Revelar ya</button>` : ''}`;
    } else {
      const losers = P.losers.map((id) => `${esc(nameOf(id))}${player(id) && player(id).sober ? ' 💧' : ''}`);
      const max = Math.max(1, ...Object.values(P.tally));
      const rows = Object.entries(P.tally)
        .sort((a, b) => b[1] - a[1])
        .map(([t, n]) => {
          const voters = Object.entries(P.votes).filter(([, x]) => x === t).map(([v]) => esc(nameOf(v))).join(', ');
          return `<li style="display:block"><div class="row"><span class="name">${esc(nameOf(t))}</span><span class="score">${n}</span></div>
            <div class="bar" style="width:${(n / max) * 100}%"></div><div class="tag">${voters}</div></li>`;
        })
        .join('');
      body = `
        <div class="card center">
          ${losers.length ? `<div class="muted">Toma${losers.length > 1 ? 'n' : ''} 🍺</div><div style="font-size:1.5rem;font-weight:900;margin-top:6px">${losers.join(', ')}</div>` : 'Nadie votó 🙄'}
        </div>
        ${rows ? `<div class="card"><ul class="players">${rows}</ul></div>` : ''}
        ${isHost() ? `<button data-action="partyNext">Siguiente ➡️</button>` : `<p class="center muted">${esc(nameOf(S.hostId))} pasa a la siguiente</p>`}`;
    }
    return `
      ${partyHeader()}
      <div class="secret shown" style="min-height:160px;touch-action:auto"><div class="big" style="font-size:1.5rem">${esc(P.text)}</div></div>
      ${body}
      ${partyFooter()}`;
  }

  const CARD_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  function viewCard(c, small = false) {
    if (!c) return '';
    const red = c.suit === '♥' || c.suit === '♦';
    return `<span class="pcard ${small ? 'small' : ''}" style="color:${red ? '#e63946' : '#111'}">${CARD_LABEL[c.v] || c.v}${c.suit}</span>`;
  }

  function viewMayorMenor() {
    const P = S.party;
    const mine = P.targetId === S.me;
    let last = '';
    if (P.last) {
      const L = P.last;
      const who = esc(nameOf(L.playerId));
      const msg = {
        bien: `✅ ${who} le atinó`,
        mal: `❌ ${who} falló: toma ${L.drinks} 🍺`,
        igual: `🟰 ¡Salió igual! Toman todos 🍻`,
      }[L.outcome];
      last = `<div class="card center">
        <div class="tag">${who} dijo ${L.guess === 'mayor' ? '⬆️ mayor' : '⬇️ menor'}</div>
        <div style="margin:8px 0">${viewCard(L.prev, true)} → ${viewCard(L.card, true)}</div>
        <div style="font-weight:800;font-size:1.15rem">${msg}</div>
        ${L.outcome === 'mal' ? soberNote(L.playerId) : ''}
      </div>`;
    }
    return `
      ${partyHeader()}
      ${last}
      <div class="secret shown" style="touch-action:auto">
        <div class="hint">Carta actual</div>
        ${viewCard(P.card)}
        <div class="hint" style="margin-top:6px">Pozo: <b style="color:var(--accent2)">${P.pot} 🍺</b></div>
      </div>
      <p class="center" style="font-weight:700">${mine ? 'Te toca 🫵 ¿La siguiente es…?' : `Le toca a ${esc(nameOf(P.targetId))}`}</p>
      ${
        mine || isHost()
          ? `<div class="row">
              <button data-action="mmGuess" data-id="mayor">⬆️ Mayor</button>
              <button data-action="mmGuess" data-id="menor">⬇️ Menor</button>
            </div>`
          : ''
      }
      ${partyFooter()}`;
  }

  function viewParty() {
    return {
      ruleta: viewRuleta,
      yonunca: viewYoNunca,
      verdad: viewVerdad,
      masprobable: viewMasProbable,
      mayormenor: viewMayorMenor,
    }[S.party.game]();
  }

  // animación de la ruleta: cambia nombres rápido y luego muestra el resultado
  function maybeSpin() {
    if (!S || S.phase !== 'party' || S.party.game !== 'ruleta') return;
    const n = S.party.n;
    if (n > 1 && n !== spinSeen) {
      const first = spinSeen === 0;
      spinSeen = n;
      if (first) return; // al entrar o reconectar no animar
      spinUntil = Date.now() + 2200;
      clearInterval(spinTimer);
      const names = S.players.filter((p) => p.online).map((p) => p.name);
      let i = 0;
      spinTimer = setInterval(() => {
        const el = document.getElementById('wheelName');
        if (el) el.textContent = names[i++ % names.length];
        if (Date.now() >= spinUntil) {
          clearInterval(spinTimer);
          if (navigator.vibrate) navigator.vibrate(120);
          render();
        }
      }, 90);
    } else if (n === 1) {
      spinSeen = 1;
    }
  }

  function viewSecret(compact = false) {
    const s = S.secret;
    if (!s) return '';
    const isImp = s.role === 'impostor';
    const back = isImp
      ? `<div class="emoji">😈</div>
         <div class="big">ERES EL IMPOSTOR</div>
         <div class="hint">${s.category ? `Categoría: ${esc(s.category)}` : 'Sin pistas, a florear'}</div>`
      : `<div class="hint">${esc(s.category)}</div>
         <div class="big">${esc(s.word)}</div>`;
    return `
      <div class="secret ${isImp ? 'impostor' : ''} ${compact ? 'compact' : ''}" id="secret">
        <div class="front">
          <div class="emoji">🤫</div>
          <div class="hint">Mantén presionado para ver tu palabra</div>
          <div class="hint small">Que nadie te sapee</div>
        </div>
        <div class="back">${back}</div>
      </div>`;
  }

  function viewSpectator() {
    return `
      <div class="card center">
        <div class="spinner">👀</div>
        <h2>Partida en curso</h2>
        <p class="muted">Entras en la siguiente partida. Mientras, mira cómo se palteán.</p>
      </div>
      <div class="card">${viewPlayers()}</div>
      <button class="ghost" data-action="leave">Salir de la sala</button>`;
  }

  function hostCancel() {
    return isHost() ? `<button class="ghost" data-action="lobby">Cancelar partida</button>` : '';
  }

  function viewReveal() {
    const r = S.round;
    const ready = me().ready;
    const inRound = S.players.filter((p) => p.inRound);
    const readyCount = inRound.filter((p) => p.ready).length;
    return `
      <h2 class="center">Partida ${r.number}</h2>
      ${viewSecret()}
      ${
        ready
          ? `<button class="secondary" disabled>Esperando a los demás (${readyCount}/${inRound.length})</button>`
          : `<button data-action="ready">Ya la vi ✅</button>`
      }
      <div class="card">
        ${viewPlayers({
          showScore: false,
          status: (p) => (p.inRound ? (p.ready ? '<span class="check">✓</span>' : '<span class="tag">mirando…</span>') : ''),
        })}
      </div>
      ${isHost() ? `<button class="ghost" data-action="startClues">Saltar a las pistas</button>` : ''}
      ${hostCancel()}`;
  }

  function viewClues() {
    const r = S.round;
    return `
      <h2 class="center">Vuelta ${r.turn} · Den sus pistas 🗣️</h2>
      ${deadBanner()}
      <p class="center muted" style="margin-top:-6px">Una palabra cada uno, en este orden:</p>
      <div class="card">
        <ol class="order">${r.order.map((id) => `<li>${esc(nameOf(id))}${id === S.me ? ' (tú)' : ''}</li>`).join('')}</ol>
      </div>
      ${viewSecret(true)}
      ${
        isHost()
          ? `<button data-action="startVoting">¡A votar! 🗳️</button>`
          : `<p class="center muted">Cuando terminen, ${esc(nameOf(S.hostId))} abre la votación.</p>`
      }
      ${hostCancel()}`;
  }

  function viewVoting() {
    const r = S.round;
    const candidates = S.players.filter((p) => p.inRound && p.alive && p.id !== S.me);
    const list = amDead()
      ? ''
      : `<div class="votes">
        ${candidates
          .map(
            (p) => `<button data-action="vote" data-id="${p.id}" class="${r.myVote === p.id ? 'selected' : ''}">
              ${r.myVote === p.id ? '👉 ' : ''}${esc(p.name)}${p.online ? '' : ' <span class="tag">(desconectado)</span>'}
            </button>`
          )
          .join('')}
      </div>`;
    return `
      <h2 class="center">Vuelta ${r.turn} · ¿Quién es el pendejo? 🫵</h2>
      ${deadBanner()}
      <p class="center muted" style="margin-top:-6px">${r.votesCount}/${r.activeCount} votaron${amDead() ? '' : ' · puedes cambiar tu voto'}</p>
      ${list}
      <p class="center muted small">El más votado sale. Si hay empate, no sale nadie.</p>
      ${isHost() ? `<button class="secondary" data-action="closeVoting">Cerrar votación</button>` : ''}
      ${hostCancel()}`;
  }

  function viewTally(last) {
    const maxVotes = Math.max(1, ...Object.values(last.tally));
    const rows = Object.entries(last.tally)
      .sort((a, b) => b[1] - a[1])
      .map(([target, n]) => {
        const voters = Object.entries(last.votes).filter(([, t]) => t === target).map(([v]) => esc(nameOf(v))).join(', ');
        return `<li style="display:block">
          <div class="row"><span class="name">${esc(nameOf(target))}</span><span class="score">${n}</span></div>
          <div class="bar" style="width:${(n / maxVotes) * 100}%"></div>
          <div class="tag">${voters}</div>
        </li>`;
      })
      .join('');
    return rows ? `<ul class="players">${rows}</ul>` : '<p class="muted">Nadie votó 🙄</p>';
  }

  function viewEliminated() {
    const r = S.round;
    const last = r.last;
    let headline, roastKey;
    if (last.tie) {
      headline = 'Empate 🤝 No sale nadie';
      roastKey = 'tie';
    } else {
      headline = `Botaron a ${esc(nameOf(last.id))}`;
      roastKey = last.wasImpostor === undefined ? 'elimUnknown' : last.wasImpostor ? 'elimImpostor' : 'elimInnocent';
    }
    const role =
      last.tie || last.wasImpostor === undefined
        ? ''
        : last.wasImpostor
        ? `<p class="center" style="font-size:1.3rem;font-weight:800;margin:0">¡Era impostor! 😈</p>`
        : `<p class="center" style="font-size:1.3rem;font-weight:800;margin:0">Era inocente 😇</p>`;
    const alive = S.players.filter((p) => p.inRound && p.alive).length;
    return `
      <div class="headline">${headline}</div>
      ${role}
      <p class="roast">${esc(roastFor(roastKey, r.number + r.turn))}</p>
      <div class="card">
        <h2>Votos de la vuelta ${last.turn}</h2>
        ${viewTally(last)}
      </div>
      <div class="card">
        <h2>Siguen en juego (${alive})</h2>
        ${viewPlayers({ showScore: false })}
      </div>
      ${
        isHost()
          ? `<button data-action="nextTurn">Siguiente vuelta ➡️</button>`
          : `<p class="center muted">Esperando que ${esc(nameOf(S.hostId))} siga…</p>`
      }
      ${hostCancel()}`;
  }

  function viewGuess() {
    const r = S.round;
    if (r.expelledId === S.me) {
      return `
        <div class="card center">
          <div style="font-size:3rem">😬</div>
          <h2>Te agarraron, pendejo</h2>
          <p class="muted">Última chance: si adivinas la palabra, igual ganas.</p>
          <input id="guess" placeholder="¿Cuál era la palabra?" maxlength="40" autocomplete="off" />
          <button data-action="guess">Adivinar</button>
        </div>`;
    }
    return `
      <div class="card center">
        <div class="spinner">🤔</div>
        <h2>${esc(nameOf(r.expelledId))} era el impostor</h2>
        <p class="muted">Ahora está intentando adivinar la palabra…</p>
      </div>
      ${isHost() ? `<button class="secondary" data-action="skipGuess">Saltar (no responde)</button>` : ''}`;
  }

  function viewResult() {
    const r = S.round;
    const groupWins = r.outcome === 'caught';
    const sub = {
      caught: '',
      guessed: `Lo agarraron, pero adivinó la palabra${r.accepted ? ' (aceptada por el anfitrión)' : ''}`,
      survived: 'Quedaron tantos impostores como inocentes',
    }[r.outcome];
    const impNames = r.impostorIds.map((id) => esc(nameOf(id))).join(', ');

    const history = r.history
      .map(
        (h) => `<li><span class="tag" style="min-width:64px">Vuelta ${h.turn}</span>
          <span class="name">${h.id ? `${esc(nameOf(h.id))} ${h.wasImpostor ? '😈' : '😇'}` : 'Empate, nadie salió'}</span></li>`
      )
      .join('');

    const board = S.players
      .map((p) => ({ ...p, plus: r.delta[p.id] || 0 }))
      .sort((a, b) => b.score + b.plus - (a.score + a.plus))
      .map(
        (p) => `<li><span class="dot ${p.online ? '' : 'off'}"></span>
          <span class="name">${esc(p.name)}${r.impostorIds.includes(p.id) ? ' 😈' : ''}</span>
          ${p.plus ? `<span class="plus">+${p.plus}</span>` : ''}
          <span class="score">${p.score + p.plus}</span></li>`
      )
      .join('');

    return `
      <div class="headline">${groupWins ? '¡Agarraron al impostor! 🎉' : '¡Ganó el impostor! 😈'}</div>
      ${sub ? `<p class="center muted" style="margin:0 0 6px">${sub}</p>` : ''}
      <p class="roast">${esc(roastFor(r.outcome, r.number))}</p>
      <div class="card">
        <p class="reveal-word">La palabra era <b>${esc(r.word)}</b></p>
        <p class="center muted small" style="margin:0">${esc(r.category)} · ${r.impostorIds.length > 1 ? 'Impostores' : 'Impostor'}: ${impNames}</p>
        ${r.guess ? `<p class="center small" style="margin:8px 0 0">El impostor dijo: <b>"${esc(r.guess)}"</b></p>` : ''}
      </div>
      ${history ? `<div class="card"><h2>Quién salió</h2><ul class="players">${history}</ul></div>` : ''}
      ${r.last ? `<div class="card"><h2>Última votación</h2>${viewTally(r.last)}</div>` : ''}
      <div class="card">
        <h2>Puntos</h2>
        <ul class="players">${board}</ul>
      </div>
      ${
        isHost()
          ? `<button data-action="start">Otra partida 🔁</button>
             <button class="secondary" data-action="lobby">Volver al lobby</button>
             ${viewSwitcher()}
             ${r.outcome === 'caught' && r.guess ? `<button class="ghost" data-action="acceptGuess">Su respuesta vale (aceptar)</button>` : ''}`
          : `<p class="center muted">Esperando que ${esc(nameOf(S.hostId))} siga…</p>`
      }`;
  }

  function render() {
    // conservar lo que estabas escribiendo
    const saved = {};
    $app.querySelectorAll('input[id]').forEach((el) => {
      if (el.type !== 'checkbox') saved[el.id] = el.value;
    });
    const focused = document.activeElement && document.activeElement.id;

    let html;
    if (!S) html = viewHome();
    else if (S.phase === 'party') html = viewParty();
    else if (S.round && S.phase !== 'lobby' && !me().inRound) html = viewSpectator();
    else {
      html = {
        lobby: viewLobby,
        reveal: viewReveal,
        clues: viewClues,
        voting: viewVoting,
        eliminated: viewEliminated,
        guess: viewGuess,
        result: viewResult,
      }[S.phase]();
    }
    $app.innerHTML = html;

    for (const [id, v] of Object.entries(saved)) {
      const el = document.getElementById(id);
      if (el && v) el.value = v;
    }
    if (focused) {
      const el = document.getElementById(focused);
      if (el && el.tagName === 'INPUT') el.focus();
    }
    bindSecret();

    if (S && S.phase !== lastPhase) {
      if (S.phase === 'reveal' && navigator.vibrate) navigator.vibrate(150);
      window.scrollTo(0, 0);
      lastPhase = S.phase;
    }
  }

  function bindSecret() {
    const card = document.getElementById('secret');
    if (!card) return;
    // si llega una actualización mientras lo mantienes presionado, sigue visible
    if (holding) card.classList.add('shown');
    const show = (e) => {
      e.preventDefault();
      holding = true;
      card.classList.add('shown');
    };
    const hide = () => {
      holding = false;
      card.classList.remove('shown');
    };
    card.addEventListener('pointerdown', show);
    card.addEventListener('pointerup', hide);
    card.addEventListener('pointerleave', hide);
    card.addEventListener('pointercancel', hide);
    card.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- acciones ----------
  async function enterRoom(event, payload) {
    const res = await emit(event, payload);
    if (res.ok) {
      setSession({ code: res.code, playerId: res.playerId });
      history.replaceState(null, '', `/?sala=${res.code}`);
      keepAwake();
    }
    return res;
  }

  function readName() {
    const n = (document.getElementById('name').value || '').trim();
    if (!n) {
      toast('Ponte un apodo primero');
      return null;
    }
    setName(n);
    return n;
  }

  const actions = {
    async create(game) {
      const name = readName();
      if (name) await enterRoom('create', { name, game });
    },
    async join() {
      const name = readName();
      if (!name) return;
      const code = (document.getElementById('code').value || '').trim().toUpperCase();
      if (code.length !== 4) return toast('El código tiene 4 letras');
      await enterRoom('join', { code, name });
    },
    async share() {
      const url = `${location.origin}/?sala=${S.code}`;
      const text = `Entra a jugar El Impostor 🕵️ Sala ${S.code}`;
      if (navigator.share) {
        try { await navigator.share({ title: 'El Impostor', text, url }); } catch {}
      } else {
        try {
          await navigator.clipboard.writeText(`${text}: ${url}`);
          toast('Link copiado 📋');
        } catch {
          toast(url);
        }
      }
    },
    async leave() {
      if (!confirmAction('¿Seguro que te quieres ir?')) return;
      await emit('leave');
      setSession(null);
      S = null;
      lastPhase = null;
      render();
    },
    kick: (id) => confirmAction(`¿Botar a ${nameOf(id)}?`) && emit('kick', { targetId: id }),
    makeHost: (id) => confirmAction(`¿Pasarle el mando a ${nameOf(id)}?`) && emit('makeHost', { targetId: id }),
    start: () => { keepAwake(); return emit('start'); },
    ready: () => emit('ready'),
    startClues: () => emit('startClues'),
    startVoting: () => emit('startVoting'),
    vote: (id) => emit('vote', { targetId: id }),
    closeVoting: () => emit('closeVoting'),
    nextTurn: () => emit('nextTurn'),
    guess() {
      const text = (document.getElementById('guess').value || '').trim();
      if (!text) return toast('Escribe algo, pe');
      return emit('guess', { text });
    },
    skipGuess: () => emit('skipGuess'),
    acceptGuess: () => emit('acceptGuess'),
    lobby: () => (S.phase === 'result' || confirmAction('¿Cancelar la partida?')) && emit('lobby'),
    setGame: (id) => emit('settings', { game: id }),
    toggleSwitcher() {
      showSwitcher = !showSwitcher;
      render();
    },
    async switchGame(id) {
      showSwitcher = false;
      await emit('switchGame', { game: id });
      render();
    },
    mpVote: (id) => emit('party', { action: 'vote', targetId: id }),
    mmGuess: (id) => emit('party', { action: 'guess', guess: id }),
    spin: () => emit('party', { action: 'spin' }),
    answer: (id) => emit('party', { action: 'answer', yes: id === 'yes' }),
    reveal: () => emit('party', { action: 'reveal' }),
    partyNext: () => emit('party', { action: 'next' }),
    choose: (id) => emit('party', { action: 'choose', choice: id }),
    mark: (id) => emit('party', { action: 'result', result: id }),
    endParty: () => emit('lobby'),
    resetScores: () => confirmAction('¿Poner todos los puntos en 0?') && emit('resetScores'),
  };

  // confirm() bloquea; está bien para acciones raras como botar o salir
  function confirmAction(msg) {
    return window.confirm(msg);
  }

  $app.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || busy) return;
    const fn = actions[btn.dataset.action];
    if (!fn) return;
    busy = true;
    try {
      await fn(btn.dataset.id);
    } finally {
      busy = false;
    }
  });

  $app.addEventListener('change', (e) => {
    if (e.target.dataset.sober) return emit('sober', { sober: e.target.checked });
    const el = e.target.closest('[data-setting]');
    if (!el) return;
    const key = el.dataset.setting;
    const value = el.type === 'checkbox' ? el.checked : el.value;
    emit('settings', { [key]: value });
  });

  $app.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'guess') actions.guess();
    else if (e.target.id === 'code') actions.join();
  });

  // ---------- conexión ----------
  socket.on('connect', async () => {
    $conn.classList.add('hidden');
    const sess = getSession();
    if (sess) {
      const res = await emit('rejoin', sess);
      if (!res.ok) {
        setSession(null);
        S = null;
        render();
      }
    }
  });

  socket.on('disconnect', () => {
    if (S) $conn.classList.remove('hidden');
  });

  socket.on('state', (state) => {
    S = state;
    if (S.phase !== 'party') spinSeen = 0;
    maybeSpin();
    render();
  });

  socket.on('kicked', () => {
    setSession(null);
    S = null;
    lastPhase = null;
    render();
    toast('Te botaron de la sala 👋');
  });

  render();
})();
