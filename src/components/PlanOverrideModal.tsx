import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Notice, Sheet } from '@/components/ui';
import { applyPlanOverride, expiryFromDays, type AdminUserRow } from '@/lib/adminApi';
import { formatTrialEnd } from '@/lib/trial';
import { PLANS, getPlan, type PlanType, type SubStatus } from '@/types';

const STATUS_OPTIONS: { value: SubStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'past_due', label: 'Payment overdue' },
  { value: 'cancelled', label: 'Cancelled' },
];

const DURATION_PRESETS = [30, 90, 180, 365];

interface PlanOverrideModalProps {
  row: AdminUserRow;
  onClose: () => void;
  onSaved: () => void;
}

export default function PlanOverrideModal({ row, onClose, onSaved }: PlanOverrideModalProps) {
  const [plan, setPlan] = useState<PlanType>(
    (PLANS.find((p) => p.id === row.plan)?.id ?? 'free') as PlanType
  );
  const [status, setStatus] = useState<SubStatus>(
    (STATUS_OPTIONS.find((s) => s.value === row.status)?.value ?? 'active') as SubStatus
  );
  const [durationDays, setDurationDays] = useState(30);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mirrors what applyPlanOverride will store, so the admin sees the date they
  // are actually granting before committing to it.
  const previewExpiry = Number.isInteger(durationDays) && durationDays > 0
    ? formatTrialEnd(new Date(expiryFromDays(durationDays)))
    : '—';

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      await applyPlanOverride(row.userId, { plan, status, durationDays, note });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this change.');
      setSaving(false);
    }
  }

  return (
    <Sheet title="Change plan" onClose={() => { if (!saving) onClose(); }}>
        <p className="text-slate-700 break-words">{row.email}, {row.businessName}</p>
        <div className="py-5 space-y-4">
          <div>
            <label htmlFor="override-plan" className="field-label">
              Plan
            </label>
            <select
              id="override-plan"
              value={plan}
              onChange={(e) => setPlan(e.target.value as PlanType)}
              className="input-field"
            >
              {PLANS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name} · {option.lead_limit.toLocaleString('en-IN')} leads/mo
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="override-status" className="field-label">
              Status
            </label>
            <select
              id="override-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as SubStatus)}
              className="input-field"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {status !== 'active' && (
              <p className="text-base text-amber-700 mt-1.5">
                Only an active subscription grants its plan limit. This account will be held to the
                free limit of {getPlan('free').lead_limit.toLocaleString('en-IN')} leads a month.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="override-days" className="field-label">
              Grant for
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {DURATION_PRESETS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setDurationDays(days)}
                  className={`min-h-11 px-3 rounded-md text-base font-medium border transition ${
                    durationDays === days
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {days} days
                </button>
              ))}
            </div>
            <input
              id="override-days"
              type="number"
              min={1}
              max={3650}
              value={Number.isNaN(durationDays) ? '' : durationDays}
              onChange={(e) => setDurationDays(parseInt(e.target.value, 10))}
              className="input-field"
            />
            <p className="text-base text-slate-700 mt-1.5">
              Ends {previewExpiry}.{' '}
              New people cannot be added after this date.
            </p>
          </div>

          <div>
            <label htmlFor="override-note" className="field-label">
              Why is this changing? <span className="text-red-500">*</span>
            </label>
            <textarea
              id="override-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="e.g. Agreed 3 months free during onboarding"
              className="input-field resize-none"
            />
            <p className="text-base text-slate-700 mt-1.5">
              Saved to the audit trail with your name and cannot be edited later.
            </p>
          </div>
        </div>

        {/* Beside the button: on a phone the top of this panel is out of sight. */}
        {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving} className="btn-secondary flex-1">
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className="btn-primary flex-1 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save change
          </button>
        </div>
    </Sheet>
  );
}
