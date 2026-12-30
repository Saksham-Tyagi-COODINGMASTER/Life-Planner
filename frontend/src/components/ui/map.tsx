import { createContext, forwardRef, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type * as MapLibre from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

type Theme = "dark" | "light";
type ContextValue = { map: MapLibre.Map | null; lib: typeof MapLibre | null; loaded: boolean; theme: Theme };
const MapContext = createContext<ContextValue | null>(null);
function useMapContext() { const value = useContext(MapContext); if (!value) throw new Error("Map components must be rendered inside Map."); return value; }

export interface MapProps { children?: ReactNode; className?: string; center?: [number, number]; zoom?: number; theme?: Theme; projection?: { type: string }; onClick?: (coords: { longitude: number; latitude: number }) => void; }
export const Map = forwardRef<MapLibre.Map, MapProps>(function Map({ children, className = "", center = [0, 20], zoom = 1.45, theme = "dark", onClick }, forwardedRef) {
  const containerRef = useRef<HTMLDivElement>(null); const mapRef = useRef<MapLibre.Map | null>(null); const onClickRef = useRef(onClick);
  const [lib, setLib] = useState<typeof MapLibre | null>(null); const [loaded, setLoaded] = useState(false); onClickRef.current = onClick;
  useEffect(() => {
    let cancelled = false; let instance: MapLibre.Map | null = null;
    import("maplibre-gl").then((module) => {
      if (cancelled || !containerRef.current) return;
      if (!module.getWorkerUrl()) module.setWorkerUrl(`https://unpkg.com/maplibre-gl@${module.getVersion()}/dist/maplibre-gl-worker.mjs`);
      instance = new module.Map({ container: containerRef.current, style: theme === "dark" ? "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json" : "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json", center, zoom, renderWorldCopies: false, attributionControl: { compact: true }, pitchWithRotate: false });
      instance.on("load", () => setLoaded(true)); instance.on("click", (event) => onClickRef.current?.({ longitude: event.lngLat.lng, latitude: event.lngLat.lat }));
      mapRef.current = instance; setLib(module); if (typeof forwardedRef === "function") forwardedRef(instance); else if (forwardedRef) forwardedRef.current = instance;
    }).catch((error: unknown) => console.error("Unable to load the World Memories map:", error));
    return () => { cancelled = true; if (instance) instance.remove(); mapRef.current = null; setLoaded(false); };
    // The map is intentionally initialized once; callbacks are kept current in refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const context = useMemo(() => ({ map: mapRef.current, lib, loaded, theme }), [lib, loaded, theme]);
  return <MapContext.Provider value={context}><div ref={containerRef} className={`relative h-full min-h-[360px] w-full overflow-hidden bg-[#090d14] ${className}`}>
    {!loaded && <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#090d14] text-xs tracking-wide text-slate-400"><span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-sky-400" />Preparing your world map…</div>}
    {loaded && children}
  </div></MapContext.Provider>;
});
Map.displayName = "Map";

export interface MapMarkerProps { longitude: number; latitude: number; children: ReactNode; onClick?: (event: MouseEvent) => void; anchor?: "center" | "top" | "bottom" | "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right"; offset?: number | [number, number]; }
export function MapMarker({ longitude, latitude, children, onClick, anchor = "bottom", offset = 0 }: MapMarkerProps) {
  const { map, lib, loaded } = useMapContext(); const [element, setElement] = useState<HTMLDivElement | null>(null); const markerRef = useRef<MapLibre.Marker | null>(null); const clickRef = useRef(onClick); clickRef.current = onClick;
  useEffect(() => { if (!map || !lib || !loaded) return; const node = document.createElement("div"); node.className = "lp-mapcn-marker"; setElement(node);
    const marker = new lib.Marker({ element: node, anchor, offset: typeof offset === "number" ? [0, offset] : offset }).setLngLat([longitude, latitude]).addTo(map); const handleClick = (event: MouseEvent) => { event.stopPropagation(); clickRef.current?.(event); }; node.addEventListener("click", handleClick); markerRef.current = marker;
    return () => { node.removeEventListener("click", handleClick); marker.remove(); markerRef.current = null; setElement(null); };
  }, [map, lib, loaded]);
  useEffect(() => { markerRef.current?.setLngLat([longitude, latitude]); }, [longitude, latitude]);
  return element ? createPortal(children, element) : null;
}
export function MarkerContent({ children, className = "" }: { children: ReactNode; className?: string }) { return <div className={`cursor-pointer ${className}`}>{children}</div>; }
export function MapControls({ position = "bottom-right", showZoom = true, showCompass = true, showFullscreen = true }: { position?: "top-left" | "top-right" | "bottom-left" | "bottom-right"; showZoom?: boolean; showCompass?: boolean; showFullscreen?: boolean }) {
  const { map, lib, loaded } = useMapContext(); const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => { if (!map || !lib || !loaded) return; const control = new lib.NavigationControl({ showZoom, showCompass }); map.addControl(control, position); return () => { map.removeControl(control); }; }, [map, lib, loaded, position, showZoom, showCompass]);
  const toggleFullscreen = useCallback(() => { const target = map?.getContainer().parentElement; if (!target) return; if (document.fullscreenElement) void document.exitFullscreen(); else void target.requestFullscreen?.(); }, [map]);
  useEffect(() => { const sync = () => setFullscreen(Boolean(document.fullscreenElement)); document.addEventListener("fullscreenchange", sync); return () => document.removeEventListener("fullscreenchange", sync); }, []);
  return showFullscreen ? <button type="button" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit map fullscreen" : "Map fullscreen"} className={`absolute z-20 flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#111722]/90 text-lg text-slate-200 shadow-lg backdrop-blur hover:bg-[#202b3b] ${position.includes("top") ? "top-3" : "bottom-3"} ${position.includes("left") ? "left-3" : "right-3"}`}>⛶</button> : null;
}
