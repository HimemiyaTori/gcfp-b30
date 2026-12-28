import { parseLevel } from '../song/songService'
import { isValidScore } from '../score/validation'
import type { ScoreRow } from '../../db/models'
import { createScoreComparator } from '../scoreSort'

export const ratingNodes = [[700000, -350], [800000, -200], [850000, -150], [900000, -100], [950000, -50], [1000000, 0], [1010000, 50], [1020000, 100], [1030000, 150], [1040000, 200], [1045000, 250]] as const

// 按第 12 节规定进行精确整数插值，并返回截断到百分位的结果
export function getChartRating(score: number, level: number): number {
    if (!isValidScore(score) || !Number.isFinite(level) || level < 0 || !Number.isInteger(level * 2)) {
        throw new RangeError('Invalid score or chart level')
    }
    const base = BigInt(level * 100)
    if (score <= 500000) return 0
    if (score < 700000) return Number(BigInt(score - 500000) * (base > 350n ? base - 350n : 0n) / 200000n) / 100
    const nodes = ratingNodes
    if (score >= 1045000) return Number(base + 250n) / 100
    for (let i = 1; i < nodes.length; i++) {
        const [end, endOffset] = nodes[i]!
        const [start, startOffset] = nodes[i - 1]!
        if (score <= end) {
            const width = BigInt(end - start)
            const numerator = (base + BigInt(startOffset)) * width + BigInt(score - start) * BigInt(endOffset - startOffset)
            return numerator > 0n ? Number(numerator / width) / 100 : 0
        }
    }
    return 0
}

export const ratingModes = ['BASIC', 'ADVANCED'] as const
export type RatingMode = (typeof ratingModes)[number]
export function getTotalRating(ratings: readonly number[]) {
    return Math.floor(ratings.map(value => Math.round(value * 100)).sort((a, b) => b - a).slice(0, 30).reduce((sum, value) => sum + value, 0) / 30) / 100
}

export function getModeB30(scores: readonly ScoreRow[], mode: RatingMode) {
    const candidates = scores.filter((score) => score.mode === mode)
    const compare = createScoreComparator('rating', 'ja')
    const items = candidates.sort((a, b) => compare(b, a)).slice(0, 30)
    // 先按模式选取谱面，再以整数百分位计算该模式的总 RT
    const rating = getTotalRating(items.map(score => score.rating))
    return {
        mode,
        label: mode,
        averageLevel: items.reduce((sum, row) => sum + parseLevel(row.level), 0) / (items.length || 1),
        averageScore: Math.round(items.reduce((sum, row) => sum + row.score, 0) / (items.length || 1)),
        items,
        rating,
        floor: items.at(-1)?.rating ?? null,
        count: candidates.length,
    }
}
