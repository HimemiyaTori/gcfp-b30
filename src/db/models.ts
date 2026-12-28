import type { SongCategory } from '../data/categories'
import type { SettledImportStatus } from '../core/ocr/models'
export interface ScoreAchievements {
    // 未提供完成标记时按 false 处理，Max Chain 缺省表示未记录
    fc?: boolean
    ap?: boolean
    maxChain?: number
}
export interface ScoreRecord extends ScoreAchievements {
    id?: number
    songId: string
    chartId: string
    score: number
    rating: number
    source: 'ocr' | 'manual' | 'excel' | 'nso_ocr'
    syncIssue?: string
    historyId: number
    updatedAt: number
}
export interface ScoreHistory extends Omit<ScoreRecord, 'historyId'> {
    historyKey: string
    userId?: string
    accepted?: boolean
    playedAt?: number
    importedAt: number
    batchId: string
    correctedAt?: number
}
export interface RatingSnapshot {
    owner?: string
    epoch?: number
    id?: number
    day: string
    recordedAt: number
    basic: number
    advanced: number
}
export interface RatingCalculationMetadata {
    key: 'calculation'
    ratingRuleVersion: string
    songLibraryVersion: string
}
export type RecognitionSource = 'manual' | 'album'
export interface RecognitionJob {
    name: string
    index: number
    status: SettledImportStatus
    error: string
    preview?: Blob
}
// 首页录入与相册同步各保留最近一次识别结果
export interface RecognitionRun {
    key: RecognitionSource
    finishedAt: number
    jobs: RecognitionJob[]
}
export interface ScoreRow extends ScoreAchievements {
    syncIssue?: string
    id: number
    songId: string
    chartId: string
    ja: string
    en: string
    artist: string
    category: SongCategory
    difficulty: string
    mode: string
    level: string
    score: number
    rating: number
    updatedAt: number
    importedAt?: number
    correctedAt?: number
    coverSourceUrl: string
}
