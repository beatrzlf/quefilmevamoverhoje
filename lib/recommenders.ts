import type { Movie } from "./types";

/** Valor do filtro: todos, só sem indicação, ou a chave de uma pessoa. */
export type RecommenderFilter = "all" | "none" | string;

export const NO_RECOMMENDER = "none";

export interface RecommenderCount {
  /** Chave normalizada (sem acento/maiúsculas), usada no filtro. */
  key: string;
  /** Nome como apareceu primeiro na lista. */
  name: string;
  count: number;
}

/** "Ana", " ana " e "Àna" contam como a mesma pessoa. */
export function recommenderKey(name: string): string {
  return "p:" + name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/** Quantos filmes cada pessoa indicou, do maior para o menor (empate em ordem alfabética). */
export function countRecommenders(movies: Movie[]): { people: RecommenderCount[]; none: number } {
  const map = new Map<string, RecommenderCount>();
  let none = 0;
  for (const m of movies) {
    const name = m.recommendedBy?.trim();
    if (!name) {
      none++;
      continue;
    }
    const key = recommenderKey(name);
    const cur = map.get(key);
    if (cur) cur.count++;
    else map.set(key, { key, name, count: 1 });
  }
  const people = [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"));
  return { people, none };
}

export function matchesFilter(m: Movie, filter: RecommenderFilter): boolean {
  if (filter === "all") return true;
  const name = m.recommendedBy?.trim();
  if (filter === NO_RECOMMENDER) return !name;
  return !!name && recommenderKey(name) === filter;
}
