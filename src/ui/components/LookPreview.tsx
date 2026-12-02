// Tiny previews for the level-reward picker (Stage 46.1): a card back and a table felt,
// ~40px wide, self-contained (their own styles; the felt reads the same tokens as the
// real table via src/styles/felt.css, so a swatch can never drift from the table).
import { cardBackUrl, cardBackWebpUrl, type CardBackArt } from './cardArt';
import '../../styles/felt.css';

interface SwatchProps {
  id: string;
  /** Width in px (height follows the card / oval ratio). Default 40. */
  size?: number;
  title?: string;
}

/** A miniature card showing one back's artwork. */
export function CardBackSwatch({ id, size = 40, title }: SwatchProps) {
  const style = id as CardBackArt;
  return (
    <picture
      title={title}
      style={{
        display: 'inline-block', width: size, height: Math.round(size * 1.4),
        borderRadius: Math.max(3, Math.round(size * 0.09)), overflow: 'hidden',
        boxShadow: '0 1px 3px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.18)',
        verticalAlign: 'middle', flex: '0 0 auto',
      }}
    >
      <source srcSet={cardBackWebpUrl(style)} type="image/webp" />
      <img
        src={cardBackUrl(style)}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
      />
    </picture>
  );
}

/** A small oval of one felt (with the theme's rim round it). */
export function FeltSwatch({ id, size = 40, title }: SwatchProps) {
  return (
    <span
      className="felt-swatch"
      data-felt={id}
      title={title}
      aria-hidden={title ? undefined : true}
      style={{ ['--felt-swatch-w' as string]: `${size}px` }}
    />
  );
}
