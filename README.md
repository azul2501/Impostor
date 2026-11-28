# 🕵️ El Impostor — ¿Quién es el pendejo?

Sala de juegos para los patas, cada uno desde su celular. 100% gratis, sin API keys.

En el lobby el anfitrión elige el juego:

- **🕵️ El Impostor** (mín. 3)
- **🎡 Ruleta chupística** (mín. 2): gira y al que le toca le sale un castigo. Gira el anfitrión o al que le tocó.
- **🙊 Yo nunca nunca** (mín. 2): los que sí lo hicieron aprietan "Yo sí" y toman. Se revela quiénes fueron.
- **🔥 Verdad o shot** (mín. 2): por turnos, verdad o reto. Si no cumples, tomas. Niveles suave y picante.
- **🫵 ¿Quién es más probable?** (mín. 3): todos votan por un pata; el más votado toma (empate: toman todos los empatados).
- **🃏 Mayor o menor** (mín. 2): adivina si la siguiente carta es mayor o menor. Si aciertas, el pozo sube; si fallas, te tomas el pozo.

El anfitrión puede **cambiar de juego en cualquier momento** (botón 🔄) y a todos les cambia la pantalla al instante. Todos entran con el mismo link de la sala.

Cada jugador puede marcar **💧 Yo no tomo** y cambia los tragos por retos o agua.

Los textos de los juegos para tomar están en `src/party-content.js`.

## Cómo se juega

1. Uno crea la sala y comparte el código (o el link).
2. Todos entran con su apodo (mínimo 3).
3. A cada uno le llega una palabra secreta... menos al impostor.
4. **Vuelta de pistas:** por turnos, cada uno dice una palabra relacionada en voz alta.
5. **Votación:** el más votado sale. Si hay empate, no sale nadie.
6. Se repite (misma palabra) hasta que:
   - **Ganan los inocentes:** botan a todos los impostores. Si está activada la *última chance*, el último impostor botado puede adivinar la palabra y si le atina, gana él.
   - **Gana el impostor:** quedan tantos impostores como inocentes (ej. 1 contra 1).

Los botados se quedan mirando pero ya no votan. El anfitrión elige si se revela o no si el botado era impostor.

**Puntos:** si ganan los inocentes, +1 a cada inocente. Si gana el impostor, +2 (o +3 si lo agarraron y adivinó).

## Correr en tu compu

```bash
npm install
npm start        # http://localhost:3000
npm test         # pruebas de la lógica del juego
```

**Probar solo:** abre `http://localhost:3000` en 3 pestañas o más. En localhost cada pestaña cuenta como un jugador distinto. Con F12 → ícono de celular ves cómo se ve en móvil.

Para probar con celulares en tu misma red WiFi, entra desde el celular a `http://IP-DE-TU-PC:3000`.

## Subir a Render (gratis)

1. En [render.com](https://render.com) → **New → Web Service** → conecta este repo.
2. Configura:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
3. Deploy. Te da un link tipo `https://el-impostor.onrender.com`.

**Para que no se duerma:** en el plan gratis Render apaga el servidor tras ~15 min sin uso (el primero en entrar espera ~30–50 s). Si quieres evitarlo, crea un monitor gratis en [UptimeRobot](https://uptimerobot.com) que haga ping a `https://TU-APP.onrender.com/health` cada 5 minutos.

## Agregar palabras

Edita `src/words.js`. Cada categoría tiene un `name` y una lista de `words`. Puedes crear categorías nuevas (ej. chistes internos del grupo) copiando una existente.

## Estructura

```
src/server.js   servidor Express + Socket.io (salas en memoria)
src/game.js     reglas del juego (rondas, votos, puntos, reconexión)
src/words.js    palabras por categoría
public/         la app que se abre en el celular
test/           pruebas
```

## Detalles

- **Reconexión:** si alguien bloquea el celular o se le va la señal, vuelve a su lugar solo (se guarda en el navegador).
- **Anfitrión:** si se desconecta más de 20 s, el mando pasa al siguiente. También puede pasarlo a mano (👑) o botar gente (✕).
- **Pantalla:** mientras juegas, la app intenta que el celular no se bloquee.
- Si alguien entra a mitad de ronda, mira y juega desde la siguiente.
