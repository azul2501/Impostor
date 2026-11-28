// Palabras por categoría. Agrega o quita las que quieras.
const CATEGORIES = {
  basket: {
    name: 'Basket',
    words: [
      'Triple', 'Doble', 'Tiro libre', 'Rebote', 'Asistencia', 'Tapón', 'Clavada', 'Alley-oop', 'Pick and roll',
      'Crossover', 'Tablero', 'Aro', 'Red', 'Losa deportiva', 'Zona pintada', 'Línea de tres', 'Falta técnica',
      'Pasos', 'Doble dribling', 'Base', 'Escolta', 'Alero', 'Pívot', 'Tiempo muerto', 'Bandeja',
      'Contraataque', 'Defensa en zona', 'Marca personal', 'Buzzer beater', 'Triple doble', 'MVP', 'Draft',
      'Bocina', 'Reloj de posesión', 'Banca', 'NBA', 'LeBron James', 'Michael Jordan', 'Stephen Curry',
      'Kobe Bryant', 'Lakers', 'Chicago Bulls', 'Golden State', 'Space Jam', 'Zapatillas de basket',
      'Pelota de basket', 'Uno contra uno', 'Veintiuno', 'Lanzamiento en suspensión', 'Mano caliente',
    ],
  },
  dota: {
    name: 'Dota 2',
    words: [
      'Pudge', 'Invoker', 'Axe', 'Crystal Maiden', 'Anti-Mage', 'Juggernaut', 'Phantom Assassin', 'Sniper',
      'Drow Ranger', 'Lion', 'Lina', 'Shadow Fiend', 'Techies', 'Earthshaker', 'Tiny', 'Riki', 'Slark',
      'Faceless Void', 'Tinker', 'Zeus', 'Windranger', 'Mirana', 'Sven', 'Bristleback', 'Meepo', 'Rubick',
      'Io', 'Storm Spirit', 'Ogre Magi', 'Witch Doctor', 'Spectre', 'Medusa', 'Legion Commander',
      'Blink Dagger', 'Black King Bar', 'Aghanim', 'Divine Rapier', 'Tango', 'Ward', 'Smoke', 'Pergamino de TP',
      'Roshan', 'Aegis', 'Courier', 'Rampage', 'Ancient', 'Barracas', 'Farmear', 'Gankear', 'Stackear',
      'Last hit', 'Denegar', 'Feeder', 'Mid', 'Carry', 'Support', 'The International', 'Rosh pit', 'Buyback',
    ],
  },
  situaciones: {
    name: 'Situaciones',
    words: [
      'Cine', 'Chocolatada', 'Navidad', 'Película de terror', 'Casa de un amigo', 'Metropolitano', 'Tren', 'Bus',
      'Lugar laboral', 'Batalla de TikTok', 'Matrimonio', 'Quinceañero', 'Velorio', 'Baby shower', 'Año Nuevo',
      'Fiesta de promo', 'Pollada', 'Parrillada', 'Playa en verano', 'Hospital', 'Comisaría', 'Discoteca',
      'Karaoke', 'Gimnasio', 'Cabina de internet', 'Concierto', 'Aeropuerto', 'Supermercado', 'Mercado',
      'Peluquería', 'Banco', 'Universidad', 'Examen final', 'Primera cita', 'Entrevista de trabajo', 'Mudanza',
      'Corte de luz', 'Cumpleaños sorpresa', 'Halloween', 'Fiestas Patrias', 'Misa', 'Colectivo', 'Juerga en la azotea',
      'Viaje a provincia', 'Campamento', 'Pichanga del domingo', 'Ascensor', 'Reunión por Zoom', 'Partido de basket',
      'Torneo de Dota', 'Fila del banco', 'Taxi a las 3 a. m.',
    ],
  },
  internet: {
    name: 'Internet y TikTok',
    words: [
      'Live', 'Stream', 'Twitch', 'Kick', 'Donación', 'Meme', 'Sticker de WhatsApp', 'Grupo de WhatsApp',
      'Audio de 5 minutos', 'Estado de WhatsApp', 'Historia de Instagram', 'Reel', 'Influencer', 'Filtro', 'Trend',
      'Baile viral', 'Clip', 'Funa', 'Spam', 'Bot', 'Hacker', 'Contraseña del wifi', 'Netflix compartido',
      'Spotify', 'Discord', 'Steam', 'Lag', 'Ping', 'Rage quit', 'AFK', 'GG', 'Noob', 'Pro player',
      'Captura de pantalla', 'Visto sin responder', 'Doble check azul', 'Emoji', 'Selfie', 'Batalla de TikTok',
      'Regalo en el live', 'Subtítulos automáticos', 'Comentario fijado', 'Cuenta fake', 'Cancelado',
    ],
  },
  comida: {
    name: 'Comida peruana',
    words: [
      'Ceviche', 'Lomo saltado', 'Ají de gallina', 'Anticucho', 'Causa limeña', 'Pollo a la brasa',
      'Papa a la huancaína', 'Rocoto relleno', 'Chicharrón', 'Pan con chicharrón', 'Tamal', 'Humita',
      'Arroz con pato', 'Seco de res', 'Tacu tacu', 'Chaufa', 'Tallarín saltado', 'Salchipapa',
      'Picarones', 'Suspiro a la limeña', 'Mazamorra morada', 'Arroz con leche', 'Chicha morada',
      'Inca Kola', 'Pisco sour', 'Leche de tigre', 'Jalea', 'Tiradito', 'Parihuela', 'Chupe de camarones',
      'Carapulcra', 'Pachamanca', 'Cuy chactado', 'Juane', 'Tacacho', 'Butifarra', 'Triple',
      'Choclo con queso', 'Cancha', 'Turrón de Doña Pepa', 'Alfajor', 'Churro', 'Emoliente',
      'Caldo de gallina', 'Sopa seca', 'Olluquito', 'Adobo', 'Sanguchito de pavo', 'Mostrito', 'Chifa',
    ],
  },
  lugares: {
    name: 'Lugares del Perú',
    words: [
      'Miraflores', 'Barranco', 'Centro de Lima', 'Gamarra', 'Larcomar', 'Callao', 'Chorrillos',
      'Machu Picchu', 'Cusco', 'Arequipa', 'Huacachina', 'Paracas', 'Máncora', 'Lago Titicaca',
      'Iquitos', 'Trujillo', 'Chiclayo', 'Huancayo', 'Puno', 'Ayacucho', 'Nazca', 'Kuélap',
      'Plaza de Armas', 'Estadio Nacional', 'Parque de la Reserva', 'Circuito Mágico del Agua',
      'Parque Kennedy', 'Costa Verde', 'Puente de los Suspiros', 'Mercado de Surquillo', 'Polvos Azules',
      'Jockey Plaza', 'Mega Plaza', 'Plaza Norte', 'Rímac', 'San Isidro', 'Surco', 'La Victoria',
      'Punta Hermosa', 'Asia', 'Ancón', 'Lunahuaná', 'Chosica', 'Vía Expresa', 'Metropolitano',
      'Tren eléctrico', 'Huaca Pucllana', 'Cerro San Cristóbal', 'Aeropuerto Jorge Chávez', 'Combi',
    ],
  },
  famosos: {
    name: 'Famosos',
    words: [
      'Paolo Guerrero', 'Jefferson Farfán', 'Claudio Pizarro', 'Gisela Valcárcel', 'Magaly Medina',
      'Gastón Acurio', 'Mario Vargas Llosa', 'Chabuca Granda', 'Susana Baca', 'Eva Ayllón',
      'Christian Meier', 'Yahaira Plasencia', 'Sergio George', 'Lionel Messi', 'Cristiano Ronaldo',
      'Shakira', 'Bad Bunny', 'Taylor Swift', 'Elon Musk', 'Michael Jackson', 'El Chavo del 8',
      'Spiderman', 'Batman', 'Harry Potter', 'Mickey Mouse', 'Bob Esponja', 'Goku', 'Pikachu',
      'Shrek', 'Homero Simpson', 'Mario Bros', 'Darth Vader', 'Messi chiquito', 'La Chola Chabuca',
      'Ricardo Gareca', 'Ernesto Pimentel', 'Melcochita', 'Carlos Alcántara', 'Gian Marco',
      'Juan Diego Flórez', 'Kina Malpartida', 'Gianluca Lapadula', 'Yaco Eskenazi', 'Mr. Bean',
      'Barbie', 'Thor', 'Iron Man', 'Wolverine', 'Dora la Exploradora', 'Bugs Bunny',
    ],
  },
  animales: {
    name: 'Animales',
    words: [
      'Perro', 'Gato', 'Llama', 'Alpaca', 'Vicuña', 'Cuy', 'Cóndor', 'Pingüino', 'Lobo marino',
      'Delfín', 'Tiburón', 'Ballena', 'Pulpo', 'Gallo', 'Pato', 'Paloma', 'Loro', 'Mono',
      'Gorila', 'León', 'Tigre', 'Jaguar', 'Oso', 'Panda', 'Elefante', 'Jirafa', 'Cebra',
      'Caballo', 'Burro', 'Vaca', 'Chancho', 'Oveja', 'Cabra', 'Conejo', 'Ratón', 'Rata',
      'Murciélago', 'Serpiente', 'Cocodrilo', 'Tortuga', 'Rana', 'Sapo', 'Araña', 'Cucaracha',
      'Mosquito', 'Abeja', 'Mariposa', 'Hormiga', 'Caracol', 'Perezoso',
    ],
  },
  objetos: {
    name: 'Objetos',
    words: [
      'Celular', 'Cargador', 'Control remoto', 'Microondas', 'Licuadora', 'Refrigeradora', 'Ventilador',
      'Paraguas', 'Mochila', 'Billetera', 'Llaves', 'Lentes', 'Reloj', 'Audífonos', 'Laptop',
      'Teclado', 'Mouse', 'Almohada', 'Colchón', 'Sábana', 'Toalla', 'Cepillo de dientes', 'Jabón',
      'Shampoo', 'Papel higiénico', 'Escoba', 'Trapeador', 'Balde', 'Tijeras', 'Lapicero', 'Cuaderno',
      'Mesa', 'Silla', 'Sofá', 'Espejo', 'Vela', 'Encendedor', 'Olla', 'Sartén', 'Cuchara',
      'Tenedor', 'Taper', 'Botella', 'Pelota', 'Bicicleta', 'Patineta', 'Guitarra', 'Cajón peruano',
      'Hamaca', 'Chancletas',
    ],
  },
  profesiones: {
    name: 'Profesiones',
    words: [
      'Doctor', 'Enfermera', 'Dentista', 'Profesor', 'Policía', 'Bombero', 'Abogado', 'Ingeniero',
      'Programador', 'Arquitecto', 'Cocinero', 'Mozo', 'Bartender', 'Taxista', 'Cobrador de combi',
      'Piloto', 'Azafata', 'Astronauta', 'Futbolista', 'Árbitro', 'Cantante', 'Actor', 'Payaso',
      'Mago', 'Periodista', 'Fotógrafo', 'Youtuber', 'Streamer', 'Influencer', 'Peluquero',
      'Barbero', 'Carpintero', 'Gasfitero', 'Electricista', 'Albañil', 'Panadero', 'Carnicero',
      'Heladero', 'Vendedor ambulante', 'Seguridad', 'Cajero', 'Contador', 'Psicólogo', 'Veterinario',
      'Jardinero', 'Pescador', 'Agricultor', 'Cartero', 'Delivery', 'Sacerdote',
    ],
  },
  jerga: {
    name: 'Jerga peruana',
    words: [
      'Chamba', 'Jato', 'Pata', 'Causa', 'Bacán', 'Chévere', 'Huachafo', 'Pituco', 'Floro',
      'Jugador', 'Calato', 'Choche', 'Tombo', 'Chela', 'Jama', 'Germa', 'Flaca', 'Chibolo',
      'Tío', 'Yara', 'Paltearse', 'Chapar', 'Achorado', 'Misio', 'Lenteja', 'Monse', 'Pendejo',
      'Sapo', 'Cabro', 'Chancón', 'Taba', 'Mitra', 'Ñoba', 'Asado', 'Bamba', 'Bravazo',
      'Cachuelo', 'Calabaza', 'Chancar', 'Choro', 'Gileo', 'Joda', 'Luca', 'Mancha', 'Palta',
      'Piña', 'Roche', 'Tono', 'Trampa', 'Wasap',
    ],
  },
  futbol: {
    name: 'Fútbol',
    words: [
      'Alianza Lima', 'Universitario', 'Sporting Cristal', 'Selección peruana', 'Mundial', 'Copa América',
      'Libertadores', 'Clásico', 'Penal', 'Tiro libre', 'Córner', 'Offside', 'Tarjeta roja',
      'Tarjeta amarilla', 'VAR', 'Arquero', 'Defensa', 'Delantero', 'Volante', 'Capitán',
      'Hinchada', 'Barra brava', 'Estadio', 'Camiseta', 'Chimpunes', 'Canilleras', 'Silbato',
      'Gol olímpico', 'Chalaca', 'Huacha', 'Caño', 'Taquito', 'Pichanga', 'Fulbito', 'Cancha sintética',
      'Real Madrid', 'Barcelona', 'Boca Juniors', 'River Plate', 'Champions League', 'Balón de Oro',
      'Autogol', 'Tiempo extra', 'Mano', 'Expulsión', 'Fichaje', 'Entrenador', 'Banca', 'Repechaje',
      'Eliminatorias',
    ],
  },
};

// Mezclas: opciones que eligen al azar entre varias categorías
const MIXES = {
  patas: { name: '🏀 Mix de los patas', categories: ['basket', 'dota', 'situaciones', 'internet'] },
};

function categoryList() {
  return Object.entries(CATEGORIES).map(([id, c]) => ({ id, name: c.name }));
}

function mixList() {
  return Object.entries(MIXES).map(([id, m]) => ({ id, name: m.name }));
}

// acepta 'random', un id de mezcla o un id de categoría; devuelve una categoría concreta
function resolveCategory(choice) {
  const pool = choice === 'random' ? Object.keys(CATEGORIES) : MIXES[choice] ? MIXES[choice].categories : [choice];
  return pool[Math.floor(Math.random() * pool.length)];
}

function isValidChoice(choice) {
  return choice === 'random' || !!MIXES[choice] || !!CATEGORIES[choice];
}

// usedSet: Set de palabras ya usadas en la sala. Si se acaban, se reinicia esa categoría.
function pickWord(categoryId, usedSet) {
  const cat = CATEGORIES[categoryId];
  if (!cat) throw new Error('Categoría no existe');
  let pool = cat.words.filter((w) => !usedSet.has(w));
  if (pool.length === 0) {
    cat.words.forEach((w) => usedSet.delete(w));
    pool = cat.words.slice();
  }
  const word = pool[Math.floor(Math.random() * pool.length)];
  usedSet.add(word);
  return word;
}

module.exports = { CATEGORIES, MIXES, categoryList, mixList, resolveCategory, isValidChoice, pickWord };
