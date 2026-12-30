import { useState } from 'react';
import { Check, Eye, EyeOff } from 'lucide-react';
import { FieldError } from '@/components/ui';
import { passwordRules } from '@/lib/password';

/** A password box with a show button and, for a new password, its rules. */
export function PasswordInput({ id, label, value, onChange, isNew = false, error }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  isNew?: boolean;
  error?: string | null;
}) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <div className="relative">
        <input
          id={id} type={shown ? 'text' : 'password'} required maxLength={200}
          autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error && `${id}-error`, isNew && `${id}-rules`].filter(Boolean).join(' ') || undefined}
          value={value} onChange={(e) => onChange(e.target.value)} className="input-field pr-12"
        />
        <button
          type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-0 px-3 text-slate-600 hover:text-ink"
        >
          <Icon className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      {isNew && (
        <ul id={`${id}-rules`} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-base">
          {passwordRules(value).map(({ text, met }) => (
            <li key={text} className={`flex items-center gap-1 ${met ? 'text-green-800' : 'text-slate-700'}`}>
              {met && <Check className="w-4 h-4" aria-hidden="true" />}
              {text}
              {met && <span className="sr-only"> (done)</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
