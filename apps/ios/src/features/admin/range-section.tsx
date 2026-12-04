import { useState } from 'react';

import { AppButton } from '@/components/app-button';
import { AppText } from '@/components/app-text';
import { checkRange, MAX_RANGE_DAYS } from '@/domain/admin/forms';
import { daysBetween, formatLongDate, type LocalDate } from '@/domain/time/zoned';
import { confirmAction } from '@/lib/confirm';

import { DateField, FormCard } from './admin-ui';

export interface RangeSectionProps {
  /** What is being applied, for example "timings" or "periods". */
  noun: string;
  today: LocalDate;
  initialFrom: LocalDate;
  busy: boolean;
  canPublish: boolean;
  onProblem: (message: string) => void;
  /** Saves the values in the form above as drafts for every date in the range. */
  onSave: (from: LocalDate, to: LocalDate) => void;
  /** Publishes every draft in the range. Called only after confirmation. */
  onPublish: (from: LocalDate, to: LocalDate) => void;
}

/** Applies the values typed above to a run of dates, to reduce manual entry. */
export function RangeSection({
  noun,
  today,
  initialFrom,
  busy,
  canPublish,
  onProblem,
  onSave,
  onPublish,
}: RangeSectionProps) {
  const [from, setFrom] = useState<LocalDate | null>(initialFrom);
  const [to, setTo] = useState<LocalDate | null>(null);

  const withRange = (use: (from: LocalDate, to: LocalDate) => void) => {
    const problem = checkRange(from, to);
    if (problem || !from || !to) {
      onProblem(problem ?? 'Choose the first and the last date.');
      return;
    }
    use(from, to);
  };

  const save = () =>
    withRange(async (first, last) => {
      const days = daysBetween(first, last) + 1;
      const confirmed = await confirmAction({
        title: `Save drafts for ${days} ${days === 1 ? 'day' : 'days'}?`,
        message: `The ${noun} typed above will be saved as drafts for every date from ${formatLongDate(first)} to ${formatLongDate(last)}, replacing any drafts already there. Worshippers see nothing until you publish.`,
        confirmLabel: 'Save drafts',
      });
      if (confirmed) {
        onSave(first, last);
      }
    });

  const publish = () =>
    withRange(async (first, last) => {
      const confirmed = await confirmAction({
        title: 'Publish this range?',
        message: `Every saved draft from ${formatLongDate(first)} to ${formatLongDate(last)} will become the official ${noun} worshippers see.`,
        confirmLabel: 'Publish',
      });
      if (confirmed) {
        onPublish(first, last);
      }
    });

  return (
    <FormCard title="Apply to a date range">
      <AppText variant="subhead" color="textSecondary">
        Use the {noun} typed above for several days at once, up to {MAX_RANGE_DAYS} days.
      </AppText>
      <DateField label="First date" value={from} onChange={setFrom} today={today} />
      <DateField label="Last date" value={to} onChange={setTo} today={today} />
      <AppButton label="Save as drafts for this range" variant="secondary" onPress={save} disabled={busy} />
      {canPublish ? (
        <AppButton label="Publish drafts in this range" variant="secondary" onPress={publish} disabled={busy} />
      ) : null}
    </FormCard>
  );
}
