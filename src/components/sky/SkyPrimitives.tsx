import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MOTION_MS, usePresence, usePresenceEntered, useSheetDrag } from "../../lib/motion";
import { useTaskComposerViewport } from "./useTaskComposerViewport";
import { useKeyboardOverlap } from "../../lib/keyboard";
import { useDialogFocus } from "../shared/dialogFocus";
import { BookOpen, Heart, LayoutGrid, Star, Sunrise, Sun, Sunset, Moon } from "lucide-react";
import { useThemeState } from "../../theme/store";
import { STYLES } from "../../theme/styles";

/* ── Pixel icon set (7×7 dot-matrix paths from the design prototype) ─────────────────────────── */
const PIXEL_PATHS = [
  "M1 4h0M4 4h0M16 4h0M19 4h0M1 7h0M7 7h0M13 7h0M19 7h0M1 10h0M10 10h0M19 10h0M1 13h0M10 13h0M19 13h0M1 16h0M4 16h0M10 16h0M16 16h0M19 16h0M7 19h0M10 19h0M13 19h0",
  "M4 4h0M7 4h0M13 4h0M16 4h0M1 7h0M4 7h0M7 7h0M10 7h0M13 7h0M16 7h0M19 7h0M1 10h0M4 10h0M7 10h0M10 10h0M13 10h0M16 10h0M19 10h0M4 13h0M7 13h0M10 13h0M13 13h0M16 13h0M7 16h0M10 16h0M13 16h0M10 19h0",
  "M1 1h0M4 1h0M7 1h0M13 1h0M16 1h0M19 1h0M1 4h0M7 4h0M13 4h0M19 4h0M1 7h0M4 7h0M7 7h0M13 7h0M16 7h0M19 7h0M1 13h0M4 13h0M7 13h0M13 13h0M16 13h0M19 13h0M1 16h0M7 16h0M13 16h0M19 16h0M1 19h0M4 19h0M7 19h0M13 19h0M16 19h0M19 19h0",
  "M10 1h0M10 4h0M7 7h0M10 7h0M13 7h0M1 10h0M4 10h0M7 10h0M10 10h0M13 10h0M16 10h0M19 10h0M4 13h0M7 13h0M10 13h0M13 13h0M16 13h0M4 16h0M7 16h0M13 16h0M16 16h0M1 19h0M19 19h0",
  "M10 4h0M4 7h0M16 7h0M7 10h0M10 10h0M13 10h0M4 13h0M7 13h0M10 13h0M13 13h0M16 13h0M1 19h0M4 19h0M7 19h0M10 19h0M13 19h0M16 19h0M19 19h0",
  "M10 1h0M4 4h0M16 4h0M7 7h0M10 7h0M13 7h0M1 10h0M7 10h0M10 10h0M13 10h0M19 10h0M7 13h0M10 13h0M13 13h0M4 16h0M16 16h0M10 19h0",
  "M7 7h0M10 7h0M13 7h0M4 10h0M7 10h0M10 10h0M13 10h0M16 10h0M1 13h0M4 13h0M7 13h0M10 13h0M13 13h0M16 13h0M19 13h0M4 19h0M7 19h0M10 19h0M13 19h0M16 19h0",
  "M7 1h0M10 1h0M13 1h0M4 4h0M7 4h0M1 7h0M4 7h0M7 7h0M1 10h0M4 10h0M7 10h0M1 13h0M4 13h0M7 13h0M19 13h0M4 16h0M7 16h0M16 16h0M7 19h0M10 19h0M13 19h0",
] as const;

export const STYLE_ICONS = [
  "M10 4h0M4 7h0M16 7h0M7 10h0M10 10h0M13 10h0M4 13h0M7 13h0M10 13h0M13 13h0M16 13h0M1 19h0M4 19h0M7 19h0M10 19h0M13 19h0M16 19h0M19 19h0",
  "M10 1h0M4 4h0M16 4h0M7 7h0M10 7h0M13 7h0M1 10h0M7 10h0M10 10h0M13 10h0M19 10h0M7 13h0M10 13h0M13 13h0M4 16h0M16 16h0M10 19h0",
  "M7 7h0M10 7h0M13 7h0M4 10h0M7 10h0M10 10h0M13 10h0M16 10h0M1 13h0M4 13h0M7 13h0M10 13h0M13 13h0M16 13h0M19 13h0M4 19h0M7 19h0M10 19h0M13 19h0M16 19h0",
  "M7 1h0M10 1h0M13 1h0M4 4h0M7 4h0M1 7h0M4 7h0M7 7h0M1 10h0M4 10h0M7 10h0M1 13h0M4 13h0M7 13h0M19 13h0M4 16h0M7 16h0M16 16h0M7 19h0M10 19h0M13 19h0",
  "M4 1h0M7 1h0M10 1h0M13 1h0M4 4h0M13 4h0M16 4h0M4 7h0M16 7h0M4 10h0M10 10h0M16 10h0M4 13h0M16 13h0M4 16h0M10 16h0M16 16h0M4 19h0M7 19h0M10 19h0M13 19h0M16 19h0",
  "M1 1h0M7 1h0M13 1h0M19 1h0M1 7h0M7 7h0M13 7h0M19 7h0M1 13h0M7 13h0M13 13h0M19 13h0M1 19h0M7 19h0M13 19h0M19 19h0",
] as const;

export function PixelIcon({ path, size = 18, className }: { path: string; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      aria-hidden="true"
      className={className}
    >
      <path d={path} />
    </svg>
  );
}

const SUBJECT_GLYPHS = [BookOpen, Heart, LayoutGrid, Star, Sunrise, Sun, Sunset, Moon];

export function SubjectGlyph({ path, size }: { path: string; size: number }) {
  const { style } = useThemeState();
  const Glyph = SUBJECT_GLYPHS[PIXEL_PATHS.indexOf(path as typeof PIXEL_PATHS[number])];
  return (style === "sprout" || style === "rooftop") && Glyph
    ? <Glyph size={size + 2} strokeWidth={1.8} aria-hidden="true" />
    : <PixelIcon path={path} size={size} />;
}

export function subjectIcon(category: { id: string; icon?: string } | null, index: number): string {
  if (category?.icon && /^\d+$/.test(category.icon)) {
    const n = Number(category.icon) % PIXEL_PATHS.length;
    return PIXEL_PATHS[n];
  }
  if (category?.icon && PIXEL_PATHS.includes(category.icon as never)) return category.icon;
  return PIXEL_PATHS[index % PIXEL_PATHS.length];
}

export function styleIcon(style: string): string {
  const ids = ["morning", "noon", "dusk", "night", "paper", "glyph"];
  return STYLE_ICONS[Math.max(0, ids.indexOf(style)) % STYLE_ICONS.length];
}

/* ── Utility icons (thin outline, matching the design) ────────────────────────────────────────── */
const line = (d: string, size = 18, width = 1.7) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export const BackIcon = ({ size = 18 }: { size?: number }) => line("M15 5l-7 7 7 7", size);
export const PrevWeekIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
    <path d="M13 1h0M10 4h0M7 7h0M4 10h0M7 13h0M10 16h0M13 19h0" />
  </svg>
);
export const NextWeekIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
    <path d="M7 1h0M10 4h0M13 7h0M16 10h0M13 13h0M10 16h0M7 19h0" />
  </svg>
);
export const PlusIcon = ({ size = 18 }: { size?: number }) => line("M12 5v14M5 12h14", size);
export const CalendarIcon = ({ size = 17 }: { size?: number }) => line("M5 6h14v14H5zM5 10h14M9 3v4M15 3v4", size, 1.5);
export const SearchIcon = ({ size = 18 }: { size?: number }) => line("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4", size);
export const FilterIcon = ({ size = 18 }: { size?: number }) => line("M4 7h16M7 12h10M10 17h4", size);
export const CloseIcon = ({ size = 16 }: { size?: number }) => line("M6 6l12 12M18 6L6 18", size);
export const SyncIcon = ({ size = 16 }: { size?: number }) => line("M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5", size);
export const NoteIcon = ({ size = 18 }: { size?: number }) => line("M6 3h9l4 4v14H6zM9 11h7M9 15h7", size);
export const PlannerIcon = ({ size = 18 }: { size?: number }) => line("M5 6h14v14H5zM5 10h14M9 3v4M15 3v4", size);
export const MoreIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    {[3, 10, 17].flatMap((x) => [3, 10, 17].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
  </svg>
);
export const DotsIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <circle cx="4" cy="10" r="1.6" />
    <circle cx="10" cy="10" r="1.6" />
    <circle cx="16" cy="10" r="1.6" />
  </svg>
);
export const CheckIcon = ({ size = 12 }: { size?: number }) => line("M5 12l4 4 10-10", size, 2.4);

/* ── Small building blocks ──────────────────────────────────────────────────────────────────── */
export function SkyType({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`sky-type ${className}`}>{children}</span>;
}

export function SkyRound({
  children,
  label,
  onClick,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  onPointerCancel,
  className = "",
  expanded,
}: {
  children: ReactNode;
  label: string;
  onClick?: () => void;
  onPointerDown?: () => void;
  onPointerUp?: () => void;
  onPointerLeave?: () => void;
  onPointerCancel?: () => void;
  className?: string;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onPointerCancel={onPointerCancel}
      className={`sky-round ${className}`}
    >
      {children}
    </button>
  );
}

export function SkyCheck({
  done,
  onToggle,
  label,
  size = "normal",
  ghost = false,
}: {
  done: boolean;
  onToggle: () => void;
  label: string;
  size?: "normal" | "large";
  ghost?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      onClick={onToggle}
      className={`sky-check ${size === "large" ? "is-large" : ""} ${ghost ? "is-ghost" : ""}`}
      data-on={done}
      style={{ borderStyle: ghost ? "dashed" : undefined }}
    >
      {done ? <CheckIcon /> : null}
    </button>
  );
}

export function SkySubjectIcon({ path, color, size = 30 }: { path: string; color: string; size?: number }) {
  return (
    <span
      className="sky-subject-icon"
      style={{ width: `var(--subject-icon-size, ${size}px)`, height: `var(--subject-icon-size, ${size}px)`, "--subject-tone": color } as CSSProperties}
      aria-hidden="true"
    >
      <SubjectGlyph path={path} size={size >= 38 ? 21 : 17} />
    </span>
  );
}

export function SkyLayer() {
  return (
    <>
      {(["morning", "noon", "dusk", "night"] as const).map((name) => (
        <img
          key={name}
          className="sky-sky"
          data-sky={name}
          src={`${import.meta.env.BASE_URL}sky/${name}.jpg`}
          alt=""
          draggable={false}
          aria-hidden="true"
        />
      ))}
    </>
  );
}

export function SkyWindow({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`sky-window ${className}`} style={{ ...style }}>
      <SkyLayer />
      {children}
    </div>
  );
}

/* ── Bottom sheet ───────────────────────────────────────────────────────────────────────────── */
export function SkySheet({
  open,
  onClose,
  title,
  children,
  label,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  label: string;
  className?: string;
}) {
  const presence = usePresence(open, MOTION_MS.sheet);
  const entered = usePresenceEntered(presence.mounted);
  const sheetRef = useRef<HTMLDivElement>(null);
  const keyboardOverlap = useKeyboardOverlap(presence.mounted);
  const drag = useSheetDrag(sheetRef, { onClose });
  useDialogFocus(open, sheetRef);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  if (!presence.mounted) return null;
  return createPortal(
    <div
      className={`sky-sheet-layer ${presence.closing ? "is-closing" : entered ? "" : "is-pre"}`}
      style={keyboardOverlap ? { bottom: keyboardOverlap } : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <button type="button" className="sky-sheet-scrim" aria-label="Close" onClick={onClose} />
      <div ref={sheetRef} className={`sky-sheet ${className}`}>
        <div {...drag} className="sky-sheet-head" style={{ touchAction: "none" }}>
          <div className="sky-sheet-grabber" aria-hidden="true">
            <span />
          </div>
          {title ? <div className="sky-sheet-title sky-dots">{title}</div> : null}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ── Pushed full page ────────────────────────────────────────────────────────────────────────── */
export function SkyPage({
  title,
  onBack,
  children,
  closing = false,
}: {
  title: ReactNode;
  onBack: () => void;
  children: ReactNode;
  closing?: boolean;
}) {
  const composerViewport = useTaskComposerViewport();
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    backRef.current?.focus();
  }, []);
  return (
    <section className={`sky-page ${closing ? "is-closing" : ""}`} aria-label={typeof title === "string" ? title : "Page"} data-task-keyboard={composerViewport.open} style={composerViewport.style}>
      <header className="sky-page-header">
        <button ref={backRef} type="button" aria-label="Back" className="sky-round" onClick={onBack}>
          <BackIcon />
        </button>
        <h1 className="sky-page-title sky-dots">{title}</h1>
      </header>
      <div className="sky-page-window">
        <SkyLayer />
        <div className="sky-page-scroll" ref={composerViewport.setScroller}>{children}</div>
      </div>
    </section>
  );
}

export function SkyEmpty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="sky-panel" style={{ padding: "18px 16px" }}>
      <div style={{ fontSize: 16, fontWeight: 500 }}>{title}</div>
      {hint ? <div className="sky-type sky-muted" style={{ marginTop: 6, lineHeight: 1.5 }}>{hint}</div> : null}
    </div>
  );
}

export function styleName(style: string): string {
  if (style === "legacy") return "Legacy";
  return STYLES[style as keyof typeof STYLES]?.name ?? "Style";
}
