import { describe, expect, it } from "vitest";
import { countRecommenders, matchesFilter, recommenderKey } from "@/lib/recommenders";
import type { Movie } from "@/lib/types";

const mk = (id: number, recommendedBy?: string): Movie => ({ id, title: `F${id}`, originalTitle: `F${id}`, year: null, overview: "", posterPath: null, rating: null, recommendedBy });

describe("countRecommenders", () => {
  it("agrupa nomes ignorando maiúsculas, acentos e espaços", () => {
    const { people, none } = countRecommenders([mk(1, "Ana"), mk(2, "ana "), mk(3, "Bia"), mk(4), mk(5, "Ána"), mk(6, "Bia"), mk(7, "Caio")]);
    expect(people).toEqual([
      { key: recommenderKey("Ana"), name: "Ana", count: 3 },
      { key: recommenderKey("Bia"), name: "Bia", count: 2 },
      { key: recommenderKey("Caio"), name: "Caio", count: 1 },
    ]);
    expect(none).toBe(1);
  });

  it("lista vazia", () => {
    expect(countRecommenders([])).toEqual({ people: [], none: 0 });
  });
});

describe("matchesFilter", () => {
  it("filtra por pessoa, sem indicação e todos", () => {
    const list = [mk(1, "Ana"), mk(2, "ANA"), mk(3, "Bia"), mk(4)];
    expect(list.filter((m) => matchesFilter(m, recommenderKey("ana"))).map((m) => m.id)).toEqual([1, 2]);
    expect(list.filter((m) => matchesFilter(m, "none")).map((m) => m.id)).toEqual([4]);
    expect(list.filter((m) => matchesFilter(m, "all"))).toHaveLength(4);
  });

  it("um nome chamado 'none' não colide com o filtro sem indicação", () => {
    expect(matchesFilter(mk(1, "none"), "none")).toBe(false);
    expect(matchesFilter(mk(1, "none"), recommenderKey("none"))).toBe(true);
  });
});
