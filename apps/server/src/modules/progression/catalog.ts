/**
 * Cosmetics and achievements catalog. All visual assets here are original (generated SVG / CSS),
 * so they can be distributed without third-party rights. Admin-uploaded gallery images carry
 * their own licence fields.
 */

export interface CosmeticDef {
  kind: 'avatar' | 'frame' | 'badge' | 'title' | 'cover';
  key: string;
  name: string;
  description: string;
  unlock: string; // default | level:N | streak:N | wins:N | achievement:KEY | rank:TIER
  style?: Record<string, unknown>;
  sort: number;
}

const AVATAR_SET: { key: string; glyph: string; name: string; c1: string; c2: string; unlock: string }[] = [
  { key: 'av_flame', glyph: '炎', name: 'Llama', c1: '#f97316', c2: '#be123c', unlock: 'default' },
  { key: 'av_thunder', glyph: '雷', name: 'Trueno', c1: '#facc15', c2: '#7c3aed', unlock: 'default' },
  { key: 'av_wind', glyph: '風', name: 'Viento', c1: '#34d399', c2: '#0e7490', unlock: 'default' },
  { key: 'av_water', glyph: '水', name: 'Agua', c1: '#38bdf8', c2: '#1e3a8a', unlock: 'default' },
  { key: 'av_moon', glyph: '月', name: 'Luna', c1: '#c4b5fd', c2: '#312e81', unlock: 'default' },
  { key: 'av_star', glyph: '星', name: 'Estrella', c1: '#f0abfc', c2: '#6d28d9', unlock: 'default' },
  { key: 'av_blade', glyph: '刃', name: 'Filo', c1: '#e2e8f0', c2: '#334155', unlock: 'level:3' },
  { key: 'av_fox', glyph: '狐', name: 'Zorro', c1: '#fb923c', c2: '#7c2d12', unlock: 'level:5' },
  { key: 'av_ninja', glyph: '忍', name: 'Sombra', c1: '#64748b', c2: '#020617', unlock: 'level:8' },
  { key: 'av_dragon', glyph: '龍', name: 'Dragón', c1: '#22c55e', c2: '#14532d', unlock: 'level:12' },
  { key: 'av_demon', glyph: '鬼', name: 'Oni', c1: '#ef4444', c2: '#450a0a', unlock: 'level:18' },
  { key: 'av_god', glyph: '神', name: 'Divino', c1: '#fde68a', c2: '#b45309', unlock: 'level:25' },
  { key: 'av_ember', glyph: '焔', name: 'Brasa eterna', c1: '#fb7185', c2: '#9f1239', unlock: 'streak:7' },
  { key: 'av_phoenix', glyph: '鳳', name: 'Fénix', c1: '#fbbf24', c2: '#dc2626', unlock: 'streak:30' },
  { key: 'av_crown', glyph: '王', name: 'Corona', c1: '#fef08a', c2: '#a16207', unlock: 'wins:25' },
  { key: 'av_legend', glyph: '伝', name: 'Leyenda', c1: '#f43f5e', c2: '#4c0519', unlock: 'rank:legend' },
];

export function avatarSvg(key: string): string | null {
  const a = AVATAR_SET.find((x) => x.key === key);
  if (!a) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a.c1}"/><stop offset="1" stop-color="${a.c2}"/></linearGradient>
<radialGradient id="h" cx="0.3" cy="0.25" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect width="128" height="128" fill="url(#g)"/>
<g fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="2"><circle cx="64" cy="64" r="50"/><circle cx="64" cy="64" r="38"/><path d="M14 64h100M64 14v100"/></g>
<rect width="128" height="128" fill="url(#h)"/>
<text x="64" y="86" text-anchor="middle" font-family="'Noto Sans JP','Hiragino Sans','Yu Gothic',sans-serif" font-weight="900" font-size="62" fill="#fff" stroke="#000" stroke-opacity=".25" stroke-width="2">${a.glyph}</text>
</svg>`;
}

export const COSMETICS: CosmeticDef[] = [
  ...AVATAR_SET.map((a, i) => ({
    kind: 'avatar' as const,
    key: a.key,
    name: a.name,
    description: a.unlock === 'default' ? 'Disponible para todos' : describeRule(a.unlock),
    unlock: a.unlock,
    style: { url: `/api/assets/avatars/${a.key}.svg` },
    sort: i,
  })),
  // Frames (CSS styles interpreted by the web client)
  { kind: 'frame', key: 'fr_basic', name: 'Básico', description: 'Marco estándar', unlock: 'default', style: { ring: 'linear-gradient(135deg,#475569,#1e293b)' }, sort: 0 },
  { kind: 'frame', key: 'fr_neon', name: 'Neón', description: 'Nivel 5', unlock: 'level:5', style: { ring: 'linear-gradient(135deg,#22d3ee,#a855f7)', glow: '#a855f7' }, sort: 1 },
  { kind: 'frame', key: 'fr_sakura', name: 'Sakura', description: 'Nivel 10', unlock: 'level:10', style: { ring: 'linear-gradient(135deg,#fbcfe8,#ec4899)', glow: '#ec4899' }, sort: 2 },
  { kind: 'frame', key: 'fr_flame', name: 'Llama viva', description: 'Racha de 7 días', unlock: 'streak:7', style: { ring: 'conic-gradient(#f97316,#ef4444,#facc15,#f97316)', glow: '#f97316', spin: true }, sort: 3 },
  { kind: 'frame', key: 'fr_storm', name: 'Tormenta', description: 'Racha de 30 días', unlock: 'streak:30', style: { ring: 'conic-gradient(#60a5fa,#a78bfa,#f0abfc,#60a5fa)', glow: '#818cf8', spin: true }, sort: 4 },
  { kind: 'frame', key: 'fr_eternal', name: 'Eterno', description: 'Racha de 100 días', unlock: 'streak:100', style: { ring: 'conic-gradient(#fde047,#f43f5e,#a855f7,#22d3ee,#fde047)', glow: '#fde047', spin: true }, sort: 5 },
  { kind: 'frame', key: 'fr_gold', name: 'Áureo', description: 'Alcanza Oro', unlock: 'rank:gold', style: { ring: 'linear-gradient(135deg,#fde68a,#b45309)', glow: '#facc15' }, sort: 6 },
  { kind: 'frame', key: 'fr_diamond', name: 'Diamante', description: 'Alcanza Diamante', unlock: 'rank:diamond', style: { ring: 'linear-gradient(135deg,#bfdbfe,#2563eb)', glow: '#60a5fa' }, sort: 7 },
  { kind: 'frame', key: 'fr_champion', name: 'Campeón', description: '25 victorias', unlock: 'wins:25', style: { ring: 'linear-gradient(135deg,#fef08a,#f59e0b,#fef08a)', glow: '#f59e0b' }, sort: 8 },
  { kind: 'frame', key: 'fr_perfect', name: 'Perfección', description: 'Logro: Partida perfecta', unlock: 'achievement:perfect_game', style: { ring: 'linear-gradient(135deg,#ffffff,#94a3b8)', glow: '#ffffff' }, sort: 9 },
  // Titles
  { kind: 'title', key: 'ti_rookie', name: 'Novato', description: 'Título inicial', unlock: 'default', sort: 0 },
  { kind: 'title', key: 'ti_otaku', name: 'Otaku', description: 'Nivel 5', unlock: 'level:5', sort: 1 },
  { kind: 'title', key: 'ti_senpai', name: 'Senpai', description: 'Nivel 15', unlock: 'level:15', sort: 2 },
  { kind: 'title', key: 'ti_sensei', name: 'Sensei', description: 'Nivel 30', unlock: 'level:30', sort: 3 },
  { kind: 'title', key: 'ti_constant', name: 'Constante', description: 'Racha de 3 días', unlock: 'streak:3', sort: 4 },
  { kind: 'title', key: 'ti_unstoppable', name: 'Imparable', description: 'Racha de 14 días', unlock: 'streak:14', sort: 5 },
  { kind: 'title', key: 'ti_devoted', name: 'Devoto', description: 'Racha de 60 días', unlock: 'streak:60', sort: 6 },
  { kind: 'title', key: 'ti_living_legend', name: 'Leyenda viva', description: 'Racha de 100 días', unlock: 'streak:100', sort: 7 },
  { kind: 'title', key: 'ti_champion', name: 'Campeón', description: '10 victorias', unlock: 'wins:10', sort: 8 },
  { kind: 'title', key: 'ti_warlord', name: 'Señor de la guerra', description: '100 victorias', unlock: 'wins:100', sort: 9 },
  { kind: 'title', key: 'ti_master', name: 'Maestro del saber', description: 'Alcanza Maestro', unlock: 'rank:master', sort: 10 },
  { kind: 'title', key: 'ti_flawless', name: 'Impecable', description: 'Logro: Partida perfecta', unlock: 'achievement:perfect_game', sort: 11 },
  // Badges (streak milestones + feats)
  { kind: 'badge', key: 'ba_streak3', name: 'Chispa', description: 'Racha de 3 días', unlock: 'streak:3', style: { icon: '🔥', color: '#fb923c' }, sort: 0 },
  { kind: 'badge', key: 'ba_streak7', name: 'Hoguera', description: 'Racha de 7 días', unlock: 'streak:7', style: { icon: '🔥', color: '#f97316' }, sort: 1 },
  { kind: 'badge', key: 'ba_streak14', name: 'Incendio', description: 'Racha de 14 días', unlock: 'streak:14', style: { icon: '🔥', color: '#ef4444' }, sort: 2 },
  { kind: 'badge', key: 'ba_streak30', name: 'Volcán', description: 'Racha de 30 días', unlock: 'streak:30', style: { icon: '🌋', color: '#dc2626' }, sort: 3 },
  { kind: 'badge', key: 'ba_streak60', name: 'Sol', description: 'Racha de 60 días', unlock: 'streak:60', style: { icon: '☀️', color: '#facc15' }, sort: 4 },
  { kind: 'badge', key: 'ba_streak100', name: 'Supernova', description: 'Racha de 100 días', unlock: 'streak:100', style: { icon: '💫', color: '#f0abfc' }, sort: 5 },
  { kind: 'badge', key: 'ba_first_win', name: 'Primera victoria', description: 'Gana tu primera partida', unlock: 'wins:1', style: { icon: '🏆', color: '#facc15' }, sort: 6 },
  { kind: 'badge', key: 'ba_perfect', name: 'Perfecto', description: 'Partida sin fallos', unlock: 'achievement:perfect_game', style: { icon: '💎', color: '#a5f3fc' }, sort: 7 },
  { kind: 'badge', key: 'ba_explorer', name: 'Explorador', description: 'Juega los 10 modos', unlock: 'achievement:all_modes', style: { icon: '🧭', color: '#4ade80' }, sort: 8 },
  { kind: 'badge', key: 'ba_expert', name: 'Experto', description: 'Gana en dificultad Experto', unlock: 'achievement:expert_win', style: { icon: '🎯', color: '#f43f5e' }, sort: 9 },
  // Covers (CSS backgrounds)
  { kind: 'cover', key: 'co_night', name: 'Noche urbana', description: 'Portada inicial', unlock: 'default', style: { bg: 'linear-gradient(120deg,#0f172a,#312e81 50%,#7c3aed)' }, sort: 0 },
  { kind: 'cover', key: 'co_dusk', name: 'Atardecer', description: 'Portada inicial', unlock: 'default', style: { bg: 'linear-gradient(120deg,#1e1b4b,#9d174d 55%,#f97316)' }, sort: 1 },
  { kind: 'cover', key: 'co_ocean', name: 'Océano', description: 'Portada inicial', unlock: 'default', style: { bg: 'linear-gradient(120deg,#082f49,#0e7490 50%,#22d3ee)' }, sort: 2 },
  { kind: 'cover', key: 'co_forest', name: 'Bosque', description: 'Nivel 6', unlock: 'level:6', style: { bg: 'linear-gradient(120deg,#052e16,#166534 50%,#84cc16)' }, sort: 3 },
  { kind: 'cover', key: 'co_sakura', name: 'Pétalos', description: 'Nivel 12', unlock: 'level:12', style: { bg: 'radial-gradient(circle at 20% 30%,#fbcfe8 0,transparent 25%),radial-gradient(circle at 70% 60%,#f9a8d4 0,transparent 20%),linear-gradient(120deg,#500724,#be185d)' }, sort: 4 },
  { kind: 'cover', key: 'co_inferno', name: 'Infierno', description: 'Racha de 14 días', unlock: 'streak:14', style: { bg: 'linear-gradient(120deg,#450a0a,#b91c1c 45%,#f59e0b)' }, sort: 5 },
  { kind: 'cover', key: 'co_aurora', name: 'Aurora', description: 'Alcanza Platino', unlock: 'rank:platinum', style: { bg: 'linear-gradient(120deg,#022c22,#0f766e 35%,#6366f1 70%,#c026d3)' }, sort: 6 },
];

export interface AchievementDef {
  key: string;
  name: string;
  description: string;
  icon: string;
  xp: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: 'first_game', name: 'Primer combate', description: 'Completa tu primera partida', icon: '🎮', xp: 25 },
  { key: 'first_win', name: 'Primera victoria', description: 'Gana una partida contra otros jugadores', icon: '🏆', xp: 50 },
  { key: 'wins_10', name: 'Veterano', description: 'Consigue 10 victorias', icon: '🥇', xp: 100 },
  { key: 'wins_50', name: 'Conquistador', description: 'Consigue 50 victorias', icon: '👑', xp: 250 },
  { key: 'perfect_game', name: 'Partida perfecta', description: 'Acierta todas las preguntas de una partida de 5 o más', icon: '💎', xp: 120 },
  { key: 'answer_streak_10', name: 'En llamas', description: 'Encadena 10 respuestas correctas', icon: '⚡', xp: 80 },
  { key: 'streak_7', name: 'Semana completa', description: 'Mantén una racha diaria de 7 días', icon: '🔥', xp: 100 },
  { key: 'streak_30', name: 'Disciplina', description: 'Mantén una racha diaria de 30 días', icon: '🌋', xp: 300 },
  { key: 'all_modes', name: 'Explorador', description: 'Juega los 10 modos de juego', icon: '🧭', xp: 150 },
  { key: 'expert_win', name: 'Sin miedo', description: 'Gana una partida en dificultad Experto', icon: '🎯', xp: 120 },
  { key: 'full_room', name: 'Casa llena', description: 'Juega una partida con 10 jugadores', icon: '🏟️', xp: 60 },
  { key: 'survivor', name: 'Superviviente', description: 'Termina una partida de Supervivencia con las 3 vidas', icon: '❤️', xp: 100 },
  { key: 'tower_10', name: 'Cumbre', description: 'Alcanza el piso 10 en la Torre', icon: '🗼', xp: 100 },
  { key: 'battle_last', name: 'Último en pie', description: 'Gana una Batalla sin quedar KO', icon: '⚔️', xp: 80 },
  { key: 'speedster', name: 'Reflejos', description: 'Acierta una pregunta en menos de 1,5 segundos', icon: '💨', xp: 40 },
];

export function describeRule(rule: string): string {
  const [k, v] = rule.split(':');
  switch (k) {
    case 'level': return `Alcanza el nivel ${v}`;
    case 'streak': return `Racha diaria de ${v} días`;
    case 'wins': return `${v} victorias`;
    case 'rank': return `Alcanza el rango ${v}`;
    case 'achievement': return `Logro: ${ACHIEVEMENTS.find((a) => a.key === v)?.name ?? v}`;
    default: return 'Disponible para todos';
  }
}
