export interface SkillMetric {
  id: 'tactics' | 'lessons' | 'endgame' | 'middlegame' | 'practice' | 'games'
  labelVi: string
  labelEn: string
  /** Percentage 0-100, or null when below minimum sample size. */
  score: number | null
  sampleCount: number
  minSample: number
  detailVi: string
  detailEn: string
}

export interface SkillProfileInput {
  gamesCompleted: number
  gamesWon: number
  puzzleAttempts: number
  puzzleSolved: number
  lessonsDone: number
  lessonsTotal: number
  endgamesVerified: number
  endgamesTotal: number
  middlegameDone: number
  middlegameTotal: number
  practiceDone: number
  practiceTotal: number
}

/**
 * Evidence-based skill profile computed strictly from persisted learner data.
 * Never fabricates scores when sampleCount < minSample.
 */
export function computeSkillProfile(input: SkillProfileInput): SkillMetric[] {
  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : null)

  return [
    {
      id: 'tactics',
      labelVi: 'Chiến thuật (Câu đố thường)',
      labelEn: 'Tactics (Rated Puzzles)',
      score: input.puzzleAttempts >= 5 ? pct(input.puzzleSolved, input.puzzleAttempts) : null,
      sampleCount: input.puzzleAttempts,
      minSample: 5,
      detailVi: `${input.puzzleSolved}/${input.puzzleAttempts} lượt giải đúng (không gồm Rush/Survival/Streak)`,
      detailEn: `${input.puzzleSolved}/${input.puzzleAttempts} solved (excludes Rush/Survival/Streak)`,
    },
    {
      id: 'games',
      labelVi: 'Kết quả ván đấu',
      labelEn: 'Game Results',
      score: input.gamesCompleted >= 3 ? pct(input.gamesWon, input.gamesCompleted) : null,
      sampleCount: input.gamesCompleted,
      minSample: 3,
      detailVi: `${input.gamesWon}/${input.gamesCompleted} ván thắng`,
      detailEn: `${input.gamesWon}/${input.gamesCompleted} won`,
    },
    {
      id: 'lessons',
      labelVi: 'Bài học hệ thống',
      labelEn: 'Structured Lessons',
      score: input.lessonsDone >= 1 ? pct(input.lessonsDone, input.lessonsTotal) : null,
      sampleCount: input.lessonsDone,
      minSample: 1,
      detailVi: `${input.lessonsDone}/${input.lessonsTotal} bài hoàn thành`,
      detailEn: `${input.lessonsDone}/${input.lessonsTotal} completed`,
    },
    {
      id: 'endgame',
      labelVi: 'Tàn cuộc xác thực',
      labelEn: 'Verified Endgames',
      score: input.endgamesVerified >= 1 ? pct(input.endgamesVerified, input.endgamesTotal) : null,
      sampleCount: input.endgamesVerified,
      minSample: 1,
      detailVi: `${input.endgamesVerified}/${input.endgamesTotal} thế đã xác thực`,
      detailEn: `${input.endgamesVerified}/${input.endgamesTotal} verified`,
    },
    {
      id: 'middlegame',
      labelVi: 'Chiến lược Trung cuộc',
      labelEn: 'Middlegame Strategy',
      score: input.middlegameDone >= 1 ? pct(input.middlegameDone, input.middlegameTotal) : null,
      sampleCount: input.middlegameDone,
      minSample: 1,
      detailVi: `${input.middlegameDone}/${input.middlegameTotal} tình huống`,
      detailEn: `${input.middlegameDone}/${input.middlegameTotal} scenarios`,
    },
    {
      id: 'practice',
      labelVi: 'Thực hành chuyên sâu',
      labelEn: 'Practice Drills',
      score: input.practiceDone >= 1 ? pct(input.practiceDone, input.practiceTotal) : null,
      sampleCount: input.practiceDone,
      minSample: 1,
      detailVi: `${input.practiceDone}/${input.practiceTotal} bài thực hành`,
      detailEn: `${input.practiceDone}/${input.practiceTotal} drills`,
    },
  ]
}

export interface PlanBlock {
  id: string
  minutes: number
  target: 'training' | 'study' | 'play'
  titleVi: string
  titleEn: string
  reasonVi: string
  reasonEn: string
}

export interface DailyPlanContext {
  dueMistakes: number
  solvedToday: number
  dailyGoal: number
  weakestTheme?: string
  remainingLessons: number
  remainingEndgames: number
  remainingPractice: number
}

/**
 * Deterministic rule-based daily training planner respecting the chosen time budget.
 */
export function buildAdaptiveDailyPlan(
  budgetMinutes: 10 | 15 | 20 | 30 | 60,
  ctx: DailyPlanContext,
): PlanBlock[] {
  const blocks: PlanBlock[] = []
  let remaining = budgetMinutes

  const push = (block: PlanBlock) => {
    if (remaining <= 0) return
    const mins = Math.min(block.minutes, remaining)
    blocks.push({ ...block, minutes: mins })
    remaining -= mins
  }

  if (ctx.dueMistakes > 0) {
    push({
      id: 'srs',
      minutes: budgetMinutes <= 20 ? 5 : 10,
      target: 'study',
      titleVi: `Ôn SRS (${ctx.dueMistakes} lỗi đến hạn)`,
      titleEn: `SRS Review (${ctx.dueMistakes} due)`,
      reasonVi: 'Ưu tiên củng cố sai lầm cũ đúng chu kỳ lặp lại.',
      reasonEn: 'Reinforce prior mistakes right when due.',
    })
  }

  const gap = Math.max(0, ctx.dailyGoal - ctx.solvedToday)
  push({
    id: 'puzzles',
    minutes: budgetMinutes <= 10 ? 5 : budgetMinutes <= 20 ? 5 : budgetMinutes === 30 ? 10 : 15,
    target: 'training',
    titleVi: ctx.weakestTheme ? `Câu đố: ${ctx.weakestTheme}` : 'Câu đố chiến thuật',
    titleEn: ctx.weakestTheme ? `Puzzles: ${ctx.weakestTheme}` : 'Tactical puzzles',
    reasonVi: ctx.weakestTheme
      ? 'Khắc phục chủ đề có tỉ lệ đúng thấp gần đây.'
      : gap > 0
        ? `Còn ${gap} câu để đạt mục tiêu hôm nay.`
        : 'Giữ nhịp phản xạ chiến thuật hàng ngày.',
    reasonEn: ctx.weakestTheme
      ? 'Targets your lowest-accuracy theme recently.'
      : gap > 0
        ? `${gap} more to hit today’s daily goal.`
        : 'Maintain sharp tactical vision.',
  })

  if (remaining >= 5 && ctx.remainingLessons > 0) {
    push({
      id: 'lesson',
      minutes: budgetMinutes === 60 ? 15 : 10,
      target: 'study',
      titleVi: 'Bài học mới tiếp theo',
      titleEn: 'Next structured lesson',
      reasonVi: `Còn ${ctx.remainingLessons} bài chưa hoàn thành trong lộ trình.`,
      reasonEn: `${ctx.remainingLessons} lessons left in the curriculum.`,
    })
  }

  if (remaining >= 5 && (ctx.remainingEndgames > 0 || ctx.remainingPractice > 0)) {
    push({
      id: 'endgame-practice',
      minutes: 10,
      target: 'study',
      titleVi: 'Tàn cuộc / Thực hành',
      titleEn: 'Endgame / Practice drill',
      reasonVi: 'Chuyển hóa kỹ thuật thực chiến và kiểm chứng mục tiêu.',
      reasonEn: 'Verify real conversion and defensive technique.',
    })
  }

  if (remaining >= 5) {
    push({
      id: 'play-review',
      minutes: remaining,
      target: 'play',
      titleVi: 'Đấu 1 ván & Phân tích lại',
      titleEn: 'Play 1 game & Review',
      reasonVi: 'Áp dụng kiến thức mới vào ván đấu thực tế.',
      reasonEn: 'Apply today’s concepts in a practical game.',
    })
  }

  return blocks
}

export interface DailyPlanProgress {
  date: string
  budgetMinutes: 10 | 20 | 30 | 60
  completedIds: string[]
  skippedIds: string[]
}

export const DAILY_PLAN_KEY = 'gambit-daily-plan:v1'

export function localDateKey(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function loadDailyPlanProgress(storage: Storage, now = new Date()): DailyPlanProgress {
  const today = localDateKey(now)
  const fallback: DailyPlanProgress = {
    date: today,
    budgetMinutes: 20,
    completedIds: [],
    skippedIds: [],
  }
  try {
    const raw = storage.getItem(DAILY_PLAN_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<DailyPlanProgress>
    if (parsed.date !== today) return fallback
    const budget =
      parsed.budgetMinutes === 10 ||
      parsed.budgetMinutes === 20 ||
      parsed.budgetMinutes === 30 ||
      parsed.budgetMinutes === 60
        ? parsed.budgetMinutes
        : 20
    return {
      date: today,
      budgetMinutes: budget,
      completedIds: Array.isArray(parsed.completedIds) ? parsed.completedIds.filter((x): x is string => typeof x === 'string') : [],
      skippedIds: Array.isArray(parsed.skippedIds) ? parsed.skippedIds.filter((x): x is string => typeof x === 'string') : [],
    }
  } catch {
    return fallback
  }
}

export function saveDailyPlanProgress(progress: DailyPlanProgress, storage: Storage): void {
  try {
    storage.setItem(DAILY_PLAN_KEY, JSON.stringify(progress))
  } catch {
    // Ignore storage errors.
  }
}
