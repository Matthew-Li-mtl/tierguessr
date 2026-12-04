// Where you make your guess. Tiles can be dragged, or tapped and then placed,
// which also makes it work on phones and with a keyboard.
import { useEffect, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { GuessRecord, GuessResponse, Item, Placements, Prompt } from '../../shared/types.js';
import { api } from '../api.js';
import GuessChart from './GuessChart.js';
import GuessPreview, { TierShare, hasShare } from './GuessPreview.js';
import Tile from './Tile.js';

// One row per tier, named by its position ("0" is the top tier), plus the unranked pile.
type Rows = Record<string, string[]>;

function emptyRows(prompt: Prompt): Rows {
  const rows: Rows = { unranked: prompt.items.map((item) => item.slug) };
  prompt.tiers.forEach((_name, index) => (rows[index] = []));
  return rows;
}

// Restores a guess in progress, so nothing is lost when a guest leaves to sign in.
// Saved progress only counts if it has the same rows and items as today's list.
function loadRows(prompt: Prompt): Rows {
  try {
    const saved: Rows = JSON.parse(localStorage.getItem(`tierguessr:${prompt.day}`) ?? '');
    const sameRows = Object.keys(saved).sort().join() === Object.keys(emptyRows(prompt)).sort().join();
    const savedSlugs = Object.values(saved).flat().sort();
    const slugs = prompt.items.map((item) => item.slug).sort();
    if (sameRows && savedSlugs.join() === slugs.join()) {
      // Progress saved before tiers had a size limit may overfill one; send the extras back to unranked.
      prompt.tiers.forEach((_name, index) => {
        const size = prompt.tierSizes?.[index] ?? Infinity;
        saved.unranked.push(...saved[index].splice(size));
      });
      return saved;
    }
  } catch {
    // Nothing saved yet, or storage is unavailable.
  }
  return emptyRows(prompt);
}

// What a full tier says when it refuses an item.
function tierFullMessage(size: number): string {
  if (size === 0) return 'There are no items in this tier.';
  if (size === 1) return 'There is only 1 item in this tier.';
  return `There are only ${size} items in this tier.`;
}

export default function TierBuilder(props: {
  prompt: Prompt;
  guesses: GuessRecord[];
  guessesLeft: number;
  onScored: (result: GuessResponse, placements: Placements) => void;
}) {
  const { prompt, guesses, guessesLeft, onScored } = props;
  const [rows, setRows] = useState<Rows>(() => loadRows(prompt));
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState<number | null>(null); // guess number shown read-only below
  const [fullTier, setFullTier] = useState<string | null>(null); // the tier that just refused an item

  // The "only N items" message fades after a few seconds. The cleanup cancels the timer if
  // another full tier is hit first, so each message gets its full time.
  useEffect(() => {
    if (fullTier === null) return;
    const timer = setTimeout(() => setFullTier(null), 3000);
    return () => clearTimeout(timer);
  }, [fullTier]);

  // How many items a row may hold: the community's count for a tier, and no limit for unranked.
  function capacityOf(row: string): number {
    return row === 'unranked' ? Infinity : (prompt.tierSizes?.[Number(row)] ?? Infinity);
  }

  // Saved after every change. The guess stays after checking it, so the next attempt can start from it.
  useEffect(() => {
    try {
      localStorage.setItem(`tierguessr:${prompt.day}`, JSON.stringify(rows));
    } catch {
      // The game still works for this visit without storage.
    }
  }, [rows, prompt.day]);

  // Takes a tile out of its row and puts it in the target row, before `beforeSlug` if given.
  // A full tier refuses new items, but its own items can still be reordered within it.
  // A refused tile stays selected, so it can be tapped straight into another tier.
  function move(slug: string, target: string, beforeSlug?: string) {
    if (slug === beforeSlug) {
      setSelected(null);
      return;
    }
    if (!rows[target].includes(slug) && rows[target].length >= capacityOf(target)) {
      setFullTier(target);
      return;
    }
    setSelected(null);
    setFullTier(null);
    setRows((current) => {
      const next: Rows = {};
      for (const name of Object.keys(current)) {
        next[name] = current[name].filter((other) => other !== slug);
      }
      const index = beforeSlug ? next[target].indexOf(beforeSlug) : next[target].length;
      next[target].splice(index, 0, slug);
      return next;
    });
  }

  // Swaps two tiles: each takes the other's row and position. No row changes size,
  // so a swap is allowed even between two full tiers.
  function swap(a: string, b: string) {
    setSelected(null);
    setFullTier(null);
    if (a === b) return;
    setRows((current) => {
      const next: Rows = {};
      for (const name of Object.keys(current)) next[name] = [...current[name]];
      const rowA = Object.keys(next).find((name) => next[name].includes(a));
      const rowB = Object.keys(next).find((name) => next[name].includes(b));
      if (rowA === undefined || rowB === undefined) return current;
      const indexA = next[rowA].indexOf(a);
      const indexB = next[rowB].indexOf(b);
      next[rowA][indexA] = b;
      next[rowB][indexB] = a;
      return next;
    });
  }

  // Dropped on another tile: the two swap. Dropped on a row's empty space: the tile moves to the end of it.
  function handleDrop(event: DragEvent, target: string, onSlug?: string) {
    event.preventDefault();
    event.stopPropagation();
    const dragged = event.dataTransfer.getData('text/plain');
    if (onSlug) swap(dragged, onSlug);
    else move(dragged, target);
  }

  // Tapping one tile and then another swaps them, the same as dragging one onto the other.
  // Tapping the selected tile again unselects it.
  function handleTileClick(slug: string) {
    if (selected && selected !== slug) swap(selected, slug);
    else setSelected(selected === slug ? null : slug);
  }

  // Turn the rows into item -> tier index, which is what the server scores.
  function placementsOf(current: Rows): Placements {
    const placements: Placements = {};
    prompt.tiers.forEach((_name, index) => {
      for (const slug of current[index]) placements[slug] = index;
    });
    return placements;
  }

  async function check() {
    setError('');
    setBusy(true);
    try {
      const placements = placementsOf(rows);
      onScored(await api<GuessResponse>('/guesses', 'POST', { day: prompt.day, placements }), placements);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function renderTiles(row: string) {
    return rows[row].map((slug) => {
      const item = prompt.items.find((candidate) => candidate.slug === slug) as Item;
      return (
        <div
          key={slug}
          className={selected === slug ? 'tile selected' : 'tile'}
          role="button"
          tabIndex={0}
          draggable
          aria-pressed={selected === slug}
          onDragStart={(event) => event.dataTransfer.setData('text/plain', slug)}
          onDrop={(event) => handleDrop(event, row, slug)}
          onClick={(event) => {
            event.stopPropagation(); // otherwise the tier's own click handler also runs, and moves the tile to the end
            handleTileClick(slug);
          }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              handleTileClick(slug);
            }
          }}
        >
          <Tile item={item} />
        </div>
      );
    });
  }

  const left = rows.unranked.length;
  const buttonText =
    guessesLeft === 0
      ? 'No guesses left today'
      : left > 0
        ? `Place ${left} more ${left === 1 ? 'item' : 'items'}`
        : `Check my guess (${guessesLeft} ${guessesLeft === 1 ? 'guess' : 'guesses'} left)`;

  // The checked guess the board matches right now, if any: just after checking, or after a reload. Its per-tier results are drawn inside the tiers. Moving a tile makes the
  // board differ, so the results disappear rather than describe tiles that have moved.
  const current = placementsOf(rows);
  const sameAsBoard = (guess: GuessRecord) =>
    left === 0 && prompt.items.every((item) => guess.placements[item.slug] === current[item.slug]);
  const shown = [...guesses].reverse().find(sameAsBoard);
  const previewGuess = guesses.find((guess) => guess.number === previewing);

  return (
    <section>
      <div className="tiers">
        {prompt.tiers.map((name, index) => {
          // How many of the community's items in this tier the guess also put here, out of all of them.
          const result = shown?.tierResults?.[index];
          // Blank tiles show how many items the community put in this tier. Each item placed here
          // takes the place of one blank; a tier with more items than that simply has no blanks left.
          const blanks = Math.max(0, (prompt.tierSizes?.[index] ?? 0) - rows[index].length);
          return (
            <div
              className="tier"
              key={index}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => handleDrop(event, String(index))}
            >
              {/* Colors go by position, so the top tier is always red whatever it is called. */}
              <button
                className={`tier-label tier-${index}${name.length > 3 ? ' long' : ''}`}
                aria-label={`Move selected item to tier ${name}, which holds ${prompt.tierSizes?.[index] ?? 0} items`}
                onClick={() => selected && move(selected, String(index))}
              >
                {name}
              </button>
              <div
                className={hasShare(result) ? 'tier-items scored' : 'tier-items'}
                onClick={() => selected && move(selected, String(index))}
              >
                <TierShare result={result} tierName={name} />
                {fullTier === String(index) && (
                  <span className="tier-full" role="status">
                    {tierFullMessage(prompt.tierSizes?.[index] ?? 0)}
                  </span>
                )}
                {renderTiles(String(index))}
                {Array.from({ length: blanks }, (_unused, blank) => (
                  <div key={`blank-${blank}`} className="tile placeholder" aria-hidden="true" />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div
        className="unranked"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => handleDrop(event, 'unranked')}
        onClick={() => selected && move(selected, 'unranked')}
      >
        {renderTiles('unranked')}
      </div>

      {error && <p className="error">{error}</p>}
      <button className="button primary" disabled={left > 0 || guessesLeft === 0 || busy} onClick={check}>
        {buttonText}
      </button>

      {/* Previewing shows a guess below without touching the tiers above, and does not use up a guess. */}
      <GuessChart guesses={guesses} previewing={previewing} onPreview={setPreviewing} />
      {previewGuess && <GuessPreview prompt={prompt} guess={previewGuess} />}
    </section>
  );
}
