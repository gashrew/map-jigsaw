import { useRef, useState } from "react";

/**
 * "Lock pieces": when on, pieces can't be dragged, so a drag anywhere moves the whole map
 * (pinch or scroll still zooms) and a quick tap on a piece still opens its information.
 * The choice is remembered across maps and visits.
 */
export function useLockPieces(onTapPiece: (id: string) => void) {
  const [locked, setLockedState] = useState(() => { try { return localStorage.getItem("piecesLocked") === "1"; } catch { return false; } });
  const setLocked = (v: boolean) => { setLockedState(v); try { localStorage.setItem("piecesLocked", v ? "1" : "0"); } catch { /* ignore */ } };
  const tap = useRef<{ x: number; y: number; t: number } | null>(null);
  const down = useRef(0);
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      down.current++;
      tap.current = down.current === 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    },
    onPointerUp: (e: React.PointerEvent) => {
      down.current = Math.max(0, down.current - 1);
      const t = tap.current; tap.current = null;
      if (!locked || !t || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8 || Date.now() - t.t > 600) return;
      const id = (e.target as Element).closest?.("[data-piece]")?.getAttribute("data-piece");
      if (id) onTapPiece(id);
    },
    onPointerCancel: () => { down.current = Math.max(0, down.current - 1); tap.current = null; },
  };
  return { locked, setLocked, handlers };
}
