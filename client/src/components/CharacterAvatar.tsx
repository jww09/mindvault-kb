import React, { useState } from 'react';
import { getCharacterById, type OnePieceCharacter } from '../data/onePieceCharacters';

interface CharacterAvatarProps {
  characterId?: string | null;
  character?: OnePieceCharacter;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'poster';
  rounded?: 'full' | 'xl' | 'poster';
  className?: string;
  ring?: boolean;
  title?: string;
  onClick?: () => void;
}

const SIZE_CLASSES: Record<NonNullable<CharacterAvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
  poster: 'w-24 h-24 text-2xl',
};

export const CharacterAvatar: React.FC<CharacterAvatarProps> = ({
  characterId,
  character,
  size = 'md',
  rounded = 'full',
  className = '',
  ring = true,
  title,
  onClick,
}) => {
  const char = character || getCharacterById(characterId);
  const [failed, setFailed] = useState(false);

  const radiusClass =
    rounded === 'full' ? 'rounded-full' : rounded === 'poster' ? 'rounded-lg' : 'rounded-xl';

  const ringClass = ring
    ? 'border border-amber-700/25 dark:border-amber-400/35 shadow-sm'
    : '';

  const content = failed ? (
    <span
      className="w-full h-full flex items-center justify-center font-bold text-white select-none"
      style={{
        background: `linear-gradient(135deg, ${char.accent}, #1e293b)`,
      }}
    >
      {char.name.replace(/^.*·/, '').slice(0, 1)}
    </span>
  ) : (
    <img
      src={`/characters/${char.avatarFile}`}
      alt={char.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover object-top select-none"
    />
  );

  const baseClass = `relative inline-flex items-center justify-center overflow-hidden bg-[#f8f1e1] shrink-0 ${SIZE_CLASSES[size]} ${radiusClass} ${ringClass} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title || `${char.name} · ${char.alias}`}
        className={`${baseClass} cursor-pointer transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]`}
      >
        {content}
      </button>
    );
  }

  return (
    <span title={title || `${char.name} · ${char.alias}`} className={baseClass}>
      {content}
    </span>
  );
};
