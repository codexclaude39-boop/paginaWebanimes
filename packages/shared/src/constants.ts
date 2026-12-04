export const MAX_ROOM_PLAYERS = 10;

export const DIFFICULTIES = ['easy', 'normal', 'hard', 'expert'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DIFFICULTY_INFO: Record<Difficulty, { label: string; seconds: number; mult: number; color: string; blurb: string }> = {
  easy: { label: 'Fácil', seconds: 20, mult: 1, color: '#34d399', blurb: 'Personajes populares y acontecimientos conocidos.' },
  normal: { label: 'Normal', seconds: 15, mult: 1.25, color: '#38bdf8', blurb: 'Personajes secundarios y detalles menos evidentes.' },
  hard: { label: 'Difícil', seconds: 10, mult: 1.6, color: '#f59e0b', blurb: 'Detalles específicos y distractores muy plausibles.' },
  expert: { label: 'Experto', seconds: 7, mult: 2, color: '#f43f5e', blurb: 'Detalles extremadamente específicos.' },
};

export const GAME_MODES = [
  'character_guess',
  'general',
  'tower',
  'battle',
  'survival',
  'chronology',
  'quote',
  'which_anime',
  'true_false',
  'connections',
] as const;
export type GameMode = (typeof GAME_MODES)[number];

export type QuestionType = 'mcq' | 'tf' | 'order' | 'match';

export interface ModeInfo {
  id: GameMode;
  number: number;
  name: string;
  tagline: string;
  description: string;
  rules: string[];
  scoring: string;
  /** question types the mode consumes */
  types: QuestionType[];
  /** categories accepted for mcq questions (empty = any) */
  categories: string[];
  /** multiplier applied to the base timer */
  timeFactor: number;
  icon: string;
  accent: string;
}

export const MODE_INFO: Record<GameMode, ModeInfo> = {
  character_guess: {
    id: 'character_guess', number: 1, name: 'Adivina el personaje', tagline: 'Pistas progresivas',
    description: 'Identifica al personaje a partir de pistas que se revelan poco a poco: aspecto, poderes, personalidad y relaciones.',
    rules: ['Se revela una pista nueva cada cuarto del tiempo.', 'Puedes responder en cuanto lo sepas.', 'Cuantas menos pistas hayas visto, más puntos.'],
    scoring: 'Puntos × 1 / 0,8 / 0,6 / 0,45 según las pistas reveladas al responder.',
    types: ['mcq'], categories: ['character_clues'], timeFactor: 1.6, icon: '🕵️', accent: '#a78bfa',
  },
  general: {
    id: 'general', number: 2, name: 'Conocimiento general', tagline: 'De todo un poco',
    description: 'Preguntas variadas sobre personajes, argumentos, lugares, organizaciones, habilidades y curiosidades.',
    rules: ['Una pregunta, cuatro opciones, una correcta.', 'Responde antes de que acabe el tiempo.'],
    scoring: 'Base por acierto + bonificación de rapidez limitada + racha.',
    types: ['mcq'], categories: [], timeFactor: 1, icon: '📚', accent: '#38bdf8',
  },
  tower: {
    id: 'tower', number: 3, name: 'Torre de personajes', tagline: 'Sube piso a piso',
    description: 'Cada pregunta es un piso de una torre sobre personajes. La dificultad aumenta a medida que subes.',
    rules: ['Cada acierto te sube un piso.', 'Cada piso multiplica tus puntos (+15 % por piso).', 'Si fallas caes al último rellano (pisos 3, 6, 9…) y pierdes la racha.', 'La dificultad sube por tramos durante la partida.'],
    scoring: 'Puntos × (1 + 0,15 × piso actual).',
    types: ['mcq'], categories: ['character', 'ability', 'relationship', 'character_clues', 'quote'], timeFactor: 1, icon: '🗼', accent: '#f59e0b',
  },
  battle: {
    id: 'battle', number: 4, name: 'Batalla de personajes', tagline: 'Acierta para atacar',
    description: 'Todos empiezan con 100 PV. Cada acierto es un ataque contra los que fallaron. Solo cuentan respuestas verificables.',
    rules: ['Acertar inflige daño (más cuanto más rápido) repartido entre quienes fallaron.', 'Fallar o no responder: recibes el daño de los atacantes.', 'Tres aciertos seguidos cargan el especial: daño ×2.', 'Con 0 PV quedas KO y pasas a espectador.'],
    scoring: 'Puntos normales + 300 por KO conseguido + bonificación por sobrevivir.',
    types: ['mcq'], categories: ['character', 'ability', 'relationship', 'organization', 'event'], timeFactor: 1, icon: '⚔️', accent: '#f43f5e',
  },
  survival: {
    id: 'survival', number: 5, name: 'Supervivencia', tagline: 'Tres vidas',
    description: 'Responde tantas preguntas como puedas. Los errores cuestan vidas y la dificultad no deja de subir.',
    rules: ['Empiezas con 3 vidas.', 'Fallar o no responder resta una vida.', 'Las rachas multiplican tu puntuación.', 'La dificultad sube cada 25 % de la partida.', 'Gana la mayor puntuación; sobrevivir hasta el final da +500.'],
    scoring: 'Puntos con multiplicador de racha ampliado (+12 % por acierto, máx. +60 %).',
    types: ['mcq'], categories: [], timeFactor: 1, icon: '❤️‍🔥', accent: '#fb7185',
  },
  chronology: {
    id: 'chronology', number: 6, name: 'Orden cronológico', tagline: 'Pon la historia en orden',
    description: 'Ordena cuatro acontecimientos, apariciones o transformaciones según ocurren en la historia.',
    rules: ['Toca los cuatro elementos en el orden correcto.', 'Puedes deshacer antes de enviar.', 'Una vez enviado no se puede cambiar.'],
    scoring: 'Orden perfecto: puntos completos. Si no, 25 % por cada posición correcta (sin bonificación de rapidez).',
    types: ['order'], categories: [], timeFactor: 2, icon: '⏳', accent: '#22d3ee',
  },
  quote: {
    id: 'quote', number: 7, name: '¿Quién dijo eso?', tagline: 'Frases y contextos',
    description: 'Identifica al personaje a partir de frases breves, paráfrasis o el contexto de una conversación.',
    rules: ['Solo frases breves o paráfrasis: no se reproducen diálogos extensos.', 'Cuatro opciones, una correcta.'],
    scoring: 'Base por acierto + rapidez limitada + racha.',
    types: ['mcq'], categories: ['quote'], timeFactor: 1.2, icon: '💬', accent: '#f472b6',
  },
  which_anime: {
    id: 'which_anime', number: 8, name: '¿De qué anime es?', tagline: 'Reconoce la obra',
    description: 'A partir de pistas sobre personajes, lugares, organizaciones o habilidades, adivina a qué anime pertenecen.',
    rules: ['Las opciones son títulos de anime.', 'La respuesta siempre es uno de los animes seleccionados.'],
    scoring: 'Base por acierto + rapidez limitada + racha.',
    types: ['mcq'], categories: ['which_anime'], timeFactor: 1, icon: '🎴', accent: '#4ade80',
  },
  true_false: {
    id: 'true_false', number: 9, name: 'Verdadero o falso', tagline: 'Dos afirmaciones',
    description: 'Se muestran dos afirmaciones. Decide cuáles son verdaderas entre cuatro combinaciones.',
    rules: ['Opciones: Ambas verdaderas · Solo la 1 · Solo la 2 · Ninguna.', 'Una sola combinación es correcta.'],
    scoring: 'Base por acierto + rapidez limitada + racha.',
    types: ['tf'], categories: [], timeFactor: 1.4, icon: '⚖️', accent: '#facc15',
  },
  connections: {
    id: 'connections', number: 10, name: 'Conexiones de anime', tagline: 'Relaciona elementos',
    description: 'Relaciona personajes con poderes, organizaciones, maestros, armas o familiares.',
    rules: ['Rondas de asociación: une cuatro parejas.', 'Rondas de selección: elige la conexión correcta entre cuatro.', 'Puntos parciales por pareja correcta.'],
    scoring: 'Asociación: 25 % por pareja correcta; perfecta con bonificación de rapidez.',
    types: ['match', 'mcq'], categories: ['connection'], timeFactor: 1.8, icon: '🔗', accent: '#818cf8',
  },
};

export const QUESTION_CATEGORIES: Record<string, string> = {
  character: 'Personajes',
  plot: 'Argumento',
  place: 'Lugares',
  organization: 'Organizaciones',
  ability: 'Habilidades',
  arc: 'Arcos',
  relationship: 'Relaciones',
  event: 'Acontecimientos',
  trivia: 'Curiosidades',
  character_clues: 'Pistas de personaje',
  quote: 'Frases',
  which_anime: '¿De qué anime es?',
  connection: 'Conexiones',
  chronology: 'Cronología',
  true_false: 'Verdadero/Falso',
};

export const QUESTION_COUNTS = [5, 10, 15, 20, 30] as const;

// ---------- Ranks ----------
export const RANK_TIERS = [
  { id: 'bronze', name: 'Bronce', min: 0, color: '#cd7f32' },
  { id: 'silver', name: 'Plata', min: 1000, color: '#c0c7d0' },
  { id: 'gold', name: 'Oro', min: 1200, color: '#facc15' },
  { id: 'platinum', name: 'Platino', min: 1400, color: '#5eead4' },
  { id: 'diamond', name: 'Diamante', min: 1600, color: '#60a5fa' },
  { id: 'master', name: 'Maestro', min: 1800, color: '#c084fc' },
  { id: 'legend', name: 'Leyenda', min: 2000, color: '#f43f5e' },
] as const;
export const STARTING_MMR = 900;

export interface RankInfo {
  tier: string;
  name: string;
  division: string | null;
  label: string;
  color: string;
  mmr: number;
  /** progress 0..1 to next division/tier */
  progress: number;
}

export function rankFromMmr(mmr: number): RankInfo {
  const m = Math.max(0, Math.round(mmr));
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) if (m >= RANK_TIERS[i].min) idx = i;
  const t = RANK_TIERS[idx];
  if (t.id === 'legend') {
    return { tier: t.id, name: t.name, division: null, label: t.name, color: t.color, mmr: m, progress: 1 };
  }
  // Bronze spans 0..999 but divisions are placed over 700..999 (below 700 = Bronze III)
  const lo = t.id === 'bronze' ? 700 : t.min;
  const hi = RANK_TIERS[idx + 1].min;
  const span = (hi - lo) / 3;
  const pos = Math.max(0, m - lo);
  const d = Math.min(2, Math.floor(pos / span));
  const division = ['III', 'II', 'I'][d];
  const progress = Math.min(1, (pos - d * span) / span);
  return { tier: t.id, name: t.name, division, label: `${t.name} ${division}`, color: t.color, mmr: m, progress: m < lo ? m / lo : progress };
}

// ---------- Levels ----------
/** XP required to go from level n to n+1 */
export function xpForLevel(n: number): number {
  return 100 + 50 * (n - 1);
}
export function levelFromXp(xp: number): { level: number; intoLevel: number; needed: number } {
  let level = 1;
  let remaining = Math.max(0, Math.floor(xp));
  while (remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level);
    level++;
  }
  return { level, intoLevel: remaining, needed: xpForLevel(level) };
}

export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100] as const;

export const TF_OPTIONS = [
  { id: 'both', text: 'Ambas son verdaderas' },
  { id: 'only1', text: 'Solo la 1 es verdadera' },
  { id: 'only2', text: 'Solo la 2 es verdadera' },
  { id: 'none', text: 'Ninguna es verdadera' },
] as const;
