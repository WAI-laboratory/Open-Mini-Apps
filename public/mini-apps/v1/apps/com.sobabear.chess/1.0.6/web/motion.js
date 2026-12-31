/**
 * Visual plan for a played move. No DOM.
 *
 * Squares are 0–63, the same indices chess.js uses. The board updates its state
 * immediately; this plan only tells the view which pieces to slide and which
 * captured pieces to fade out.
 *
 * @param {{from: number, to: number, piece: string, captured: string, promo: string, flag: string}} move
 * @returns {{
 *   from: number, to: number, piece: string, promo: string,
 *   companions: {from: number, to: number, piece: string}[],
 *   disappearing: {square: number, piece: string}[]
 * }}
 */
export function movePlan(move) {
  const white = move.piece === move.piece.toUpperCase();
  const plan = {
    from: move.from,
    to: move.to,
    piece: move.piece,
    promo: move.promo || '',
    companions: [],
    disappearing: [],
  };
  if (move.flag === 'castle') {
    const kingSide = move.to > move.from;
    plan.companions.push({
      from: kingSide ? move.from + 3 : move.from - 4,
      to: kingSide ? move.from + 1 : move.from - 1,
      piece: white ? 'R' : 'r',
    });
  }
  if (move.flag === 'ep') {
    plan.disappearing.push({ square: move.to + (white ? 8 : -8), piece: white ? 'p' : 'P' });
  } else if (move.captured) {
    plan.disappearing.push({ square: move.to, piece: move.captured });
  }
  return plan;
}
