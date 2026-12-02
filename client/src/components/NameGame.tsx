/**
 * "Name it" quiz: a place on the map is highlighted and the player picks its name
 * from four choices, against the clock.
 */
import { useEffect, useRef, useState } from "react";
import type { MapConfig, MapPiece } from "@/lib/mapTypes";
import { GOLD, MUTED, Modal, Stat, btn, choice, fmtTime, h2, lab, roundsFor, shuffle, type FindRound } from "@/components/FindGame";

export const N_CHOICES = 4;
export const NAME_POINTS = 100;   // a correct answer
export const SPEED_MAX = 50;      // extra for answering quickly (timed games only)
export const NAME_WRONG = 25;     // a wrong answer; running out of time scores nothing
const TIMES = [0, 8, 15, 30];      // seconds per question; 0 = no limit
const REVEAL_MS = 1400;

export interface NameState {
  round: FindRound; limit: number; nearby: boolean;
  queue: string[]; idx: number; options: string[];
  picked: string | null; timedOut: boolean;      // set while the answer is being shown
  results: Record<string, { ok: boolean; timedOut: boolean; secs: number }>;
  points: number; start: number; qStart: number; end: number | null;
}

// Wrong answers: anywhere on the map, or (harder) the places nearest the right one
function optionsFor(target: MapPiece, pieces: MapPiece[], nearby: boolean): string[] {
  const others = pieces.filter(p => p.id !== target.id);
  const pool = nearby
    ? [...others].sort((a, b) => Math.hypot(a.cx - target.cx, a.cy - target.cy) - Math.hypot(b.cx - target.cx, b.cy - target.cy)).slice(0, 7)
    : others;
  return shuffle([target.id, ...shuffle(pool).slice(0, N_CHOICES - 1).map(p => p.id)]);
}

export function nameScore(g: NameState) {
  const n = g.queue.length, rs = Object.values(g.results);
  const right = rs.filter(r => r.ok).length, timedOut = rs.filter(r => r.timedOut).length, wrong = rs.length - right - timedOut;
  const answered = rs.filter(r => !r.timedOut);
  const avg = answered.length ? answered.reduce((a, r) => a + r.secs, 0) / answered.length : 0;
  const total = Math.max(0, g.points);
  const pct = n ? total / (NAME_POINTS * n) : 0;
  const t = g.limit ? [1.25, 1.0, 0.75, 0.5] : [0.95, 0.85, 0.7, 0.5];
  const stars = pct >= t[0] ? 5 : pct >= t[1] ? 4 : pct >= t[2] ? 3 : pct >= t[3] ? 2 : 1;
  const secs = Math.round(((g.end ?? Date.now()) - g.start) / 1000);
  return { n, right, wrong, timedOut, avg, total, stars, secs };
}

const bestKey = (map: string, round: string, limit: number, nearby: boolean) => `name:${map}:${round}:${limit}:${nearby ? "near" : "any"}`;
function readBest(map: string, round: string, limit: number, nearby: boolean): { total: number; right: number; n: number } | null {
  try { const s = localStorage.getItem(bestKey(map, round, limit, nearby)); return s ? JSON.parse(s) : null; } catch { return null; }
}

export function useNameGame(pieces: MapPiece[], mapKey: string) {
  const [game, setGameState] = useState<NameState | null>(null);
  const ref = useRef<NameState | null>(null);
  const setGame = (g: NameState | null) => { ref.current = g; setGameState(g); };
  const [newBest, setNewBest] = useState(false);
  const [, tick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byId = (id: string) => pieces.find(p => p.id === id)!;
  const nameOf = (id: string) => byId(id)?.name ?? id;

  function question(g: NameState, idx: number): NameState {
    const t = byId(g.queue[idx]);
    return { ...g, idx, options: optionsFor(t, pieces, g.nearby), picked: null, timedOut: false, qStart: Date.now() };
  }
  function start(round: FindRound, limit: number, nearby: boolean) {
    if (timer.current) clearTimeout(timer.current);
    setNewBest(false);
    const queue = shuffle(round.ids).slice(0, round.key === "r10" ? 10 : round.key === "r20" ? 20 : undefined);
    const now = Date.now();
    setGame(question({ round, limit, nearby, queue, idx: 0, options: [], picked: null, timedOut: false, results: {}, points: 0, start: now, qStart: now, end: null }, 0));
  }
  function next() {
    const g = ref.current; if (!g) return;
    if (g.idx + 1 >= g.queue.length) {
      const done = { ...g, picked: null, end: Date.now() };
      setGame(done);
      const s = nameScore(done), prev = readBest(mapKey, g.round.key, g.limit, g.nearby);
      if (!prev || s.total > prev.total) {
        try { localStorage.setItem(bestKey(mapKey, g.round.key, g.limit, g.nearby), JSON.stringify({ total: s.total, right: s.right, n: s.n })); } catch { /* ignore */ }
        setNewBest(true);
      }
      return;
    }
    setGame(question(g, g.idx + 1));
  }
  function answer(id: string | null) {
    const g = ref.current;
    if (!g || g.end || g.picked !== null || g.timedOut) return;
    const target = g.queue[g.idx], secs = (Date.now() - g.qStart) / 1000;
    const ok = id === target, timedOut = id === null;
    const speed = ok && g.limit ? Math.round(SPEED_MAX * Math.max(0, 1 - secs / g.limit)) : 0;
    const pts = ok ? NAME_POINTS + speed : timedOut ? 0 : -NAME_WRONG;
    setGame({ ...g, picked: id ?? "", timedOut, points: g.points + pts, results: { ...g.results, [target]: { ok, timedOut, secs } } });
    timer.current = setTimeout(next, ok ? 900 : REVEAL_MS);
  }

  // The clock: redraw often for the countdown bar, and run out the question when time is up
  const g = game;
  useEffect(() => {
    if (!g || g.end || g.picked !== null) return;
    const t = setInterval(() => {
      tick(x => x + 1);
      const c = ref.current;
      if (c && c.limit && c.picked === null && !c.end && Date.now() - c.qStart >= c.limit * 1000) answer(null);
    }, 100);
    return () => clearInterval(t);
  }, [g?.idx, g?.picked, g?.end]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Number keys 1–4 answer on a keyboard
  useEffect(() => {
    if (!g || g.end) return;
    const k = (e: KeyboardEvent) => { const i = Number(e.key) - 1; const c = ref.current; if (c && i >= 0 && i < c.options.length) answer(c.options[i]); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [g?.idx, g?.end]); // eslint-disable-line react-hooks/exhaustive-deps

  function stop() { if (timer.current) clearTimeout(timer.current); setGame(null); }
  return { game, newBest, start, answer, stop, nameOf, target: game && !game.end ? game.queue[game.idx] : null };
}

// ─── Setup ────────────────────────────────────────────────────────────────────
export function NameSetup({ cfg, onStart, onClose }: { cfg: MapConfig; onStart: (r: FindRound, limit: number, nearby: boolean) => void; onClose: () => void }) {
  const rounds = roundsFor(cfg.pieces);
  const saved = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
  const [roundKey, setRoundKey] = useState(rounds.length > 1 && cfg.pieces.length > 25 ? "r10" : "all");
  const [limit, setLimit] = useState(Number(saved("nameLimit", "15")));
  const [nearby, setNearby] = useState(saved("nameNearby", "0") === "1");
  const round = rounds.find(r => r.key === roundKey) ?? rounds[0];
  const best = readBest(cfg.key, round.key, limit, nearby);
  const go = () => { try { localStorage.setItem("nameLimit", String(limit)); localStorage.setItem("nameNearby", nearby ? "1" : "0"); } catch { /* ignore */ } onStart(round, limit, nearby); };
  return (
    <Modal onClose={onClose} label="Name it quiz">
      <h2 style={h2}>Name it</h2>
      <p style={{ fontSize: "0.85rem", lineHeight: 1.55, margin: "0 0 14px", color: "#c8d4e0" }}>
        A {cfg.noun} lights up on the map: pick its name from {N_CHOICES} choices. A right answer scores {NAME_POINTS}, plus up to {SPEED_MAX} for
        answering quickly. A wrong answer loses {NAME_WRONG}. If time runs out you score nothing and the quiz moves on.
      </p>
      <div style={lab}>Time for each question</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 14 }}>
        {TIMES.map(t => (
          <button key={t} onClick={() => setLimit(t)} style={choice(limit === t)}>
            <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{t ? `${t} seconds` : "No limit"}</div>
          </button>
        ))}
      </div>
      <div style={lab}>The wrong answers</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6, marginBottom: 14 }}>
        {([[false, "From anywhere", "Easier"], [true, "From nearby", `${cfg.noun[0].toUpperCase() + cfg.noun.slice(1)}s close to the right one: harder`]] as const).map(([v, t, note]) => (
          <button key={t} onClick={() => setNearby(v)} style={choice(nearby === v)}>
            <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{t}</div>
            <div style={{ fontSize: "0.65rem", color: nearby === v ? "#c8b56a" : MUTED, marginTop: 2 }}>{note}</div>
          </button>
        ))}
      </div>
      <div style={lab}>Which places</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
        {rounds.map(r => (
          <button key={r.key} onClick={() => setRoundKey(r.key)} style={{ ...choice(roundKey === r.key), padding: "6px 12px", fontSize: "0.8rem" }}>{r.label}</button>
        ))}
      </div>
      <div style={{ fontSize: "0.75rem", color: MUTED, marginBottom: 14, minHeight: "1.2em" }}>
        {best ? <>Your best with these settings: <strong style={{ color: GOLD }}>{best.total.toLocaleString()}</strong> ({best.right} of {best.n} right)</> : "No score yet with these settings."}
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={onClose} style={btn(false)}>Cancel</button>
        <button onClick={go} style={btn(true)}>Start</button>
      </div>
    </Modal>
  );
}

// ─── During the game ──────────────────────────────────────────────────────────
export function NameHud({ game, nameOf, noun, onAnswer, onExit }: { game: NameState; nameOf: (id: string) => string; noun: string; onAnswer: (id: string) => void; onExit: () => void }) {
  const target = game.queue[game.idx];
  const showing = game.picked !== null || game.timedOut;
  const left = game.limit ? Math.max(0, game.limit - (Date.now() - game.qStart) / 1000) : 0;
  const frac = game.limit ? left / game.limit : 1;
  const ok = showing && game.picked === target;
  const verdict = !showing ? null : ok ? "✓ Right" : game.timedOut ? `Time's up: it's ${nameOf(target)}` : `✗ It's ${nameOf(target)}`;
  return (
    <>
      <div data-ui style={{ position: "absolute", top: 10, left: 10, right: 10, zIndex: 700, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
        <div data-name-hud style={{
          pointerEvents: "auto", width: "min(560px, 100%)", padding: "8px 14px", borderRadius: 10, fontFamily: "Inter, sans-serif",
          background: "rgba(16,27,50,0.95)", border: "1px solid rgba(224,201,127,0.45)", boxShadow: "0 4px 18px rgba(0,0,0,0.6)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "0.6rem", color: MUTED, textTransform: "uppercase", letterSpacing: "0.1em" }}>Question {game.idx + 1} of {game.queue.length}</div>
              <div data-name-verdict style={{ fontSize: "1rem", fontWeight: 600, color: !showing ? GOLD : ok ? "#6ddc6d" : "#ff8a80" }}>
                {verdict ?? `Which ${noun} is lit up?`}
              </div>
            </div>
            <div style={{ textAlign: "right", fontSize: "0.75rem", color: MUTED, whiteSpace: "nowrap" }}>
              Score <strong style={{ color: GOLD }}>{Math.max(0, game.points)}</strong>
              {game.limit > 0 && <div style={{ fontFamily: "monospace", color: left < 3 && !showing ? "#ff8a80" : MUTED }}>{showing ? "—" : `${Math.ceil(left)}s`}</div>}
            </div>
            <button onClick={onExit} style={{ ...btn(false), padding: "3px 10px", fontSize: "0.7rem" }}>Exit</button>
          </div>
          {game.limit > 0 && (
            <div style={{ height: 4, borderRadius: 2, background: "rgba(255,255,255,0.08)", marginTop: 6, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${(showing ? 0 : frac) * 100}%`, background: frac < 0.25 ? "#e06050" : GOLD, transition: "width 0.1s linear" }} />
            </div>
          )}
        </div>
      </div>
      <div data-ui style={{ position: "absolute", bottom: 48, left: 10, right: 10, zIndex: 700, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
        <div data-name-options style={{ pointerEvents: "auto", width: "min(560px, 100%)", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {game.options.map((id, i) => {
            const isRight = id === target, isPicked = id === game.picked;
            const bg = !showing ? "rgba(16,27,50,0.95)" : isRight ? "rgba(60,160,80,0.9)" : isPicked ? "rgba(190,60,60,0.9)" : "rgba(16,27,50,0.7)";
            return (
              <button key={id} data-option={id} disabled={showing} onClick={() => onAnswer(id)} style={{
                padding: "12px 10px", borderRadius: 8, cursor: showing ? "default" : "pointer", fontFamily: "Inter, sans-serif",
                fontSize: "0.95rem", fontWeight: 600, color: showing && !isRight && !isPicked ? MUTED : "#f0f4f8", background: bg,
                border: `1px solid ${showing && isRight ? "#6ddc6d" : "rgba(224,201,127,0.4)"}`, boxShadow: "0 4px 14px rgba(0,0,0,0.5)",
                textAlign: "center", lineHeight: 1.25, minHeight: 48,
              }}>
                <span style={{ fontSize: "0.65rem", color: MUTED, marginRight: 6 }}>{i + 1}</span>{nameOf(id)}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

// ─── Results ──────────────────────────────────────────────────────────────────
export function NameResults({ game, nameOf, newBest, mapKey, onAgain, onClose }: {
  game: NameState; nameOf: (id: string) => string; newBest: boolean; mapKey: string; onAgain: () => void; onClose: () => void;
}) {
  const s = nameScore(game);
  const best = readBest(mapKey, game.round.key, game.limit, game.nearby);
  const missed = game.queue.filter(id => game.results[id] && !game.results[id].ok);
  return (
    <Modal onClose={onClose} label="Quiz results">
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: "0.7rem", color: MUTED, textTransform: "uppercase", letterSpacing: "0.1em" }}>
          Name it · {game.round.label} · {game.limit ? `${game.limit} s each` : "no time limit"} · {game.nearby ? "nearby choices" : "choices from anywhere"}
        </div>
        <div style={{ fontSize: "1.9rem", color: GOLD, letterSpacing: "0.1em", margin: "4px 0" }} aria-label={`${s.stars} stars`}>
          {"★".repeat(s.stars)}<span style={{ color: "#2a3a55" }}>{"★".repeat(5 - s.stars)}</span>
        </div>
        <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: "2.2rem", color: GOLD, fontWeight: 700, lineHeight: 1 }}>{s.total.toLocaleString()}</div>
        <div style={{ fontSize: "0.75rem", color: newBest ? "#6ddc6d" : MUTED, marginTop: 4 }}>
          {newBest ? "New personal best!" : best ? `Your best: ${best.total.toLocaleString()}` : ""}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, margin: "16px 0" }}>
        <Stat label="Right" value={`${s.right}`} sub={`of ${s.n}`} />
        <Stat label="Wrong" value={String(s.wrong)} sub={`−${s.wrong * NAME_WRONG}`} />
        <Stat label="Out of time" value={String(s.timedOut)} sub="no points" />
        <Stat label="Average answer" value={`${s.avg.toFixed(1)} s`} sub={`total ${fmtTime(s.secs)}`} />
      </div>
      {missed.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div style={lab}>Worth another look</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {missed.map(id => (
              <span key={id} style={{ fontSize: "0.75rem", padding: "2px 9px", borderRadius: 12, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#dde6f0" }}>
                {nameOf(id)}{game.results[id].timedOut ? " (out of time)" : ""}
              </span>
            ))}
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={onClose} style={btn(false)}>Back to map</button>
        <button onClick={onAgain} style={btn(true)}>Play again</button>
      </div>
    </Modal>
  );
}
