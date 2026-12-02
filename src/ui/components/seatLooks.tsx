// ---------------------------------------------------------------------------
// Looks at the table (Stage 46.1). An online room hands every seat's PUBLIC level card
// (server-checked: frame, name colour, badge, title, level avatar) down through one
// context, and every game's seat label renders its name through <SeatName>. Outside a
// room (local games, tutorials) there is no provider and the name renders exactly as
// before — no layout change for bots or hot-seat players.
// ---------------------------------------------------------------------------
import { createContext, useContext, type ReactNode } from 'react';
import type { PublicLevel } from '../../progress/levels';
import SeatAvatar from './SeatAvatar';
import { LookFrame } from './LevelBadge';

const SeatLooksContext = createContext<ReadonlyMap<number, PublicLevel> | null>(null);

export function SeatLooksProvider({ looks, children }: { looks: ReadonlyMap<number, PublicLevel>; children: ReactNode }) {
  return <SeatLooksContext.Provider value={looks}>{children}</SeatLooksContext.Provider>;
}

export function useSeatLook(seat: number | null | undefined): PublicLevel | null {
  const map = useContext(SeatLooksContext);
  return map && seat != null ? map.get(seat) ?? null : null;
}

/**
 * A seat's name with the worn colour + badge, and the worn frame as a ring around the
 * name pill (seats in most games have no avatar to frame). Compact on purpose: no level
 * number and no title at the table — those live in the lobby and the profile.
 */
export function SeatName({ seat, children }: { seat: number | null | undefined; children: ReactNode }) {
  const look = useSeatLook(seat);
  if (!look || (!look.color && !look.badge && !look.frame)) return <>{children}</>;
  return (
    <span className={`seat-look${look.frame ? ` seat-look--frame seat-look--${look.frame}` : ''}`}>
      <span className={look.color ? `look-name look-name--${look.color}` : undefined}>{children}</span>
      {look.badge && <span className="seat-look__badge" aria-hidden="true">{look.badge}</span>}
    </span>
  );
}

/** The avatar a member shows: a level avatar they wear wins over the free emoji. */
export function lookAvatar(emoji: string | undefined, look: PublicLevel | null | undefined): string | undefined {
  return look?.avatar ?? emoji;
}

/** A seat avatar in the worn frame, with the worn level avatar when there is no upload. */
export function SeatLookAvatar({ seat, emoji, imageUrl }: { seat: number | null | undefined; emoji?: string; imageUrl?: string | null }) {
  const look = useSeatLook(seat);
  return <LookFrame look={look}><SeatAvatar emoji={lookAvatar(emoji, look)} imageUrl={imageUrl} /></LookFrame>;
}
