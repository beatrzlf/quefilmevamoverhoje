"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SearchBar from "@/components/SearchBar";
import Wheel from "@/components/Wheel";
import MovieCard from "@/components/MovieCard";
import Confetti from "@/components/Confetti";
import RecommenderTag from "@/components/RecommenderTag";
import Toast, { type ToastData } from "@/components/Toast";
import { ProvidersFull, ProvidersInline } from "@/components/WatchProviders";
import type { Movie } from "@/lib/types";
import { emptyState, loadState, mergeState, MAX_IMPORT_BYTES, parseImport, saveState, type SavedState } from "@/lib/storage";
import { entryToMovie, exportText, hasWatchedDate, parseText, pickBestMatch, withRecommender, type TextEntry } from "@/lib/textList";
import { sanitizeRecommender } from "@/lib/validation";
import { randomIndex, targetRotation } from "@/lib/roulette";
import { posterUrl } from "@/lib/poster";
import { countRecommenders, matchesFilter, NO_RECOMMENDER, type RecommenderFilter } from "@/lib/recommenders";
import { AUTHOR_NAME, AUTHOR_URL } from "@/lib/site";

export default function Home() {
  const [state, setState] = useState<SavedState>(emptyState);
  const [loaded, setLoaded] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [picked, setPicked] = useState<Movie | null>(null);
  const [showWatched, setShowWatched] = useState(false);
  const [showNoStreaming, setShowNoStreaming] = useState(false);
  const [filter, setFilter] = useState<RecommenderFilter>("all");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    setState(loadState());
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) saveState(state);
  }, [state, loaded]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (picked && !d.open) d.showModal();
    if (!picked && d.open) d.close();
  }, [picked]);

  const { suggestions, watched, noStreaming } = state;
  const hasAny = suggestions.length > 0 || watched.length > 0 || noStreaming.length > 0;
  // Filtro por quem indicou: só aparece se alguém foi marcado. A roleta gira só com os filmes filtrados.
  const recommenders = countRecommenders(suggestions);
  const showFilter = recommenders.people.length > 0;
  const activeFilter: RecommenderFilter =
    !showFilter ||
    (filter === NO_RECOMMENDER ? recommenders.none === 0 : filter !== "all" && !recommenders.people.some((p) => p.key === filter))
      ? "all"
      : filter;
  const pool = activeFilter === "all" ? suggestions : suggestions.filter((m) => matchesFilter(m, activeFilter));
  const filterName = recommenders.people.find((p) => p.key === activeFilter)?.name;
  const isAdded = useCallback((id: number) => suggestions.some((m) => m.id === id), [suggestions]);

  /** Mostra o toast de confirmação no rodapé. */
  const notify = (text: string) => setToast({ id: Date.now(), text });
  const label = (m: Pick<Movie, "title" | "year">) => (m.year ? `${m.title} (${m.year})` : m.title);
  const findIn = (list: Movie[], id: number) => list.find((m) => m.id === id);

  async function addMovie(movie: Movie) {
    if (!isAdded(movie.id)) notify(`${label(movie)} adicionado à lista`);
    // Se estava em "Streaming não encontrado", adicionar de novo traz o filme de volta para a roleta.
    setState((s) =>
      s.suggestions.some((m) => m.id === movie.id)
        ? s
        : { ...s, suggestions: [...s.suggestions, movie], noStreaming: s.noStreaming.filter((m) => m.id !== movie.id) },
    );
    // Busca o ID do IMDb em segundo plano (melhor esforço).
    try {
      const res = await fetch(`/api/movie/${movie.id}`);
      if (!res.ok) return;
      const { movie: full } = (await res.json()) as { movie: Movie };
      setState((s) => ({
        ...s,
        suggestions: s.suggestions.map((m) => (m.id === full.id ? { ...m, imdbId: full.imdbId, overview: full.overview || m.overview } : m)),
      }));
    } catch {
      /* ignora */
    }
  }

  function setRecommendedBy(id: number, name: string) {
    const by = sanitizeRecommender(name);
    setState((s) => ({
      ...s,
      suggestions: s.suggestions.map((m) => {
        if (m.id !== id) return m;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { recommendedBy, ...rest } = m;
        return by ? { ...rest, recommendedBy: by } : rest;
      }),
    }));
  }

  function removeMovie(id: number) {
    const m = findIn(suggestions, id);
    if (m) notify(`${m.title} removido da lista`);
    setState((s) => ({ ...s, suggestions: s.suggestions.filter((m) => m.id !== id) }));
  }

  function markWatched(movie: Movie) {
    notify(`${movie.title} foi para Já assistidos`);
    setState((s) => ({
      suggestions: s.suggestions.filter((m) => m.id !== movie.id),
      watched: [{ ...movie, watchedAt: new Date().toISOString() }, ...s.watched.filter((m) => m.id !== movie.id)],
      noStreaming: s.noStreaming.filter((m) => m.id !== movie.id),
    }));
  }

  /** Tira o filme da roleta e guarda em "Streaming não encontrado". */
  function markNoStreaming(movie: Movie) {
    notify(`${movie.title} foi para Streaming não encontrado`);
    setState((s) => ({
      ...s,
      suggestions: s.suggestions.filter((m) => m.id !== movie.id),
      noStreaming: [movie, ...s.noStreaming.filter((m) => m.id !== movie.id)],
    }));
  }

  function backToRoulette(id: number) {
    const m = findIn(noStreaming, id);
    if (m) notify(`${m.title} voltou para a roleta`);
    setState((s) => {
      const m = s.noStreaming.find((x) => x.id === id);
      if (!m) return s;
      return {
        ...s,
        suggestions: s.suggestions.some((x) => x.id === id) ? s.suggestions : [...s.suggestions, m],
        noStreaming: s.noStreaming.filter((x) => x.id !== id),
      };
    });
  }

  function removeNoStreaming(id: number) {
    const m = findIn(noStreaming, id);
    if (m) notify(`${m.title} removido`);
    setState((s) => ({ ...s, noStreaming: s.noStreaming.filter((m) => m.id !== id) }));
  }

  function restore(id: number) {
    const w = findIn(watched, id);
    if (w) notify(`${w.title} voltou para a lista`);
    setState((s) => {
      const m = s.watched.find((w) => w.id === id);
      if (!m) return s;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { watchedAt, ...movie } = m;
      return {
        ...s,
        suggestions: s.suggestions.some((x) => x.id === id) ? s.suggestions : [...s.suggestions, movie],
        watched: s.watched.filter((w) => w.id !== id),
      };
    });
  }

  function clearAll() {
    if (window.confirm("Apagar todas as sugestões, o histórico e a lista sem streaming deste navegador?")) {
      setState(emptyState);
      setNotice(null);
      notify("Lista apagada");
    }
  }

  const [importing, setImporting] = useState<string | null>(null);

  function exportList() {
    const blob = new Blob([exportText(state)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `roleta-de-filmes-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Lista exportada em .txt");
  }

  /** Transforma uma linha do .txt em filme: pelo ID do TMDB ou buscando o título. */
  async function resolveEntry(e: TextEntry): Promise<Movie | null> {
    try {
      if (e.tmdbId) {
        const res = await fetch(`/api/movie/${e.tmdbId}`);
        if (res.ok) return withRecommender(((await res.json()) as { movie: Movie }).movie, e);
        return entryToMovie(e);
      }
      if (e.title.length < 2) return null;
      const res = await fetch(`/api/search?q=${encodeURIComponent(e.title)}`);
      if (!res.ok) return null;
      const best = pickBestMatch(e, ((await res.json()) as { results: Movie[] }).results);
      return best && withRecommender(best, e);
    } catch {
      return entryToMovie(e);
    }
  }

  async function resolveAll(entries: TextEntry[], label: string, offset: number, total: number) {
    const found: Movie[] = [];
    const missing: string[] = [];
    // Poucas requisições por vez para respeitar o limite da API.
    for (let i = 0; i < entries.length; i += 4) {
      const batch = entries.slice(i, i + 4);
      setImporting(`Importando ${label}… ${Math.min(offset + i + batch.length, total)}/${total}`);
      const res = await Promise.all(batch.map(resolveEntry));
      res.forEach((m, j) => (m ? found.push(batch[j].watchedAt ? { ...m, watchedAt: batch[j].watchedAt } as Movie : m) : missing.push(batch[j].title)));
    }
    return { found, missing };
  }

  async function importList(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("Arquivo grande demais (máx. 1 MB).");
      const text = await file.text();
      let incoming: SavedState;
      let missing: string[] = [];
      if (text.trimStart().startsWith("{")) {
        // Compatibilidade com arquivos .json exportados pela versão anterior.
        incoming = parseImport(text);
      } else {
        const parsed = parseText(text);
        const total = parsed.suggestions.length + parsed.watched.length + parsed.noStreaming.length;
        const sug = await resolveAll(parsed.suggestions, "filmes", 0, total);
        const wat = await resolveAll(parsed.watched, "filmes", parsed.suggestions.length, total);
        const nos = await resolveAll(parsed.noStreaming, "filmes", parsed.suggestions.length + parsed.watched.length, total);
        const now = new Date().toISOString();
        const uniq = (list: Movie[]) => list.filter((m, i) => list.findIndex((x) => x.id === m.id) === i);
        incoming = { suggestions: uniq(sug.found), watched: uniq(wat.found).map((m) => ({ ...m, watchedAt: (m as Movie & { watchedAt?: string }).watchedAt ?? now })), noStreaming: uniq(nos.found) };
        missing = [...sug.missing, ...wat.missing, ...nos.missing];
      }
      setImporting(null);
      if (!incoming.suggestions.length && !incoming.watched.length && !incoming.noStreaming.length) throw new Error("Nenhum filme do arquivo foi encontrado.");
      const hasCurrent = hasAny;
      const nosText = incoming.noStreaming.length ? `, ${incoming.noStreaming.length} sem streaming` : "";
      const replace =
        hasCurrent &&
        !window.confirm(
          `Importar ${incoming.suggestions.length} sugestões, ${incoming.watched.length} assistidos${nosText}.\n\nOK = juntar com a lista atual\nCancelar = substituir a lista atual`,
        );
      setState((s) => (replace || !hasCurrent ? incoming : mergeState(s, incoming)));
      const miss = missing.length ? ` Não encontrei: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}.` : "";
      const summary = `Importado: ${incoming.suggestions.length} sugestões, ${incoming.watched.length} assistidos${nosText}.`;
      // Sem pendências, basta o toast. Se faltou algum título, o aviso fixo fica para dar tempo de ler a lista.
      if (missing.length) setNotice({ kind: "error", text: `${summary}${miss}` });
      else {
        setNotice(null);
        notify(summary);
      }
    } catch (err) {
      setImporting(null);
      setNotice({ kind: "error", text: (err as Error).message });
    }
  }

  function spin() {
    if (spinning || pool.length === 0) return;
    setPicked(null);
    const idx = randomIndex(pool.length);
    setPendingId(pool[idx].id);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = targetRotation(idx, pool.length, rotation, reduce ? 0 : 5);
    if (reduce) {
      setRotation(next);
      setPicked(pool[idx]);
      return;
    }
    setSpinning(true);
    setRotation(next);
  }

  function onSpinEnd() {
    setSpinning(false);
    const m = suggestions.find((x) => x.id === pendingId) ?? null;
    setPicked(m);
  }

  return (
    <main className="container">
      <header className="hero">
        <h1>
          Qual filme <span className="accent">vamo ver</span> hoje?
        </h1>
        <p className="muted">Cada um sugere um filme, a roleta decide. Sem briga.</p>
      </header>

      <SearchBar onAdd={addMovie} isAdded={isAdded} />

      <section className="layout">
        <div className="wheel-col">
          <Wheel movies={pool} rotation={rotation} spinning={spinning} onSpinEnd={onSpinEnd} />
          <button className="btn primary big" onClick={spin} disabled={spinning || pool.length === 0}>
            {spinning ? "Girando…" : suggestions.length === 0 ? "Adicione filmes para girar" : "🎲 Girar a roleta"}
          </button>
          {activeFilter !== "all" && (
            <p className="wheel-filter-note">
              Só {activeFilter === NO_RECOMMENDER ? "filmes sem indicação" : <>indicados por <strong>{filterName}</strong></>} ·{" "}
              <button type="button" className="link-btn" onClick={() => setFilter("all")} disabled={spinning}>ver todos</button>
            </p>
          )}
        </div>

        <div className="list-col">
          <div className="list-head">
            <h2>Sugestões <span className="count">{suggestions.length}</span></h2>
            <div className="list-tools">
              <span className="tip">
                <button className="btn ghost small" aria-describedby="tip-importar" onClick={() => fileRef.current?.click()} disabled={spinning || importing !== null}>⬆ Importar</button>
                <span id="tip-importar" role="tooltip" className="tip-text">
                  Aceita <strong>.txt</strong> (um filme por linha) ou <strong>.json</strong> exportado por versões antigas.
                </span>
              </span>
              <span className="tip">
                <button className="btn ghost small" aria-describedby="tip-exportar" onClick={exportList} disabled={!hasAny}>⬇ Exportar</button>
                <span id="tip-exportar" role="tooltip" className="tip-text">
                  Baixa a lista em <strong>.txt</strong>, um filme por linha. Dá para importar de volta depois.
                </span>
              </span>
              {hasAny && (
                <button className="btn ghost small" onClick={clearAll} disabled={spinning}>Limpar tudo</button>
              )}
              <input ref={fileRef} type="file" accept=".txt,text/plain,.json,application/json" hidden onChange={importList} />
            </div>
          </div>
          {importing && <p className="notice ok" role="status">{importing}</p>}
          {notice && !importing && (
            <p className={`notice ${notice.kind}`} role="status">
              {notice.text}
              <button className="notice-close" onClick={() => setNotice(null)} aria-label="Fechar aviso">×</button>
            </p>
          )}

          {showFilter && (
            <div className="rec-filter" role="group" aria-label="Filtrar por quem indicou">
              <span className="rec-filter-label">Indicados por</span>
              <button type="button" className="chip" aria-pressed={activeFilter === "all"} onClick={() => setFilter("all")} disabled={spinning}>
                Todos <span className="chip-n">{suggestions.length}</span>
              </button>
              {recommenders.people.map((p) => (
                <button key={p.key} type="button" className="chip" aria-pressed={activeFilter === p.key} onClick={() => setFilter(p.key)} disabled={spinning}>
                  {p.name} <span className="chip-n">{p.count}</span>
                </button>
              ))}
              {recommenders.none > 0 && (
                <button type="button" className="chip muted-chip" aria-pressed={activeFilter === NO_RECOMMENDER} onClick={() => setFilter(NO_RECOMMENDER)} disabled={spinning}>
                  Sem indicação <span className="chip-n">{recommenders.none}</span>
                </button>
              )}
            </div>
          )}

          {suggestions.length === 0 ? (
            <p className="empty">Nenhuma sugestão ainda. Use a busca acima para adicionar filmes. 🍿</p>
          ) : (
            <ul className="movie-list">
              {pool.map((m) => (
                <li key={m.id}>
                  <MovieCard movie={m} meta={<ProvidersInline movieId={m.id} title={m.title} />}>
                    <RecommenderTag name={m.recommendedBy} title={m.title} disabled={spinning} onChange={(name) => setRecommendedBy(m.id, name)} />
                    <div className="actions">
                      <button className="btn small" onClick={() => markWatched(m)} disabled={spinning}>✓ Já assisti</button>
                      <button className="btn ghost small" onClick={() => removeMovie(m.id)} disabled={spinning} aria-label={`Remover ${m.title}`}>Remover</button>
                    </div>
                  </MovieCard>
                </li>
              ))}
            </ul>
          )}

          {watched.length > 0 && (
            <details className="watched" open={showWatched} onToggle={(e) => setShowWatched((e.target as HTMLDetailsElement).open)}>
              <summary>Já assistidos ({watched.length})</summary>
              <ul>
                {watched.map((m) => (
                  <li key={m.id}>
                    <span>
                      {m.title} {m.year && <span className="muted">({m.year})</span>}
                      {(m.recommendedBy || hasWatchedDate(m.watchedAt)) && (
                        <span className="row-meta">
                          {m.recommendedBy && <>indicado por {m.recommendedBy}</>}
                          {m.recommendedBy && hasWatchedDate(m.watchedAt) && " · "}
                          {hasWatchedDate(m.watchedAt) && (
                            <>assistido em <time dateTime={m.watchedAt}>{new Date(m.watchedAt).toLocaleDateString("pt-BR")}</time></>
                          )}
                        </span>
                      )}
                    </span>
                    <button className="btn ghost small" onClick={() => restore(m.id)}>Voltar para a lista</button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {noStreaming.length > 0 && (
            <details className="watched" open={showNoStreaming} onToggle={(e) => setShowNoStreaming((e.target as HTMLDetailsElement).open)}>
              <summary>Streaming não encontrado ({noStreaming.length})</summary>
              <ul>
                {noStreaming.map((m) => (
                  <li key={m.id}>
                    <span>
                      {m.title} {m.year && <span className="muted">({m.year})</span>}
                      {m.recommendedBy && <span className="row-meta">indicado por {m.recommendedBy}</span>}
                    </span>
                    <span className="row-actions">
                      <button className="btn ghost small" onClick={() => backToRoulette(m.id)} disabled={spinning}>Voltar para a roleta</button>
                      <button className="btn ghost small" onClick={() => removeNoStreaming(m.id)} aria-label={`Remover ${m.title}`}>Remover</button>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </section>

      <Toast toast={toast} onDone={clearToast} />

      <dialog ref={dialogRef} className="result" onClose={() => setPicked(null)}>
        <Confetti trigger={picked?.id ?? null} />
        {picked && (
          <div className="result-body">
            <p className="eyebrow">Hoje é dia de…</p>
            <div className="result-main">
              {posterUrl(picked.posterPath, "w342") ? (
                <img src={posterUrl(picked.posterPath, "w342")!} alt={`Pôster de ${picked.title}`} />
              ) : (
                <div className="poster-ph big" aria-hidden>🎬</div>
              )}
              <div>
                <h2>
                  {picked.title} {picked.year && <span className="muted">({picked.year})</span>}
                </h2>
                {picked.recommendedBy && (
                  <p className="result-by">Indicado por <strong>{picked.recommendedBy}</strong></p>
                )}
                {picked.rating !== null && <span className="badge">★ {picked.rating.toFixed(1)} no TMDB</span>}
                {picked.overview && <p className="overview">{picked.overview}</p>}
                <p className="links">
                  {picked.imdbId && (
                    <a href={`https://www.imdb.com/title/${picked.imdbId}/`} target="_blank" rel="noopener noreferrer">Ver no IMDb ↗</a>
                  )}
                  <a href={`https://www.themoviedb.org/movie/${picked.id}`} target="_blank" rel="noopener noreferrer">Ver no TMDB ↗</a>
                </p>
              </div>
            </div>
            <ProvidersFull movieId={picked.id} title={picked.title} />
            <div className="result-actions">
              <button className="btn primary" onClick={() => { markWatched(picked); setPicked(null); }}>
                ✓ Vamos ver! (tirar da roleta)
              </button>
              <button className="btn" onClick={() => { setPicked(null); setTimeout(spin, 50); }}>Girar de novo</button>
              <button className="btn ghost" onClick={() => { markNoStreaming(picked); setPicked(null); }} title="Tira o filme da roleta e guarda na lista Streaming não encontrado">
                Não achei em streaming
              </button>
              <button className="btn ghost" onClick={() => setPicked(null)}>Fechar</button>
            </div>
          </div>
        )}
      </dialog>

      <footer className="footer">
        <p>
          Dados e imagens de filmes fornecidos pelo{" "}
          <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">TMDB</a>. Este produto usa a API do TMDB, mas não é
          endossado nem certificado pelo TMDB. Links para o IMDb são apenas referências externas.
        </p>
        <p>
          Informações de onde assistir fornecidas pela{" "}
          <a href="https://www.justwatch.com/br" target="_blank" rel="noopener noreferrer">JustWatch</a>, via TMDB.
        </p>
        <p>Nada fica guardado no servidor: a lista vive só neste navegador. Use Exportar para salvar a lista em .txt e Importar para trazê-la de volta, em qualquer aparelho.</p>
        <p className="credit">
          Feito com 🍿 por{" "}
          <a href={AUTHOR_URL} target="_blank" rel="noopener author">{AUTHOR_NAME}</a>
        </p>
      </footer>
    </main>
  );
}
