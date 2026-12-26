import { ChevronRight, ClipboardPaste, Contact, FileSpreadsheet, Megaphone, QrCode, Table2, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { canPickContacts } from '@/lib/contacts';

export type Way = 'contacts' | 'one' | 'file' | 'paste' | 'sheet' | 'ads' | 'form';

export const WAYS: { id: Way; label: string; hint: string; icon: typeof UserPlus }[] = [
  { id: 'contacts', label: 'Phone contacts', hint: 'Pick people saved on this phone', icon: Contact },
  { id: 'one', label: 'Type a name and number', hint: 'For someone who called or walked in', icon: UserPlus },
  { id: 'file', label: 'Excel file', hint: 'Any list with phone numbers in it', icon: FileSpreadsheet },
  { id: 'paste', label: 'Copy and paste', hint: 'Names and numbers from your notes or a chat', icon: ClipboardPaste },
  { id: 'ads', label: 'Instagram and Facebook ads', hint: 'New leads come in by themselves', icon: Megaphone },
  { id: 'sheet', label: 'Google Sheet', hint: 'New rows come in by themselves', icon: Table2 },
  { id: 'form', label: 'I have no list yet', hint: 'Get a link and QR code people can fill in', icon: QrCode },
];

/** Asks where the enquiries are, in the owner's words. Each answer opens one simple step. */
export function AddChoices() {
  return (
    <ul className="card mt-5 divide-y divide-line overflow-hidden">
      {WAYS.filter(({ id }) => id !== 'contacts' || canPickContacts()).map(({ id, label, hint, icon: Icon }) => (
        <li key={id}>
          <Link to={`/add?way=${id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-blue-50 focus-visible:-outline-offset-2">
            <Icon className="w-6 h-6 shrink-0 text-blue-600" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{label}</span>
              <span className="block text-base text-slate-700">{hint}</span>
            </span>
            <ChevronRight className="w-5 h-5 shrink-0 text-slate-500" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
