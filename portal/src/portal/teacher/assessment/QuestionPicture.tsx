import { useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { portal } from '../../services/api';
import { FOCUS } from '../ui/styles';
import { ASSESSMENT } from './copy';
import { useCopy } from '../i18n';
import { shrinkPhoto } from './photo';
import { OUTLINE } from './ui';

/**
 * bd-ylyr8f (queue #473) — her own picture on a question (ICT sheet AG rows 19, 27): choose one or take
 * one with the back camera; the phone shrinks it, the app uploads it, the question keeps its key. The
 * paper and its answer key print it under the question.
 */

/** Links to pictures she added this visit, so re-opening a question still shows hers. */
const PREVIEWS = new Map<string, string>();
export const previewOf = (key: string) => PREVIEWS.get(key) ?? '';

export function QuestionPicture({
  paperId, picture, pictureUrl, onChange, needed = false,
}: {
  paperId: string;
  picture: string;
  pictureUrl: string;
  onChange: (picture: string, pictureUrl: string) => void;
  /** A drawing type: shown as needed until she adds one. */
  needed?: boolean;
}) {
  const C = useCopy(ASSESSMENT);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    try {
      const out = await portal.uploadAssessmentPicture(paperId, await shrinkPhoto(file));
      PREVIEWS.set(out.key, out.url);
      onChange(out.key, out.url);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const input = (ref: React.RefObject<HTMLInputElement>, testId: string, camera: boolean) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      {...(camera ? { capture: 'environment' as const } : {})}
      data-testid={testId}
      className="hidden"
      onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }}
    />
  );
  const shown = pictureUrl || (picture ? previewOf(picture) : '');

  return (
    <div data-testid="question-picture" className="flex flex-col gap-2">
      <span className="mx-1 mt-1 text-[15px] font-semibold text-[#374151]">
        {C.picture}{needed && !picture ? ` · ${C.pictureNeeded}` : ''}
      </span>
      {picture && shown && (
        <img src={shown} alt={C.picture} className="max-h-64 w-full rounded-2xl border border-[#e5e7eb] bg-white object-contain" />
      )}
      {input(fileRef, 'question-picture-file', false)}
      {input(cameraRef, 'question-picture-camera', true)}
      {busy ? (
        <div className={cn(OUTLINE, 'w-full')}><Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" /></div>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className={cn(OUTLINE, FOCUS)}>
            <ImagePlus className="h-5 w-5" aria-hidden="true" />{C.choosePicture}
          </button>
          <button type="button" onClick={() => cameraRef.current?.click()} className={cn(OUTLINE, FOCUS)}>
            <Camera className="h-5 w-5" aria-hidden="true" />{C.takePhoto}
          </button>
        </div>
      )}
      {picture && !busy && (
        <button type="button" onClick={() => onChange('', '')} className={cn(OUTLINE, 'w-full text-[#c8331f]', FOCUS)}>
          <Trash2 className="h-5 w-5" aria-hidden="true" />{C.removePicture}
        </button>
      )}
      {failed && <p className="rounded-2xl bg-[#fee4e2] p-3 text-[15px] text-[#c8331f]">{C.pictureFailed}</p>}
    </div>
  );
}
