import { useEffect, useRef, type ReactNode } from 'react';
import { Loader2, User, X } from 'lucide-react';

export function Spinner({ full = false }: { full?: boolean }) {
  return (
    <div className={`grid place-content-center ${full ? 'min-h-screen' : 'py-16'}`} role="status" aria-label="Loading">
      <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
    </div>
  );
}

/** A grey shape standing in for something still loading. */
export function Placeholder({ className }: { className: string }) {
  return <div className={`rounded-xl bg-soft motion-safe:animate-pulse ${className}`} aria-hidden="true" />;
}

/** What is wrong with one field, shown under it. The field points here with aria-describedby. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} role="alert" className="mt-1.5 font-medium text-red-700">{children}</p>;
}

export function Notice({ tone, children }: { tone: 'error' | 'info' | 'success'; children: ReactNode }) {
  const colours = {
    error: 'bg-red-50 border-red-300 text-red-800',
    info: 'bg-blue-50 border-blue-200 text-blue-900',
    success: 'bg-chat-light border-green-300 text-green-900',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 ${colours}`}>
      {children}
    </div>
  );
}

/** A panel from the bottom on phones, centred on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      // Closing removes the dialog, which would drop keyboard users back at the top of the page.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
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
      className="m-0 mt-auto sm:m-auto w-full max-w-none sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white text-ink p-0 overflow-y-auto"
    >
      <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 className="text-2xl font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="-m-2 p-2 text-slate-600 hover:text-ink">
            <X className="w-6 h-6" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

const AVATARS = ['bg-amber-100 text-amber-900', 'bg-rose-100 text-rose-900', 'bg-teal-100 text-teal-900', 'bg-violet-100 text-violet-900', 'bg-blue-100 text-blue-900'];

/** A coloured circle with the first letter, the same colour every time. */
export function Avatar({ name, className = 'h-11 w-11 text-lg' }: { name: string; className?: string }) {
  const letter = Array.from(name.trim())[0] ?? '';
  const colour = AVATARS[Array.from(name).reduce((sum, c) => sum + c.codePointAt(0)!, 0) % AVATARS.length];
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-bold ${colour} ${className}`} aria-hidden="true">
      {/\p{L}/u.test(letter) ? letter.toUpperCase() : <User className="h-1/2 w-1/2" />}
    </span>
  );
}
