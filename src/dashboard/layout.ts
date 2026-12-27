import { isWide } from '@/core/aggregate'
import type { Card } from '@/core/schema'

/** One place in the grid of six columns; two small cards may share it. */
export interface Place {
  span: 2 | 3 | 6
  cards: Card[]
}

const spanOf = (card: Card): Place['span'] => (isWide(card) ? 6 : card.width === 'third' ? 2 : 3)
const isSmall = (card: Card) => card.kind === 'number' && card.width === undefined

/** Fills rows from left to right, in the order of the cards. */
export function layoutCards(cards: Card[]): Place[] {
  const places: Place[] = []
  let row: Place[] = []
  const used = () => row.reduce((n, p) => n + p.span, 0)
  const finish = () => {
    // A half card with nothing to sit beside takes the whole row.
    if (row.length === 1 && row[0].span === 3 && row[0].cards.every((c) => c.width === undefined)) row[0].span = 6
    places.push(...row)
    row = []
  }
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]
    const span = spanOf(card)
    if (used() + span > 6) finish()
    const beside = row[0]?.cards[0]
    const pair = row.length === 1 && row[0].span === 3 && beside && !isSmall(beside) && isSmall(card) && cards[i + 1] && isSmall(cards[i + 1])
    row.push({ span, cards: pair ? [card, cards[++i]] : [card] })
    if (used() >= 6) finish()
  }
  finish()
  return places
}
