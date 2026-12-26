import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface SelectProps<T extends string> {
  id: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Needed only when no <label> points at the id. */
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

const GAP = 6;
const TALLEST = 340;

/** Our own dropdown, so it looks the same on every phone and browser. */
export function Select<T extends string>({
  id, value, options, onChange, label, placeholder = 'Choose', disabled, className = 'input-field',
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const chosen = options.findIndex((option) => option.value === value);

  function show() {
    setActive(Math.max(0, chosen));
    setOpen(true);
    // Safari does not focus a button when it is tapped.
    button.current?.focus();
  }

  function pick(index: number) {
    setOpen(false);
    if (options[index] && index !== chosen) onChange(options[index].value);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const box = list.current!;
    // Drawn above everything else, so no card or window can cut it off.
    box.showPopover?.();
    const place = () => {
      const at = button.current!.getBoundingClientRect();
      const below = window.innerHeight - at.bottom - GAP * 2;
      const above = at.top - GAP * 2;
      const wanted = Math.min(box.scrollHeight + 2, TALLEST);
      const up = below < wanted && above > below;
      const width = Math.min(Math.max(at.width, 240), window.innerWidth - 16);
      Object.assign(box.style, {
        width: `${width}px`,
        maxHeight: `${Math.min(TALLEST, up ? above : below)}px`,
        left: `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`,
        top: up ? 'auto' : `${at.bottom + GAP}px`,
        bottom: up ? `${window.innerHeight - at.top + GAP}px` : 'auto',
      });
    };
    const onPress = (e: PointerEvent) => {
      if (!box.contains(e.target as Node) && !button.current!.contains(e.target as Node)) setOpen(false);
    };
    place();
    document.addEventListener('pointerdown', onPress);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  function onKeyDown(e: React.KeyboardEvent) {
    const last = options.length - 1;
    const move = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last }[e.key];
    if (move !== undefined) {
      e.preventDefault();
      if (open) setActive(move);
      else show();
    } else if (open && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      pick(active);
    } else if (open && e.key === 'Escape') {
      // Closes only the list, not the window it is in.
      e.preventDefault();
      setOpen(false);
    } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 800 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const found = options.findIndex((option) => option.label.toLowerCase().startsWith(typed.current.text));
      if (found < 0) return;
      if (!open) show();
      setActive(found);
    }
  }

  return (
    <>
      <button
        ref={button} id={id} type="button" role="combobox" disabled={disabled}
        aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown} onBlur={() => setOpen(false)}
        className={`flex items-center justify-between gap-2 text-left disabled:opacity-60 ${className}`}
      >
        <span className={`truncate ${chosen < 0 ? 'text-slate-500' : ''}`}>{options[chosen]?.label ?? placeholder}</span>
        <ChevronDown className={`w-5 h-5 shrink-0 text-slate-600 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul
          ref={list} id={`${id}-list`} role="listbox" aria-label={label} {...{ popover: 'manual' }}
          // Keeps the focus on the button, which would otherwise close the list first.
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-50 m-0 overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-1.5 text-ink shadow-xl"
        >
          {options.map((option, i) => (
            <li
              key={i} id={`${id}-${i}`} role="option" aria-selected={i === chosen}
              onClick={() => pick(i)} onPointerMove={() => setActive(i)}
              className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 ${i === active ? 'bg-blue-50' : ''} ${i === chosen ? 'font-semibold text-blue-700' : ''}`}
            >
              <span className="min-w-0 break-words">{option.label}</span>
              {i === chosen && <Check className="w-5 h-5 shrink-0" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
