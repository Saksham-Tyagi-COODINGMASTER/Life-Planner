import { Odometer } from "./effects";
import { Orb } from "@yogesharc/thinking-orbs";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Info,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { currentSession, getAccessToken } from "../lib/auth";
import { cn, errorMessage } from "../lib/format";
import { useEscape } from "../lib/hooks";
import type { MediaItem } from "../lib/types";

/* ------------------------------------------------------------------ toasts */
type ToastKind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}
interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void;
}
const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = "success") => {
      counter.current += 1;
      const id = counter.current;
      setItems((prev) => [...prev.slice(-3), { id, kind, message }]);
      window.setTimeout(() => dismiss(id), kind === "error" ? 6500 : 3800);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[200] flex flex-col items-center gap-2 px-4 sm:bottom-auto sm:right-5 sm:top-5 sm:items-end sm:px-0">
          {items.map((item) => (
            <div
              key={item.id}
              className={cn(
                "pointer-events-auto flex max-w-md items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl animate-pop",
                item.kind === "success" && "border-teal/30 bg-[#0f1f1c]/95 text-teal",
                item.kind === "error" && "border-rose/30 bg-[#241216]/95 text-rose",
                item.kind === "info" && "border-accent/30 bg-[#141327]/95 text-accent-bright",
              )}
              role="status"
            >
              {item.kind === "success" && <CheckCircle2 size={17} className="mt-0.5 shrink-0" />}
              {item.kind === "error" && <XCircle size={17} className="mt-0.5 shrink-0" />}
              {item.kind === "info" && <Info size={17} className="mt-0.5 shrink-0" />}
              <span className="leading-snug text-ink-100">{item.message}</span>
              <button className="ml-2 text-ink-400 hover:text-ink-100" onClick={() => dismiss(item.id)} aria-label="Dismiss">
                <X size={15} />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}

/* ------------------------------------------------------------------ primitives */
export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return <Orb state="working" size={Math.round(size * 2)} speed={1.15} className={cn(className, "lp-loading-orb")} />;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({ variant = "primary", size = "md", loading, icon, children, className, disabled, ...rest }: ButtonProps) {
  const variantClass =
    variant === "primary" ? "btn-primary" : variant === "secondary" ? "btn-secondary" : variant === "danger" ? "btn-danger" : "btn-ghost";
  return (
    <button
      className={cn(variantClass, size === "sm" && "px-3 py-1.5 text-xs rounded-lg", "whitespace-nowrap", className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Spinner size={15} /> : icon}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "teal" | "amber" | "rose" | "sky" | "lime";
  className?: string;
}) {
  const tones: Record<string, string> = {
    neutral: "border-white/10 bg-white/[0.05] text-ink-300",
    accent: "border-accent/30 bg-accent/10 text-accent-bright",
    teal: "border-teal/30 bg-teal/10 text-teal",
    amber: "border-amber/30 bg-amber/10 text-amber",
    rose: "border-rose/30 bg-rose/10 text-rose",
    sky: "border-sky/30 bg-sky/10 text-sky",
    lime: "border-lime/30 bg-lime/10 text-lime",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold", tones[tone], className)}>
      {children}
    </span>
  );
}

export function Card({
  children,
  className,
  padded = true,
  hover = false,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
  hover?: boolean;
}) {
  return <div className={cn("card", padded && "p-5", hover && "card-hover", className)}>{children}</div>;
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-center justify-between gap-3", className)}>
      <h2 className="text-sm font-semibold tracking-tight text-ink-200">{children}</h2>
      {action}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = "#7c6cff",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  accent?: string;
  className?: string;
}) {
  return (
    <div className={cn("card card-hover relative overflow-hidden p-4 sm:p-5", className)}>
      <div
        className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full opacity-20 blur-2xl"
        style={{ background: accent }}
      />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">{label}</p>
        {icon && (
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07]"
            style={{ background: `${accent}1f`, color: accent }}
          >
            {icon}
          </span>
        )}
      </div>
      <p className="mt-2.5 text-2xl font-bold tracking-tight text-ink-50 sm:text-[28px]">{typeof value === "string" || typeof value === "number" ? <Odometer value={value} /> : value}</p>
      {hint && <p className="mt-1.5 text-xs leading-relaxed text-ink-400">{hint}</p>}
    </div>
  );
}

export function ProgressBar({ value, color = "#7c6cff", className, height = "h-2" }: { value: number; color?: string; className?: string; height?: string }) {
  const safe = Math.max(0, Math.min(100, value || 0));
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-white/[0.06]", height, className)}>
      <div
        className="h-full rounded-full transition-all duration-700 ease-out"
        style={{ width: `${safe}%`, background: `linear-gradient(90deg, ${color}, ${color}cc)` }}
      />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-white/[0.015] px-6 py-10 text-center", className)}>
      {icon && <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-white/[0.04] text-ink-400">{icon}</div>}
      <p className="text-sm font-semibold text-ink-200">{title}</p>
      {text && <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-400">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageLoader(_props: { label?: string } = {}) {
  const overlayRef = useRef<HTMLDivElement>(null);

  // Keep the screen covered for the entire loading period. When the loader
  // unmounts, animate a detached copy upward so the newly-ready page is revealed.
  useLayoutEffect(() => {
    return () => {
      const source = overlayRef.current;
      if (!source || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const overlay = source.cloneNode(true) as HTMLDivElement;
      overlay.removeAttribute("data-react-page-loader");
      // The solid loading backdrop must leave with the curtain, otherwise it
      // exposes a blank dark screen after the columns have moved away.
      overlay.style.background = "transparent";
      document.body.appendChild(overlay);
      const columns = [...overlay.querySelectorAll<HTMLElement>(".lp-page-loader-column")];
      columns.forEach((column, index) => {
        // Remove the entrance animation copied from the live loader so it
        // cannot compete with the exit animation.
        column.style.animation = "none";
        column.style.transform = "translate3d(0,0,0)";
        column.animate(
          [{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(0,-110%,0)" }],
          { duration: 760, delay: index * 90, easing: "cubic-bezier(.76,0,.24,1)", fill: "forwards" },
        );
      });
      window.setTimeout(() => overlay.remove(), 760 + Math.max(0, columns.length - 1) * 90 + 80);
    };
  }, []);

  return createPortal(
    <div ref={overlayRef} data-react-page-loader="true" className="lp-page-loader" aria-label="Loading Lifetime Planner" role="status">
      {Array.from({ length: 5 }, (_, index) => (
        <span key={index} className="lp-page-loader-column" style={{ "--column-index": index } as React.CSSProperties} />
      ))}
    </div>,
    document.body,
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <EmptyState
      icon={<AlertTriangle size={20} />}
      title="Something went wrong"
      text={message}
      action={onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button> : undefined}
    />
  );
}

/* ------------------------------------------------------------------ forms */
export function Field({ label, hint, children, className }: { label?: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-relaxed text-ink-500">{hint}</span>}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props;
  return <input className={cn("input", className)} {...rest} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className, ...rest } = props;
  return <textarea className={cn("input min-h-[92px] resize-y leading-relaxed", className)} {...rest} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, children, ...rest } = props;
  return (
    <select className={cn("input appearance-none bg-ink-900 pr-9", className)} {...rest}>
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 text-sm text-ink-300"
    >
      <span
        className={cn(
          "relative h-5 w-9 rounded-full border transition-colors",
          checked ? "border-accent/60 bg-accent/70" : "border-ink-600 bg-ink-800",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-all",
            checked ? "left-[18px]" : "left-0.5",
          )}
        />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-ink-900/70 p-1", className)}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all",
            value === tab.id ? "bg-accent text-white shadow-[0_6px_18px_-8px_var(--color-accent)]" : "text-ink-400 hover:bg-white/[0.05] hover:text-ink-100",
          )}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className={cn("rounded-full px-1.5 py-0.5 text-[10px]", value === tab.id ? "bg-white/20" : "bg-white/[0.06]")}>
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ modal */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  useEscape(open, onClose);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;
  const widths = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" };
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-end justify-center overflow-y-auto bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn("relative my-auto w-full animate-pop rounded-t-2xl border border-white/[0.08] bg-ink-850 shadow-2xl sm:rounded-2xl", widths[size])}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 py-4 sm:px-6">
          <div>
            <h3 className="text-base font-semibold text-ink-50">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-ink-400">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-100" aria-label="Close dialog">
            <X size={18} />
          </button>
        </div>
        <div className="max-h-[72vh] overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] px-5 py-4 sm:px-6">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  danger = true,
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button variant={danger ? "danger" : "primary"} loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-ink-300">{message}</div>
    </Modal>
  );
}


/* ------------------------------------------------------------------ authenticated private image */
const privateImageCache = new Map<string, Promise<string>>();

function loadPrivateImage(src: string, ownerId: string): Promise<string> {
  const cacheKey = `${ownerId}:${src}`;
  const cached = privateImageCache.get(cacheKey);
  if (cached) return cached;

  const request = (async () => {
    const requestWithToken = async (token: string | null) => {
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return fetch(src, { headers, cache: "no-store" });
    };

    let token = await getAccessToken();
    let response = await requestWithToken(token);

    // A token can be revoked or expire server-side before the local expiry time.
    // Refresh once on 401, then retry the private image request with the new token.
    if (response.status === 401) {
      token = await getAccessToken(true);
      if (token) response = await requestWithToken(token);
    }
    if (!response.ok) throw new Error(`Image request failed (${response.status})`);
    return URL.createObjectURL(await response.blob());
  })();

  privateImageCache.set(cacheKey, request);
  void request.catch(() => {
    if (privateImageCache.get(cacheKey) === request) privateImageCache.delete(cacheKey);
  });
  return request;
}

export function AuthenticatedImage({
  src,
  alt = "",
  className,
  draggable,
}: {
  src?: string | null;
  alt?: string;
  className?: string;
  draggable?: boolean;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!src) {
      setObjectUrl(null);
      return;
    }
    let active = true;
    setObjectUrl(null);
    const ownerId = currentSession()?.user.id ?? "signed-out";

    // Multiple copies of the same gallery tile share one authenticated request
    // and one browser object URL instead of downloading the same image repeatedly.
    void loadPrivateImage(src, ownerId)
      .then((url) => { if (active) setObjectUrl(url); })
      .catch(() => { if (active) setObjectUrl(null); });

    return () => { active = false; };
  }, [src]);

  return objectUrl ? (
    <img src={objectUrl} alt={alt} className={className} draggable={draggable} />
  ) : (
    <span className={cn("inline-block", className)} aria-label={alt || "Loading image"} />
  );
}

/* ------------------------------------------------------------------ image upload */
export function ImageUpload({
  onUploaded,
  label = "Upload image",
  currentUrl,
  className,
  compact = false,
}: {
  onUploaded: (media: MediaItem) => void;
  label?: string;
  currentUrl?: string | null;
  className?: string;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const media = await api.uploadImage(file);
      setPreview(media.url);
      toast("Image uploaded and saved to your workspace.");
      onUploaded(media);
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast(message, "error");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const shown = preview || currentUrl || null;

  return (
    <div className={className}>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      {compact ? (
        <Button type="button" variant="secondary" size="sm" loading={busy} icon={<ImagePlus size={15} />} onClick={() => inputRef.current?.click()}>
          {label}
        </Button>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={cn(
            "group relative flex w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/[0.12] bg-ink-900/60 transition hover:border-accent/50 hover:bg-accent/[0.04]",
            shown ? "h-40" : "h-28",
          )}
        >
          {shown ? (
            <>
              <AuthenticatedImage src={shown} alt="Upload preview" className="h-full w-full object-cover" />
              <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">
                {busy ? "Uploading…" : "Change image"}
              </span>
            </>
          ) : (
            <span className="flex flex-col items-center gap-1.5 text-ink-400">
              {busy ? <Spinner size={20} className="text-accent" /> : <UploadCloud size={20} />}
              <span className="text-xs font-medium">{busy ? "Uploading…" : label}</span>
              <span className="text-[10px] text-ink-500">JPEG, PNG, WebP or GIF. Original file is preserved.</span>
            </span>
          )}
        </button>
      )}
      {error && <p className="mt-1.5 text-[11px] text-rose">{error}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ lightbox */
export function Lightbox({ src, caption, onClose }: { src: string | null; caption?: string; onClose: () => void }) {
  useEscape(Boolean(src), onClose);
  if (!src) return null;
  return createPortal(
    <div className="fixed inset-0 z-[180] flex flex-col items-center justify-center bg-black/90 p-4 backdrop-blur-md animate-fade-in" onClick={onClose}>
      <button className="absolute right-5 top-5 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" onClick={onClose} aria-label="Close image">
        <X size={20} />
      </button>
      <img src={src} alt={caption || "Full image"} className="max-h-[82vh] max-w-full rounded-xl object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
      {caption && <p className="mt-4 max-w-2xl text-center text-sm text-ink-300">{caption}</p>}
    </div>,
    document.body,
  );
}
