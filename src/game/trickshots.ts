export function trickshotPoints(gates: number, contact: boolean, luck: boolean, metres: number): number {
  return gates * 10 + (contact ? 6 : 0) + (luck ? 3 : 0) + Math.min(5, Math.floor(metres / 3))
}

export type Strike = { round: number; playerId: string; points: number }

export function trickshotStandings(strikes: readonly Strike[], wins: ReadonlyMap<string, number>, players: readonly string[]) {
  const rows = players.map(id => ({
    id,
    wins: wins.get(id) ?? 0,
    points: strikes.reduce((sum, shot) => sum + (shot.playerId === id ? shot.points : 0), 0),
  })).sort((a, b) => b.wins - a.wins || b.points - a.points)
  const first = rows[0]
  const tied = rows[1]?.wins === first?.wins && rows[1]?.points === first?.points
  const crown = first && !tied && (first.wins > 0 || first.points > 0) ? first.id : null
  const thirdEye = strikes.reduce<Strike | null>((best, shot) => shot.points > (best?.points ?? 0) ? shot : best, null)
  return { rows, crown, thirdEye }
}
