import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { MOTION_MS, usePresence, usePresenceEntered } from "../lib/motion";

type Tone = "success" | "error" | "info";

interface ToastAction {
  label: string;
  onClick?: () => void;
  run?: () => void;
  /** Override the lifetime of an action toast (default: 6000ms). */
  durationMs?: number;
}

interface Toast {
  id: number;
  message: string;
  tone: Tone;
  action?: ToastAction;
}

type Notify = (message: string, tone?: Tone, action?: ToastAction) => void;
const ToastContext = createContext<Notify>(() => {});

/** Undo toasts stay up to 5000ms; a plain action keeps the 6000ms default. */
export function toastDurationMs(action?: ToastAction): number {
  return action?.durationMs ?? (action ? 6000 : 3200);
}

const toneStyles: Record<Tone, { icon: typeof Info; color: string }> = {
  success: { icon: CheckCircle2, color: "text-mint" },
  error: { icon: AlertCircle, color: "text-rose" },
  info: { icon: Info, color: "text-accent" },
};

function ToastItem({ toast, onGone }: { toast: Toast; onGone: (id: number) => void }) {
  const [open, setOpen] = useState(true);
  const presence = usePresence(open, MOTION_MS.base);
  const entered = usePresenceEntered(presence.mounted);

  // Auto-dismiss starts as soon as the toast appears; motion never delays it.
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), toastDurationMs(toast.action));
    return () => window.clearTimeout(timer);
  }, [toast.action]);

  useEffect(() => {
    if (!presence.mounted && !open) onGone(toast.id);
  }, [presence.mounted, open, onGone, toast.id]);

  const { icon: Icon, color } = toneStyles[toast.tone];
  const action = toast.action;
  const closing = presence.closing;

  return (
    <div className={`toast-slot ${closing ? "is-closing" : entered ? "" : "is-pre"}`}>
      <div>
        <div className={`toast-card pointer-events-auto flex min-h-12 items-center gap-2.5 rounded-2xl bg-surface-2/95 py-1.5 pl-4 pr-2 text-[14px] text-ink ${closing ? "is-closing" : entered ? "" : "is-pre"}`}>
          <Icon size={18} className={`shrink-0 ${color}`} />
          <span className="min-w-0 flex-1 py-1.5 break-words [overflow-wrap:anywhere]">{toast.message}</span>
          {action && (
            <button
              onClick={() => {
                if (action.onClick) action.onClick();
                else action.run?.();
                setOpen(false);
              }}
              className="ui-press min-h-11 shrink-0 rounded-xl px-3 text-[14px] font-semibold text-accent hover:bg-accent/10"
            >
              {action.label}
            </button>
          )}
          <button
            onClick={() => setOpen(false)}
            className="ui-press flex h-11 w-9 shrink-0 items-center justify-center text-faint hover:text-ink"
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback<Notify>((message, tone = "success", action) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message, tone, action }]);
  }, []);

  const onGone = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="pointer-events-none toast-stack fixed left-1/2 z-[100] flex w-max min-w-[min(280px,calc(100vw-32px))] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col-reverse items-stretch">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onGone={onGone} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
