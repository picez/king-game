# Hearts («Черві») — table game rules (v1)

The 8th multiplayer table game (`game_type = 'hearts'`). Source of truth for
`src/games/hearts/`. The single-player Hearts in the Solitaire section
(`src/solitaire/hearts.ts`, you vs 3 bots) is a separate game and is not affected.

## 1. Players and seats
- Exactly **4 players**, each for themselves. Any seat may be a bot.
- Seats run forward by index (0 → 1 → 2 → 3), like King: the next seat is
  `(seat + 1) % 4`, which the shared screen mapping draws on your **left**, so play
  reads clockwise.

## 2. Deck and deal
- Standard 52 cards, aces high (2 … 10, J, Q, K, A). 13 cards each.
- The first dealer is random; the deal rotates one seat to the left each hand.

## 3. Passing
- Before each hand pass **3 cards**: hand 1 **left** (`seat + 1`), hand 2 **right**
  (`seat + 3`), hand 3 **across** (`seat + 2`), hand 4 **no pass**; then repeat.
- Online the pass is **sequential** (one actor at a time), starting left of the
  dealer: each player privately picks 3 cards, which leave their hand at once.
  Nobody else sees the picks (only *that* a seat has picked). After the 4th pick the
  cards change hands together, and each player sees the 3 cards they **received**.
  Bots pick at once.

## 4. Play
- The holder of the **2♣** leads it to the first trick.
- Follow the led suit if you can; otherwise play any card — except on the **first
  trick**, where hearts and the Q♠ are not allowed unless you have nothing else.
- Hearts cannot be **led** until a heart has been played ("broken"), unless you hold
  only hearts. (The Q♠ does not break hearts.)
- The highest card of the led suit takes the trick and leads the next one. There is
  no trump.

## 5. Scoring
- Each heart = **1** point, the **Q♠ = 13** (26 per hand).
- **Shooting the moon:** a player who takes all 26 scores 0 and every other player
  scores +26.

## 6. End of the match
- The match is checked at the **end of a hand**: once any total reaches the target
  (host option **50** or **100**, default 100) the match ends.
- The **lowest total wins**; players tied for the lowest total **share first place**
  (each records a win).

## 7. Online / privacy
- Server-authoritative. Redaction: own hand only; other players' pass picks are
  face-down placeholders; received cards are visible to their receiver only; a
  spectator sees no hand. Tricks on the table, the last trick, totals and the
  per-hand history are public.
- The between-hands screen (`hand_complete`) is advanced by the server with a
  recorded seed; the deal audit log stores public metadata only (hand, dealer, seed).
- Lifecycle actions (`START_GAME`, `START_NEXT_HAND`) are never accepted from a client.

## 8. Stats
Finished online matches record score-only stats under `game_type = 'hearts'`
(no migration — the column is free text): wins/losses, hands, final total, moons
shot, Q♠ taken, clean hands (no points while nobody shot the moon), tricks and
points taken, and matches finished without taking the Q♠.
