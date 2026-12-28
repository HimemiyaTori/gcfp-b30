import { librarySongs as songs } from './songLibrary'
import metadata from '../src/data/metadata.json'

export const libraryVersion = metadata.songLibraryVersion
export const MAX_SCORE = 1050000
export const DEFAULT_MAX_CHAIN = 2000
export function getMaxChainLimit(chart?: { combo?: number | null }) {
    const combo = chart?.combo
    return Number.isSafeInteger(combo) && combo! >= 0 ? combo! : DEFAULT_MAX_CHAIN
}
export function isValidScore(score: unknown): score is number {
    return typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= MAX_SCORE
}
export interface HistoryRow {
    historyKey: string
    songId: string
    chartId: string
    score: number
    fc: boolean
    ap: boolean
    maxChain: number | null
    source: 'ocr' | 'excel' | 'manual' | 'nso_ocr'
    importedAt: number
    playedAt: number
    updatedAt: number
    batchId: string
    correctedAt?: number
    deletedAt?: number
}
export interface MediaKey {
    mediaId: string
    contentHash: string
    bindingGeneration: number
    accountId: string
}
export interface Mutation {
    mutationId: string
    datasetEpoch: number
    action: 'append_history' | 'edit_history' | 'delete_history'
    row: HistoryRow
    media?: MediaKey
    existing?: boolean
}
export interface Snapshot {
    resetGuard: string
    datasetEpoch: number
    rows: HistoryRow[]
    count: number
    libraryVersion: string
}
export type Outcome =
    | { status: 'applied' | 'superseded' | 'duplicate_media'; row: HistoryRow }
    | {
          status: 'rejected'
          error:
              | 'invalid_history'
              | 'mutation_conflict'
              | 'epoch_changed'
              | 'binding_changed'
              | 'chart_exists'
              | 'missing_history'
      }
export function identity(
    value: Pick<HistoryRow, 'chartId' | 'score'> & { maxChain?: number | null; fc?: boolean; ap?: boolean },
) {
    return JSON.stringify([value.chartId, value.score, value.maxChain ?? null, !!(value.fc || value.ap), !!value.ap])
}
const charts = new Map(
    songs.flatMap((song) => song.charts.map((chart) => [chart.id, { songId: song.id, combo: chart.combo }] as const)),
)
export function uuid(value: unknown) {
    return typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value)
}
export function integer(value: unknown): value is number {
    return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 8640000000000000
}
export function identifier(value: unknown) {
    return typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\x00-\x1f]/.test(value)
}
const fields = new Set(
    'historyKey songId chartId score fc ap maxChain source importedAt playedAt updatedAt batchId correctedAt deletedAt'.split(
        ' ',
    ),
)
export function validHistory(row: HistoryRow, existing = false) {
    const chart = charts.get(row?.chartId)
    return (
        !!chart &&
        chart.songId === row.songId &&
        Object.keys(row).every((key) => fields.has(key)) &&
        uuid(row.historyKey) &&
        identifier(row.batchId) &&
        isValidScore(row.score) &&
        typeof row.fc === 'boolean' &&
        typeof row.ap === 'boolean' &&
        (!row.ap || row.fc) &&
        (row.maxChain === null || (integer(row.maxChain) && (existing || row.maxChain <= getMaxChainLimit(chart)))) &&
        ['manual', 'excel', 'ocr', 'nso_ocr'].includes(row.source) &&
        [row.importedAt, row.playedAt, row.updatedAt].every(integer) &&
        (row.correctedAt === undefined || integer(row.correctedAt)) &&
        (row.deletedAt === undefined || row.deletedAt === row.updatedAt)
    )
}
export function sameHistory(a: HistoryRow, b: HistoryRow) {
    for (const key of fields) if (a[key as keyof HistoryRow] !== b[key as keyof HistoryRow]) return false
    return true
}

export function matchesOutcome(result: Outcome & { mutationId: string }, operation: Mutation) {
    if (result?.mutationId !== operation.mutationId) return false
    if (result.status === 'rejected')
        return [
            'invalid_history',
            'mutation_conflict',
            'epoch_changed',
            'binding_changed',
            'chart_exists',
            'missing_history',
        ].includes(result.error)
    if (!validHistory(result.row, true)) return false
    if (result.status === 'applied') return sameHistory(result.row, operation.row)
    if (result.status === 'duplicate_media') return !!operation.media
    if (result.status !== 'superseded') return false
    if (result.row.historyKey === operation.row.historyKey)
        return operation.action === 'append_history' || result.row.updatedAt >= operation.row.updatedAt
    return operation.action === 'append_history' && identity(result.row) === identity(operation.row)
}
