import type { Difficulty, GameMode, QuestionType, RankInfo } from './constants';

export interface PublicUser {
  id: string;
  username: string;
  avatarUrl: string | null;
  frame: string | null;
  title: string | null;
  level: number;
  rank: RankInfo;
}

export interface RoomConfig {
  animeIds: string[];
  mode: GameMode;
  difficulty: Difficulty;
  questionCount: number;
  includeManga: boolean;
  visibility: 'public' | 'private';
  ranked: boolean;
}

export type RoomPhase = 'lobby' | 'countdown' | 'question' | 'reveal' | 'leaderboard' | 'finished';

export interface RoomPlayer extends PublicUser {
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  abandoned: boolean;
  score: number;
  /** mode specific state */
  lives?: number;
  hp?: number;
  floor?: number;
  eliminated?: boolean;
  answered?: boolean;
}

/** What the client sees of a question. Never contains the solution. */
export interface ClientQuestion {
  roundNo: number;
  total: number;
  type: QuestionType;
  prompt: string;
  animeTitle: string | null;
  category: string;
  difficulty: Difficulty;
  options?: { id: string; text: string }[];
  /** mcq with progressive clues: only the clues revealed so far */
  clues?: string[];
  totalClues?: number;
  /** tf mode: the two statements */
  statements?: string[];
  /** order mode: items shuffled */
  items?: { id: string; text: string }[];
  /** match mode */
  left?: { id: string; text: string }[];
  right?: { id: string; text: string }[];
  startedAt: number;
  deadline: number;
  durationMs: number;
}

export type AnswerPayload =
  | { kind: 'option'; optionId: string }
  | { kind: 'order'; order: string[] }
  | { kind: 'match'; pairs: Record<string, string> };

export interface RoundResultRow {
  userId: string;
  username: string;
  avatarUrl: string | null;
  frame: string | null;
  rank: RankInfo;
  position: number;
  previousPosition: number;
  points: number;
  total: number;
  correct: boolean;
  partial: number; // 0..1
  answered: boolean;
  ms: number | null;
  streak: number;
  lives?: number;
  hp?: number;
  floor?: number;
  eliminated?: boolean;
  connected: boolean;
  abandoned: boolean;
  damageTaken?: number;
  damageDealt?: number;
}

export interface RevealPayload {
  roundNo: number;
  correctOptionId?: string;
  correctOrder?: string[];
  correctPairs?: Record<string, string>;
  explanation: string;
  source: 'anime' | 'manga';
  reference: string | null;
  answers: { userId: string; correct: boolean; partial: number; points: number; choice: AnswerPayload | null }[];
  optionCounts?: Record<string, number>;
}

export interface FinalPlayerResult extends RoundResultRow {
  accuracy: number;
  correctCount: number;
  answeredCount: number;
  avgMs: number | null;
  result: 'win' | 'loss' | 'draw' | 'abandon' | 'solo';
  xpGained: number;
  levelBefore: number;
  levelAfter: number;
  mmrBefore: number;
  mmrAfter: number;
  rankBefore: RankInfo;
  rankAfter: RankInfo;
  streakDays: number;
  streakExtended: boolean;
  achievements: { key: string; name: string }[];
  unlocked: { kind: string; name: string }[];
}

export interface RoomStateSnapshot {
  code: string;
  hostId: string;
  config: RoomConfig;
  phase: RoomPhase;
  players: RoomPlayer[];
  roundNo: number;
  totalRounds: number;
  question: ClientQuestion | null;
  myAnswer: AnswerPayload | null;
  reveal: RevealPayload | null;
  leaderboard: RoundResultRow[] | null;
  final: FinalPlayerResult[] | null;
  phaseEndsAt: number | null;
  serverNow: number;
  matchId: string | null;
  animeTitles: Record<string, string>;
}

// Socket.IO event contracts
export interface ServerToClientEvents {
  'room:state': (s: RoomStateSnapshot) => void;
  'room:players': (p: { players: RoomPlayer[]; hostId: string; serverNow: number }) => void;
  'room:config': (c: { config: RoomConfig; animeTitles: Record<string, string> }) => void;
  'game:countdown': (p: { endsAt: number; serverNow: number; matchId: string; totalRounds: number }) => void;
  'game:question': (q: ClientQuestion & { serverNow: number }) => void;
  'game:clue': (p: { roundNo: number; clues: string[]; serverNow: number }) => void;
  'game:answered': (p: { userId: string; count: number; expected: number }) => void;
  'game:reveal': (r: RevealPayload & { serverNow: number; phaseEndsAt: number }) => void;
  'game:leaderboard': (p: { rows: RoundResultRow[]; roundNo: number; totalRounds: number; phaseEndsAt: number; serverNow: number; isLast: boolean }) => void;
  'game:final': (p: { results: FinalPlayerResult[]; matchId: string; serverNow: number }) => void;
  'room:kicked': (p: { reason: string }) => void;
  'room:error': (p: { message: string }) => void;
  'room:closed': () => void;
}

export type Ack<T = unknown> = (res: { ok: true; data?: T } | { ok: false; error: string }) => void;

export interface ClientToServerEvents {
  'room:join': (p: { code: string }, ack: Ack<RoomStateSnapshot>) => void;
  'room:leave': (p: Record<string, never>, ack?: Ack) => void;
  'room:ready': (p: { ready: boolean }, ack?: Ack) => void;
  'room:configure': (p: Partial<RoomConfig>, ack?: Ack) => void;
  'room:kick': (p: { userId: string }, ack?: Ack) => void;
  'room:start': (p: Record<string, never>, ack?: Ack) => void;
  'room:again': (p: Record<string, never>, ack?: Ack) => void;
  'game:answer': (p: { roundNo: number; answer: AnswerPayload }, ack: Ack<{ accepted: true; ms: number }>) => void;
  'game:next': (p: { roundNo: number }, ack?: Ack) => void;
  'time:sync': (p: { t0: number }, ack: (r: { t0: number; serverNow: number }) => void) => void;
}
