import { classifyPersonalGameResult } from './chess'
import type { GameRecord } from './chess'

export function summarizeDashboardGames(games: readonly GameRecord[]) {
  let wins = 0, draws = 0, losses = 0, neutralCompleted = 0, practiceCompleted = 0, activeCount = 0
  let unfinished: GameRecord | null = null
  for (const game of games) {
    const result = classifyPersonalGameResult(game)
    if (result === 'active') {
      activeCount += 1
      if (!unfinished) unfinished = game
    } else if (game.isPractice) practiceCompleted += 1
    else if (result === 'win') wins += 1
    else if (result === 'draw') draws += 1
    else if (result === 'loss') losses += 1
    else neutralCompleted += 1
  }
  const personalCompleted = wins + draws + losses
  return { total: games.length, completed: personalCompleted + neutralCompleted + practiceCompleted, personalCompleted, neutralCompleted, practiceCompleted, activeCount, wins, draws, losses, unfinished }
}
