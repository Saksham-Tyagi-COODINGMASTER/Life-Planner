import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "react-router-dom";
import { Moon, Sun } from "lucide-react";

/** Rolls each digit of a value into place; other characters stay as text. */
export function Odometer({ value }: { value: string | number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const chars = [...String(value)];
  return (
    <span role="img" aria-label={String(value)} className="lp-odo">
      {chars.map((char, i) =>
        /\d/.test(char) ? (
          <span key={chars.length - i} aria-hidden="true" className="lp-odo-digit">
            <span style={{ transform: `translateY(-${ready ? Number(char) : 0}em)` }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <span key={n}>{n}</span>)}
            </span>
          </span>
        ) : (
          <span key={chars.length - i} aria-hidden="true">{char}</span>
        ),
      )}
    </span>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    const apply = () => {
      flushSync(() => setTheme(next));
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("lp-theme", next); } catch { /* storage unavailable */ }
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(apply);
    else apply();
  };
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" onClick={toggle} className="lp-header-action inline-flex" aria-label={label} title={label}>
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

export function ScribbleTransition() {
  const { pathname } = useLocation();
  const last = useRef(pathname);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    setRun((n) => n + 1);
  }, [pathname]);
  if (!run) return null;
  return (
    <div key={run} className="lp-scribble" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
        <path pathLength={1} d="M-12 30 C30 8 60 40 40 52 C18 62 30 18 70 14 C105 16 90 62 60 78 C35 92 20 68 52 58 C85 48 96 92 116 84" />
      </svg>
    </div>
  );
}

export function DecodeText({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const glyphs = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&/<>";
    const start = performance.now() + 350;
    let frame = 0;
    const tick = (now: number) => {
      const done = Math.max(0, Math.floor(((now - start) / 700) * text.length));
      setShown([...text].map((c, i) => (i < done || c === " " ? c : glyphs[Math.floor(Math.random() * glyphs.length)])).join(""));
      if (done < text.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text]);
  return (
    <span aria-label={text} role="text">
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}

/** One listener tilts whichever card is under a mouse and places its glow. */
export function CardTilt() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce), (hover: none)").matches) return;
    let active: HTMLElement | null = null;
    const reset = () => {
      if (active) active.style.transform = "";
      active?.classList.remove("is-tilting");
      active = null;
    };
    const move = (event: PointerEvent) => {
      const card = (event.target as Element).closest<HTMLElement>(".card");
      if (card !== active) reset();
      if (!card) return;
      active = card;
      const box = card.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      card.style.setProperty("--mx", `${x * 100}%`);
      card.style.setProperty("--my", `${y * 100}%`);
      card.classList.add("is-tilting");
      // Big panels and anything being typed in stay flat.
      const flat = box.width > 700 || box.height > 600 || card.contains(document.activeElement);
      card.style.transform = flat ? "" : `perspective(900px) rotateX(${(0.5 - y) * 9}deg) rotateY(${(x - 0.5) * 9}deg) translateY(-2px)`;
    };
    document.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", reset);
    return () => {
      reset();
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", reset);
    };
  }, []);
  return null;
}
