import { describe, expect, it } from 'vitest';
import { levelFromXp, rankFromMmr, xpForLevel, MODE_INFO, GAME_MODES } from '@animearena/shared';
import { applyDailyActivity, computeMmrChanges, computePoints, computeXp, displayedStreak } from '../src/modules/progression/formulas.js';
import { addDays, dayDiff, localDay } from '../src/lib/time.js';
import { buildRound, grade, validateAnswer } from '../src/modules/questions/rounds.js';
import { candidateWeight, difficultyPlan, pickRounds, slotPlan, type Candidate } from '../src/modules/questions/selector.js';
import { applyFinalBonuses, applyRound, initialState, rankStates, shouldEndEarly, type PlayerState } from '../src/modules/game/modes.js';
import { QuestionInputSchema, compatibleModes } from '../src/modules/questions/model.js';
import { toDbFields } from '../src/modules/questions/repository.js';
import { jaccard, questionFingerprint } from '../src/lib/text.js';
import { SEED_ANIMES } from '../src/scripts/seed.js';

describe('rachas diarias', () => {
  it('suma un día consecutivo, ignora el mismo día y reinicia tras un hueco', () => {
    let s = applyDailyActivity({ lastActiveDay: null, current: 0, best: 0 }, '2026-03-01');
    expect(s).toMatchObject({ current: 1, best: 1, extended: true });
    s = applyDailyActivity(s, '2026-03-01');
    expect(s).toMatchObject({ current: 1, extended: false });
    s = applyDailyActivity(s, '2026-03-02');
    expect(s).toMatchObject({ current: 2, best: 2 });
    s = applyDailyActivity(s, '2026-03-05');
    expect(s).toMatchObject({ current: 1, best: 2, reset: true });
  });
  it('no cambia si la fecha retrocede (manipulación de reloj)', () => {
    const s = applyDailyActivity({ lastActiveDay: '2026-03-10', current: 5, best: 5 }, '2026-03-08');
    expect(s).toMatchObject({ current: 5, extended: false });
  });
  it('racha mostrada: en riesgo ayer, perdida si faltó un día', () => {
    const st = { lastActiveDay: '2026-03-10', current: 4, best: 4 };
    expect(displayedStreak(st, '2026-03-10')).toEqual({ current: 4, doneToday: true, atRisk: false });
    expect(displayedStreak(st, '2026-03-11')).toEqual({ current: 4, doneToday: false, atRisk: true });
    expect(displayedStreak(st, '2026-03-12').current).toBe(0);
  });
  it('el día local depende de la zona horaria del usuario', () => {
    const at = new Date('2026-03-10T23:30:00Z');
    expect(localDay('UTC', at)).toBe('2026-03-10');
    expect(localDay('Asia/Tokyo', at)).toBe('2026-03-11');
    expect(localDay('America/Mexico_City', at)).toBe('2026-03-10');
    expect(dayDiff('2026-02-28', '2026-03-01')).toBe(1);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('MMR y rangos', () => {
  it('la suma de cambios es ~0 y ganar a rivales iguales sube', () => {
    const ch = computeMmrChanges([
      { id: 'a', mmr: 1000, rankedGames: 20, position: 1 },
      { id: 'b', mmr: 1000, rankedGames: 20, position: 2 },
      { id: 'c', mmr: 1000, rankedGames: 20, position: 3 },
    ]);
    expect(ch.a).toBeGreaterThan(0);
    expect(ch.c).toBeLessThan(0);
    expect(Math.abs(ch.a + ch.b + ch.c)).toBeLessThanOrEqual(1);
  });
  it('vencer a alguien muy inferior da muy poco (no se sube por volumen)', () => {
    const ch = computeMmrChanges([
      { id: 'a', mmr: 1800, rankedGames: 50, position: 1 },
      { id: 'b', mmr: 900, rankedGames: 50, position: 2 },
    ]);
    expect(ch.a).toBeLessThanOrEqual(1);
    expect(ch.b).toBeGreaterThanOrEqual(-1);
  });
  it('empates comparten 0.5', () => {
    const ch = computeMmrChanges([
      { id: 'a', mmr: 1000, rankedGames: 50, position: 1 },
      { id: 'b', mmr: 1000, rankedGames: 50, position: 1 },
    ]);
    expect(ch).toEqual({ a: 0, b: 0 });
  });
  it('calibración: K mayor en las primeras 10 partidas', () => {
    const fresh = computeMmrChanges([{ id: 'a', mmr: 1000, rankedGames: 0, position: 1 }, { id: 'b', mmr: 1000, rankedGames: 50, position: 2 }]);
    expect(fresh.a).toBe(24);
    expect(fresh.b).toBe(-16);
  });
  it('tiers y divisiones', () => {
    expect(rankFromMmr(500).label).toBe('Bronce III');
    expect(rankFromMmr(950).label).toBe('Bronce I');
    expect(rankFromMmr(1000).label).toBe('Plata III');
    expect(rankFromMmr(1199).label).toBe('Plata I');
    expect(rankFromMmr(1210).tier).toBe('gold');
    expect(rankFromMmr(1650).tier).toBe('diamond');
    expect(rankFromMmr(1850).tier).toBe('master');
    expect(rankFromMmr(2400)).toMatchObject({ tier: 'legend', division: null });
  });
});

describe('XP y niveles', () => {
  it('fórmula de nivel', () => {
    expect(xpForLevel(1)).toBe(100);
    expect(levelFromXp(0).level).toBe(1);
    expect(levelFromXp(100).level).toBe(2);
    expect(levelFromXp(249).level).toBe(2);
    expect(levelFromXp(250).level).toBe(3);
  });
  it('partida no válida no da XP; ganar da bonus', () => {
    const base = { difficulty: 'normal' as const, correct: 5, answered: 10, rounds: 10, position: 1, players: 4, won: true, valid: true };
    expect(computeXp({ ...base, valid: false })).toBe(0);
    expect(computeXp(base)).toBe(40 + 75 + 40 + 60);
    expect(computeXp({ ...base, players: 1, won: false })).toBe(40 + 75);
  });
});

describe('puntuación', () => {
  const p = { durationMs: 10_000, difficulty: 'normal' as const, streak: 0 };
  it('fallo = 0, acierto lento = base, rápido = base + velocidad', () => {
    expect(computePoints({ ...p, correct: false, remainingMs: 9000 })).toBe(0);
    expect(computePoints({ ...p, correct: true, remainingMs: 0 })).toBe(750);
    expect(computePoints({ ...p, correct: true, remainingMs: 10_000 })).toBe(1000);
  });
  it('la velocidad nunca pesa más que el conocimiento', () => {
    const fast = computePoints({ ...p, correct: true, remainingMs: 10_000 });
    const slow = computePoints({ ...p, correct: true, remainingMs: 0 });
    expect(fast - slow).toBeLessThanOrEqual(slow / 3);
  });
  it('racha con tope y dificultad multiplican', () => {
    expect(computePoints({ ...p, correct: true, remainingMs: 0, streak: 100 })).toBe(Math.round(750 * 1.4));
    expect(computePoints({ ...p, difficulty: 'expert', correct: true, remainingMs: 0 })).toBe(1200);
  });
  it('parcial sin bonus de velocidad', () => {
    expect(computePoints({ ...p, correct: false, partial: 0.5, remainingMs: 10_000 })).toBe(375);
  });
});

function fakeCandidate(over: Partial<Candidate>): Candidate {
  return {
    id: Math.random().toString(36).slice(2), type: 'mcq', prompt: 'p ' + Math.random(), options: [
      { id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }, { id: 'd', text: 'D' },
    ], correct_option_id: 'a', payload: {}, explanation: 'e', anime_id: 'x', category: 'trivia', difficulty: 'normal', modes: ['general'],
    source: 'anime', arc: null, season: null, episode: null, chapter: null, verification_source: 's', fact_key: null, times_used: 0,
    last_used_at: null, seen_by: 0, seen_recent: 0, ...over,
  };
}

describe('selector anti-repetición', () => {
  const ctx = () => ({ players: 2, roomHistory: new Set<string>(), animeCounts: new Map(), chosen: [] as Candidate[] });
  const slot = { difficulty: 'normal' as const, type: 'mcq' as const };
  it('penaliza historial de sala, vistas recientes y uso global; prefiere no vistas', () => {
    const fresh = candidateWeight(fakeCandidate({}), slot, ctx());
    const c = ctx();
    const used = fakeCandidate({});
    c.roomHistory.add(used.id);
    expect(candidateWeight(used, slot, c)).toBeLessThan(fresh / 1000);
    expect(candidateWeight(fakeCandidate({ seen_recent: 1, seen_by: 1 }), slot, ctx())).toBeLessThan(fresh / 20);
    expect(candidateWeight(fakeCandidate({ seen_by: 1 }), slot, ctx())).toBeLessThan(fresh / 5);
    expect(candidateWeight(fakeCandidate({ times_used: 100 }), slot, ctx())).toBeLessThan(fresh / 5);
    expect(candidateWeight(fakeCandidate({ difficulty: 'expert' }), slot, ctx())).toBeLessThan(fresh / 20);
  });
  it('excluye el mismo hecho (fact_key) dentro de una partida', () => {
    const c = ctx();
    c.chosen.push(fakeCandidate({ fact_key: 'k1' }));
    expect(candidateWeight(fakeCandidate({ fact_key: 'k1' }), slot, c)).toBe(0);
  });
  it('nunca repite una pregunta dentro de una partida y respeta el tipo', () => {
    const cands = Array.from({ length: 30 }, () => fakeCandidate({}));
    const rounds = pickRounds(cands, slotPlan('general', 'normal', 20), { playerIds: [], roomHistory: new Set() });
    expect(rounds).toHaveLength(20);
    expect(new Set(rounds.map((r) => r.question.id)).size).toBe(20);
  });
  it('torre y supervivencia escalan dificultad; verdadero/falso usa dos afirmaciones', () => {
    expect(difficultyPlan('tower', 'easy', 8)).toEqual(['easy', 'easy', 'normal', 'normal', 'hard', 'hard', 'expert', 'expert']);
    expect(new Set(difficultyPlan('general', 'hard', 5))).toEqual(new Set(['hard']));
    const tfs = Array.from({ length: 10 }, () => fakeCandidate({ type: 'tf', options: null, payload: { is_true: true } }));
    const rounds = pickRounds(tfs, slotPlan('true_false', 'normal', 5), { playerIds: [], roomHistory: new Set() });
    expect(rounds).toHaveLength(5);
    expect(rounds.every((r) => r.extra && r.extra.id !== r.question.id)).toBe(true);
  });
  it('preguntas usadas en la sala solo salen cuando el pool se agota', () => {
    const cands = Array.from({ length: 12 }, () => fakeCandidate({}));
    const history = new Set(cands.slice(0, 6).map((c) => c.id));
    let repeats = 0;
    for (let k = 0; k < 50; k++) {
      const rounds = pickRounds(cands, slotPlan('general', 'normal', 6), { playerIds: [], roomHistory: history });
      repeats += rounds.filter((r) => history.has(r.question.id)).length;
    }
    expect(repeats).toBeLessThan(3);
  });
});

describe('rondas', () => {
  it('mcq: 4 opciones, ids aleatorios, sin solución en lo mostrado', () => {
    const q = fakeCandidate({});
    const r1 = buildRound({ slot: { difficulty: 'normal', type: 'mcq' }, question: q });
    const r2 = buildRound({ slot: { difficulty: 'normal', type: 'mcq' }, question: q });
    expect(r1.shown.options).toHaveLength(4);
    expect(r1.solution.correctOptionId).not.toBe(r2.solution.correctOptionId);
    expect(JSON.stringify(r1.shown)).not.toContain('correct');
    const correct = r1.solution.correctOptionId!;
    expect(grade(r1.shown, r1.solution, { kind: 'option', optionId: correct })).toEqual({ correct: true, partial: 1 });
    const wrong = r1.shown.options!.find((o) => o.id !== correct)!.id;
    expect(grade(r1.shown, r1.solution, { kind: 'option', optionId: wrong }).correct).toBe(false);
    expect(validateAnswer(r1.shown, { kind: 'option', optionId: 'nope' })).toBe(false);
  });
  it('verdadero/falso adaptado a 4 opciones', () => {
    const t = fakeCandidate({ type: 'tf', payload: { is_true: true } });
    const f = fakeCandidate({ type: 'tf', payload: { is_true: false } });
    const r = buildRound({ slot: { difficulty: 'normal', type: 'tf' }, question: t, extra: f });
    expect(r.shown.options).toHaveLength(4);
    expect(r.shown.statements).toHaveLength(2);
    expect(r.solution.correctOptionId).toBe('only1');
  });
  it('orden y conexiones con aciertos parciales', () => {
    const o = fakeCandidate({ type: 'order', options: null, payload: { items: ['1', '2', '3', '4'] } });
    const r = buildRound({ slot: { difficulty: 'normal', type: 'order' }, question: o });
    expect(r.shown.items!.map((i) => i.text)).not.toEqual(['1', '2', '3', '4']);
    const sol = r.solution.correctOrder!;
    expect(grade(r.shown, r.solution, { kind: 'order', order: sol })).toEqual({ correct: true, partial: 1 });
    expect(grade(r.shown, r.solution, { kind: 'order', order: [sol[1], sol[0], sol[2], sol[3]] })).toEqual({ correct: false, partial: 0.5 });
    expect(validateAnswer(r.shown, { kind: 'order', order: [sol[0], sol[0], sol[1], sol[2]] })).toBe(false);

    const m = fakeCandidate({ type: 'match', options: null, payload: { pairs: [{ left: 'a', right: '1' }, { left: 'b', right: '2' }, { left: 'c', right: '3' }, { left: 'd', right: '4' }] } });
    const rm = buildRound({ slot: { difficulty: 'normal', type: 'match' }, question: m });
    expect(grade(rm.shown, rm.solution, { kind: 'match', pairs: rm.solution.correctPairs! }).correct).toBe(true);
    expect(validateAnswer(rm.shown, { kind: 'match', pairs: rm.solution.correctPairs! })).toBe(true);
  });
});

describe('modos', () => {
  const ctx = { difficulty: 'normal' as const, durationMs: 10_000, totalClues: 4 };
  const ans = (userId: string, correct: boolean, ms = 5000, cluesSeen = 1) => ({ userId, answered: true, correct, partial: correct ? 1 : 0, ms, cluesSeen });
  const states = (mode: any, ids: string[]) => new Map<string, PlayerState>(ids.map((id) => [id, initialState(id, mode)]));

  it('supervivencia: 3 vidas y eliminación', () => {
    const s = states('survival', ['a']);
    for (let i = 0; i < 3; i++) applyRound(s, [ans('a', false)], { ...ctx, mode: 'survival' });
    expect(s.get('a')!.eliminated).toBe(true);
    expect(shouldEndEarly('survival', [...s.values()], 1)).toBe(true);
  });
  it('torre: sube pisos y cae al rellano', () => {
    const s = states('tower', ['a']);
    for (let i = 0; i < 5; i++) applyRound(s, [ans('a', true)], { ...ctx, mode: 'tower' });
    expect(s.get('a')!.floor).toBe(5);
    applyRound(s, [ans('a', false)], { ...ctx, mode: 'tower' });
    expect(s.get('a')!.floor).toBe(3);
    expect(s.get('a')!.maxFloor).toBe(5);
  });
  it('batalla: los aciertos dañan a quien falla y termina con un superviviente', () => {
    const s = states('battle', ['a', 'b']);
    let rounds = 0;
    while (!shouldEndEarly('battle', [...s.values()], 2) && rounds < 30) {
      applyRound(s, [ans('a', true, 1000), ans('b', false)], { ...ctx, mode: 'battle' });
      rounds++;
    }
    expect(s.get('b')!.hp).toBe(0);
    expect(s.get('a')!.hp).toBe(100);
    expect(s.get('a')!.kos).toBe(1);
    applyFinalBonuses('battle', [...s.values()]);
    expect(rankStates([...s.values()])[0].userId).toBe('a');
  });
  it('personaje con pistas: menos puntos cuantas más pistas', () => {
    const s = states('character_guess', ['a', 'b']);
    applyRound(s, [ans('a', true, 5000, 1), ans('b', true, 5000, 3)], { ...ctx, mode: 'character_guess' });
    expect(s.get('a')!.score).toBeGreaterThan(s.get('b')!.score);
  });
  it('empates comparten posición', () => {
    const r = rankStates([
      { userId: 'a', score: 100, correctCount: 1, totalMs: 10 },
      { userId: 'b', score: 100, correctCount: 1, totalMs: 20 },
      { userId: 'c', score: 50, correctCount: 1, totalMs: 5 },
    ]);
    expect(r.map((x) => x.position)).toEqual([1, 1, 3]);
  });
});

describe('contenido semilla', () => {
  it('todas las preguntas son válidas, con 4 opciones distintas y sin duplicados', () => {
    const hashes = new Set<string>();
    for (const a of SEED_ANIMES) {
      for (const q of a.questions) {
        const parsed = QuestionInputSchema.safeParse(q);
        expect(parsed.success, `${a.slug}: ${q.prompt}`).toBe(true);
        const f = toDbFields(parsed.data!);
        if (f.options) expect(f.options).toHaveLength(4);
        expect(hashes.has(f.fp.hash), `duplicada: ${q.prompt}`).toBe(false);
        hashes.add(f.fp.hash);
      }
    }
  });
  it('cada modo de juego tiene contenido en cada anime', () => {
    for (const a of SEED_ANIMES) {
      const modes = new Set(a.questions.flatMap((q) => compatibleModes(q.type as any, q.category as string)));
      for (const m of GAME_MODES) expect(modes.has(m), `${a.slug} sin ${m}`).toBe(true);
    }
    expect(Object.keys(MODE_INFO)).toHaveLength(10);
  });
  it('detección de similitud textual', () => {
    expect(jaccard('¿Quién es el capitán de los Sombrero de Paja?', '¿Quién es el capitán de los Piratas Sombrero de Paja?')).toBeGreaterThan(0.6);
    expect(questionFingerprint('mcq', '¡Hola,  MUNDO!', ['A']).hash).toBe(questionFingerprint('mcq', 'hola mundo', ['a']).hash);
  });
});
