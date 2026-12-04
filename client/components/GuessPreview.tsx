// A read-only copy of one earlier guess: its items in the tiers it gave them, with each tier's result.
// Nothing here can be clicked, dragged or focused; the main tier list above stays as it is.
import type { GuessRecord, Item, Prompt, TierResult } from '../../shared/types.js';
import { percent } from '../pages/Home.js';
import Tile from './Tile.js';

// The number of tiles a tier shows: one per community item (placed ones plus blanks),
// or more if the guess put extra items there.
export function tileCount(result: TierResult): number {
  return Math.max(result.total, result.placed);
}

// A tier's result: "correct / tiles", counting blank tiles, and a see-through gray fill
// as wide as that fraction. Also used by the main tier list.
export function TierShare(props: { result: TierResult | undefined; tierName: string }) {
  const { result, tierName } = props;
  if (!hasShare(result)) return null;
  const tiles = tileCount(result);
  return (
    <>
      <span className="tier-fill" style={{ width: `${(result.correct / tiles) * 100}%` }} aria-hidden="true" />
      <span className="tier-share" aria-label={`${result.correct} of ${tiles} right in tier ${tierName}`}>
        {result.correct} / {tiles}
      </span>
    </>
  );
}

// Guesses saved in a guest's browser before `total` existed have no total, so they show nothing.
// A tier with no community items and no guessed items has nothing to show either.
export function hasShare(result: TierResult | undefined): result is TierResult {
  return Boolean(result && typeof result.total === 'number' && tileCount(result) > 0);
}

export default function GuessPreview(props: { prompt: Prompt; guess: GuessRecord }) {
  const { prompt, guess } = props;
  return (
    <section className="guess-preview" aria-label={`Guess ${guess.number}, read only`}>
      <h2>
        Guess {guess.number}: {percent(guess)}
      </h2>
      <div className="tiers">
        {prompt.tiers.map((name, index) => {
          const result = guess.tierResults?.[index];
          const items = prompt.items.filter((item) => guess.placements[item.slug] === index);
          return (
            <div className="tier" key={index}>
              <div className={`tier-label tier-${index}${name.length > 3 ? ' long' : ''}`}>{name}</div>
              <div className={hasShare(result) ? 'tier-items scored' : 'tier-items'}>
                <TierShare result={result} tierName={name} />
                {items.map((item: Item) => (
                  <div className="tile" key={item.slug}>
                    <Tile item={item} />
                  </div>
                ))}
                {/* The same blanks as the main tier list, for the community's items this guess put elsewhere. */}
                {Array.from({ length: Math.max(0, (prompt.tierSizes?.[index] ?? 0) - items.length) }, (_unused, blank) => (
                  <div key={`blank-${blank}`} className="tile placeholder" aria-hidden="true" />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
