import { UserIcon } from './Icons';

/** First and last initials: "Mariana Costa Ribeiro" → "MR". */
function initials(nome: string): string {
  const parts = nome.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

const ICON_SIZES = { sm: 15, lg: 17, xl: 28 };

interface AvatarProps {
  nome: string | null;
  photo: string | null;
  size?: keyof typeof ICON_SIZES;
  /** The green dot of a live session. */
  dot?: boolean;
}

/** The student's photo, or the initials while there is none. The name is always written next to it. */
export function Avatar({ nome, photo, size = 'sm', dot = false }: AvatarProps) {
  const letters = nome ? initials(nome) : '';
  return (
    <span className={`avatar avatar--${size}${letters || photo ? '' : ' avatar--blank'}`} aria-hidden="true">
      {photo ? <img className="avatar__photo" src={photo} alt="" /> : letters || <UserIcon size={ICON_SIZES[size]} />}
      {dot && <span className="avatar__dot" />}
    </span>
  );
}
