import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { RankInfo } from '@animearena/shared';
import { get, post } from './api';
import { resetSocket } from './socket';

export interface Me {
  id: string;
  email: string;
  username: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  timezone: string;
  timezoneChangedAt: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  bio: string;
  favoriteAnimeId: string | null;
  favoriteAnimeTitle: string | null;
  favoriteCharacter: string;
  frame: string | null;
  title: string | null;
  titleKey: string | null;
  badges: string[];
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNext: number;
  mmr: number;
  rank: RankInfo;
  peakRank: RankInfo;
  rankedGames: number;
  streak: { current: number; best: number; doneToday: boolean; atRisk: boolean; today: string };
  stats: {
    gamesPlayed: number; wins: number; losses: number; draws: number; abandons: number; winRate: number; avgScore: number;
    bestScore: number; bestPosition: number | null; bestAnswerStreak: number; accuracy: number; correctAnswers: number;
    answeredQuestions: number; avgAnswerMs: number | null;
  };
  createdAt: string;
}

interface AuthCtx {
  user: Me | null;
  loading: boolean;
  refresh: () => Promise<Me | null>;
  setUser: (u: Me | null) => void;
  login: (login: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const r = await get<{ user: Me | null }>('/api/auth/me');
      setUser(r.user);
      return r.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = async (login: string, password: string) => {
    const r = await post<{ user: Me }>('/api/auth/login', { login, password });
    resetSocket();
    setUser(r.user);
  };
  const register = async (email: string, username: string, password: string) => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const r = await post<{ user: Me }>('/api/auth/register', { email, username, password, timezone });
    resetSocket();
    setUser(r.user);
  };
  const logout = async () => {
    await post('/api/auth/logout');
    resetSocket();
    setUser(null);
  };

  return <Ctx.Provider value={{ user, loading, refresh, setUser, login, register, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
