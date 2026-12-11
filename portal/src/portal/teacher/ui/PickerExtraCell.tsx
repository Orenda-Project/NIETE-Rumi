import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useBidi } from './bidi';
import { StatusChip } from './StatusChip';
import { SubjectTile } from './SubjectTile';
import { FOCUS } from './styles';

/**
 * bd-4b0l9b — one more choice in ClassPicker's subjects for a grade, after the usual ones: always a link (`to`), with
 * an optional tag beside its name ("New": the green new edge and a done-tone chip, as StartCard's isNew). The page
 * decides what the choice is; the kit only draws it.
 */
export interface PickerExtra {
  key: string;
  name: string;
  to: string;
  tag?: string;
}

export function PickerExtraCell({ extra, onPick }: { extra: PickerExtra; onPick?: () => void }) {
  const bidi = useBidi();
  return (
    <Link
      to={extra.to}
      onClick={onPick}
      data-new={extra.tag ? 'true' : undefined}
      aria-label={extra.tag ? `${extra.name} · ${extra.tag}` : extra.name}
      className={cn(
        'relative flex min-h-[64px] w-full cursor-pointer items-center gap-2 rounded-[14px] bg-white py-2 pe-2 ps-2.5 text-start text-[#1d2025] shadow-[0_1px_2px_rgba(16,24,40,0.05)]',
        extra.tag ? 'border-2 border-[#2f7a52]' : 'border border-[#e5e7eb]',
        FOCUS,
      )}
    >
      <SubjectTile subject={extra.name} size={32} tone="neutral" />
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className="line-clamp-2 text-[16px] font-semibold leading-[1.25]">{bidi(extra.name)}</span>
        {extra.tag ? <StatusChip text={extra.tag} tone="done" /> : null}
      </span>
    </Link>
  );
}
