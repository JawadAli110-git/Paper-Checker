import { useState } from 'react';
import { FileCheck2 } from 'lucide-react';

export const MARKDESK_LOGO_SRC = '/assets/aistudio/Gemini_Generated_Image_12cc3dbd.jpeg';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

/**
 * Renders the uploaded MarkDesk brand emblem framed cleanly onto the M-checkmark
 * icon (blending seamlessly onto white header/sidebar surfaces) alongside the
 * matching two-weight MarkDesk wordmark.
 */
export function BrandLogo({ size = 'md', showWordmark = true }: BrandLogoProps) {
  const [imgError, setImgError] = useState(false);

  const boxClass =
    size === 'lg' ? 'w-11 h-9' : size === 'sm' ? 'w-8 h-7' : 'w-9 h-8';
  const textClass =
    size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-base' : 'text-lg';
  const fallbackBoxClass =
    size === 'lg' ? 'w-9 h-9' : size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';

  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 select-none">
      {!imgError ? (
        <span
          className={`relative inline-flex items-center justify-center overflow-hidden shrink-0 ${boxClass}`}
        >
          <img
            src={MARKDESK_LOGO_SRC}
            alt={showWordmark ? '' : 'MarkDesk'}
            aria-hidden={showWordmark ? true : undefined}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover scale-[2.25] translate-y-[22%] -translate-x-[5%] brightness-[1.04] contrast-[1.08] mix-blend-multiply pointer-events-none"
          />
        </span>
      ) : (
        <span
          className={`${fallbackBoxClass} rounded-md bg-slate-950 text-white inline-flex items-center justify-center shrink-0`}
        >
          <FileCheck2 className="w-4 h-4" aria-hidden="true" />
        </span>
      )}

      {showWordmark && (
        <span className={`${textClass} tracking-tight leading-none text-slate-950`}>
          <span className="font-extrabold">Mark</span>
          <span className="font-medium text-slate-800">Desk</span>
        </span>
      )}
    </span>
  );
}
