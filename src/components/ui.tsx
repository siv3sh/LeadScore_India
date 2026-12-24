import { useEffect, useRef, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';

export function Spinner({ full = false }: { full?: boolean }) {
  return (
    <div className={`grid place-content-center ${full ? 'min-h-screen' : 'py-16'}`} role="status" aria-label="Loading">
      <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'error' | 'info' | 'success'; children: ReactNode }) {
  const colours = {
    error: 'bg-red-50 border-red-300 text-red-800',
    info: 'bg-blue-50 border-blue-200 text-blue-900',
    success: 'bg-chat-light border-green-300 text-green-900',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 ${colours}`}>
      {children}
    </div>
  );
}

/** A panel from the bottom on phones, centred on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 mt-auto sm:m-auto w-full max-w-none sm:max-w-lg max-h-[92dvh] rounded-t-2xl sm:rounded-2xl bg-white text-ink p-0 overflow-y-auto"
    >
      <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 className="text-xl font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="-m-2 p-2 text-slate-600 hover:text-ink">
            <X className="w-6 h-6" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/**
 * The day's progress as tally marks, the way it is kept on paper: strokes in
 * fives, the fifth crossing the other four.
 */
export function Tally({ done, goal }: { done: number; goal: number }) {
  const shown = Math.min(Math.max(goal, done), 40);
  const groups = Array.from({ length: Math.ceil(shown / 5) }, (_, g) => Math.min(5, shown - g * 5));
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-2" role="img" aria-label={`${done} of ${goal} done today`}>
      {groups.map((size, g) => (
        <svg key={g} viewBox="0 0 34 24" className="h-6 w-[34px]" aria-hidden="true">
          {Array.from({ length: size }, (_, i) => {
            const filled = g * 5 + i < done;
            const [x1, y1, x2, y2] = i < 4 ? [6 + i * 7, 3, 5 + i * 7, 21] : [1, 18, 33, 6];
            return (
              <line
                key={i} x1={x1} y1={y1} x2={x2} y2={y2}
                strokeWidth={filled ? 3 : 2} strokeLinecap="round"
                className={filled ? 'stroke-blue-600' : 'stroke-slate-300'}
              />
            );
          })}
        </svg>
      ))}
    </div>
  );
}
