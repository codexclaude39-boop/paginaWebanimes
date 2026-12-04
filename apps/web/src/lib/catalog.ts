import { useEffect, useState } from 'react';
import { get } from './api';

export interface Cosmetic {
  kind: 'avatar' | 'frame' | 'badge' | 'title' | 'cover';
  key: string;
  name: string;
  description: string;
  style: Record<string, any> | null;
  unlock: string;
}
export interface Achievement {
  key: string;
  name: string;
  description: string;
  icon: string;
  xp: number;
}
export interface Catalog {
  byKey: Map<string, Cosmetic>;
  cosmetics: Cosmetic[];
  achievements: Achievement[];
}

let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;
const listeners = new Set<(c: Catalog) => void>();

export function loadCatalog(): Promise<Catalog> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = get<{ cosmetics: Cosmetic[]; achievements: Achievement[] }>('/api/assets/catalog').then((r) => {
      cache = { cosmetics: r.cosmetics, achievements: r.achievements, byKey: new Map(r.cosmetics.map((c) => [c.key, c])) };
      listeners.forEach((l) => l(cache!));
      return cache;
    });
    pending.catch(() => (pending = null));
  }
  return pending;
}

export function useCatalog(): Catalog | null {
  const [c, setC] = useState<Catalog | null>(cache);
  useEffect(() => {
    if (cache) return;
    listeners.add(setC);
    void loadCatalog();
    return () => {
      listeners.delete(setC);
    };
  }, []);
  return c;
}

/** Cover values are either an uploaded/gallery URL or `cosmetic:<key>` (CSS gradient). */
export function coverStyle(cover: string | null | undefined, catalog: Catalog | null): React.CSSProperties {
  if (!cover) return { background: 'linear-gradient(120deg,#0f172a,#312e81 50%,#7c3aed)' };
  if (cover.startsWith('cosmetic:')) {
    const c = catalog?.byKey.get(cover.slice(9));
    return { background: c?.style?.bg ?? 'linear-gradient(120deg,#0f172a,#312e81 50%,#7c3aed)' };
  }
  return { backgroundImage: `url(${cover})`, backgroundSize: 'cover', backgroundPosition: 'center' };
}
