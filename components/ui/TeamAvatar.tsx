import React from 'react';
import { OptimizedImage } from './OptimizedImage';
import { getPersonInitials, hasPhoto } from '../../lib/staffSync';

type TeamAvatarProps = {
  name: string;
  image?: string;
  className?: string;
  imgClassName?: string;
  containerClassName?: string;
};

/** Photo or dark initials placeholder when image is empty. */
export const TeamAvatar: React.FC<TeamAvatarProps> = ({
  name,
  image,
  className = '',
  imgClassName = 'w-full h-full object-cover',
  containerClassName = 'w-full h-full',
}) => {
  if (hasPhoto(image)) {
    return (
      <OptimizedImage
        src={image!}
        alt={name}
        className={imgClassName}
        containerClassName={containerClassName}
      />
    );
  }

  const initials = getPersonInitials(name);

  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br from-kmmr-blue via-[#0a2a5c] to-[#061428] text-white select-none ${className} ${containerClassName}`}
      aria-label={name}
      role="img"
    >
      <span className="font-black tracking-wide text-[clamp(2rem,12vw,4.5rem)] opacity-95">
        {initials}
      </span>
    </div>
  );
};
