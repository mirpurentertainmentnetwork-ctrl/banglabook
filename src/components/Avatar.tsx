import { useEffect, useState } from 'react';
import { getInitials, getMediaUrl } from '../utils/banglabookLogic';

interface AvatarProps {
  name?: string;
  fileId?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-32 h-32 text-3xl',
};

export function Avatar({ name, fileId, size = 'md', online, className = '' }: AvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [fileId]);

  const src = fileId && !imgError ? getMediaUrl(fileId) : '';
  const sizeClass = SIZE_CLASSES[size];

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {src ? (
        <img
          src={src}
          alt={name || 'User avatar'}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`${sizeClass} rounded-full object-cover border border-black/10 dark:border-white/10 bg-[#E4E6EB] dark:bg-[#3A3B3C]`}
        />
      ) : (
        <div
          aria-label={name || 'User avatar'}
          className={`${sizeClass} rounded-full flex items-center justify-center font-bold text-white bg-gradient-to-br from-[#0866FF] to-[#0044BB] select-none border border-black/5 dark:border-white/10`}
        >
          {getInitials(name)}
        </div>
      )}
      {online && (
        <span
          aria-label="Active now"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#31A24C] ring-2 ring-white dark:ring-[#242526]"
        />
      )}
    </div>
  );
}
