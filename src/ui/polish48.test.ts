// Stage 48.3 polish: victory looks on the solitaire finish, lighter card-back PNG fallbacks,
// and the Hearts/Tarneeb seat plates stepping aside from the trick on a short desktop felt.
import { describe, expect, it } from 'vitest';
import { readFileSync, statSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8');

describe('Stage 48.3 polish', () => {
  it('both solitaire finish dialogs host the worn victory effect + tune (once per result)', () => {
    const src = read('src/ui/solitaire/SolitaireGame.tsx');
    expect(src.match(/<WinnerCelebration kind=/g)).toHaveLength(2);
    expect(src).toMatch(/resultKey=\{`sol\|\$\{session\.key\}\|\$\{session\.seed\}/);
    expect(read('src/styles/solitaire.css')).toMatch(/\.sol-win \{[^}]*position: relative;[^}]*isolation: isolate;/);
  });

  it('the level card-back PNG fallbacks stay under 300 KB (palette-quantized)', () => {
    for (const id of ['starry', 'damask', 'gilded', 'peacock', 'neon', 'royal']) {
      expect(statSync(`public/cards/back/back-${id}.png`).size, id).toBeLessThan(300_000);
    }
    expect(read('scripts/gen-level-card-backs.mjs')).toContain('palettegen=max_colors=256');
  });

  it('a wide but short felt moves the top/bottom seat plates beside the trick (Hearts, Tarneeb)', () => {
    for (const g of ['hearts', 'tarneeb']) {
      const css = read(`src/styles/${g}.css`);
      const block = css.slice(css.indexOf('@container (max-height: 240px) and (min-width: 560px)'));
      expect(block, g).toContain(`.${g}-seat--top { left: calc(50% - 4.2rem - 0.6rem); transform: translateX(-100%); }`);
      expect(block, g).toContain(`.${g}-seat--bottom { left: calc(50% + 4.2rem + 0.6rem); transform: none; }`);
    }
  });
});
