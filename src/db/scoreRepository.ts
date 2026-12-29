import { accountContext } from './accountContext'
import { enqueue, checkContext, withScoreLock } from '../core/sync/outbox'
import type { MediaKey } from '../../shared/history'
import versions from '../data/metadata.json'
import { songService } from '../core/song/songService'
import { getChartRating, getTotalRating } from '../core/rating/calculator'
import { localDay } from '../core/rating/calendar'
import { database, type ScoreDatabase } from './database'
import type { RatingSnapshot, ScoreAchievements, ScoreHistory, ScoreRecord } from './models'
import Dexie from 'dexie'
import { t } from '../i18n'
import { validateScore, validateAchievements, normalizeAchievements } from '../core/score/validation'
import { DomainError } from '../core/errors'
import { mergeBest, scoreIdentity, selectExcelScores, type ImportedScore } from '../core/score/import'
import { initialAlbumState, type AlbumItem } from './albumModels'

export function createScoreRepository(db: ScoreDatabase, library = songService, version = versions) {
    const tables = [db.scores, db.scoreHistory, db.ratingSnapshots, db.metadata, db.albumItems, db.albumState, db.outbox, db.syncState]
    const write = <T>(work: () => Promise<T>) => withScoreLock('shared', () => db.transaction('rw', tables, work))
    const rating = (row: ImportedScore) => {
        validateScore(row.score)
        return getChartRating(row.score, library.getChart(row.songId, row.chartId).chart.level)
    }
    const playedAt = (row: ScoreHistory) => row.playedAt ?? row.importedAt
    const chronological = (a: ScoreHistory, b: ScoreHistory) => playedAt(a) - playedAt(b) || a.importedAt - b.importedAt || (a.historyKey < b.historyKey ? -1 : a.historyKey > b.historyKey ? 1 : 0)
    const recordFrom = (entry: ScoreHistory, value = entry.rating): ScoreRecord => ({
        id: entry.id, historyId: entry.id!, syncIssue: entry.syncIssue, songId: entry.songId, chartId: entry.chartId,
        score: entry.score, rating: value, source: entry.source, updatedAt: entry.updatedAt,
        // 旧历史保留原始完成信息，新上限只校验录入与修改，避免阻断整个成绩库
        ...normalizeAchievements(entry),
    })
    const owner = accountContext.userId ?? ''
    const trend = () => db.ratingSnapshots.where('[owner+day]').between([owner, Dexie.minKey], [owner, Dexie.maxKey])
    function totals(records: Iterable<ScoreRecord>) {
        const ratings = { basic: [] as number[], advanced: [] as number[] }
        for (const record of records) ratings[library.getChart(record.songId, record.chartId).chart.mode].push(record.rating)
        return { basic: getTotalRating(ratings.basic), advanced: getTotalRating(ratings.advanced) }
    }
    async function saveDailySnapshot() {
        const state = await db.syncState.get('current')
        // 换号后的首次对齐完成前，成绩表仍属于上一个账号
        if ((state?.userId ?? '') !== owner) return
        const epoch = state?.datasetEpoch ?? 0
        let latest = await trend().last()
        if (latest && latest.epoch !== epoch) {
            await trend().delete()
            latest = undefined
        }
        const records = await db.scores.toArray()
        if (!latest && !records.length) return
        const { basic, advanced } = totals(records)
        if (latest?.basic === basic && latest.advanced === advanced) return
        const recordedAt = Date.now(), day = localDay(recordedAt)
        // 系统日期回退时也不覆盖已经保存的过去日期
        if (latest && day < latest.day) return
        await db.ratingSnapshots.put({ ...(latest?.day === day ? { id: latest.id } : {}), owner, epoch, day, recordedAt, basic, advanced })
    }
    async function rebuildBest(backfillEpoch?: number) {
        const history = (await db.scoreHistory.toArray()).sort(chronological)
        const best = new Map<string, ScoreRecord>()
        const snapshots: RatingSnapshot[] = []
        const now = Date.now()
        let day = ''
        let recordedAt = 0
        function finishDay() {
            const { basic, advanced } = totals(best.values())
            const last = snapshots.at(-1)
            if (last?.basic === basic && last.advanced === advanced) return
            snapshots.push({ owner, epoch: backfillEpoch, day, recordedAt, basic, advanced })
        }
        for (const entry of history) {
            const time = playedAt(entry)
            if (backfillEpoch !== undefined) {
                // 在合入下一天的成绩前记录日末最佳，设备时钟偏快的成绩计入今天
                const timestamp = Math.min(time, now)
                const nextDay = localDay(timestamp)
                if (day && nextDay !== day) finishDay()
                day = nextDay
                recordedAt = timestamp
            }
            if (entry.playedAt === undefined) await db.scoreHistory.update(entry.id!, { playedAt: time })
            const value = rating(entry)
            if (entry.rating !== value) await db.scoreHistory.update(entry.id!, { rating: value })
            best.set(entry.chartId, mergeBest(best.get(entry.chartId), recordFrom(entry, value)))
        }
        await db.scores.clear()
        await db.scores.bulkPut([...best.values()])
        if (backfillEpoch !== undefined) {
            if (day) finishDay()
            await trend().delete()
            if (snapshots.length) await db.ratingSnapshots.bulkAdd(snapshots)
        }
    }
    type AppendedHistory = ScoreHistory & { backdated: boolean }
    async function projectAppended(entries: AppendedHistory[]) {
        if (!entries.length) return
        entries.sort(chronological)
        const replay = new Set(entries.filter(entry => entry.backdated).map(entry => entry.chartId))
        const records = await db.scores.toArray()
        const best = new Map(records.map(record => [record.chartId, record]))
        const changed = new Set<string>()
        for (const entry of entries) {
            if (replay.has(entry.chartId)) continue
            const old = best.get(entry.chartId)
            const next = mergeBest(old, recordFrom(entry))
            if (next !== old) changed.add(entry.chartId)
            best.set(entry.chartId, next)
        }
        const replacements = [...changed].map(chartId => best.get(chartId)!)
        await db.scores.bulkDelete(records.filter(record => changed.has(record.chartId) && best.get(record.chartId)!.id !== record.id).map(record => record.id!))
        await db.scores.bulkPut(replacements)
        for (const chartId of replay) await rebuildChart(chartId)
        await saveDailySnapshot()
    }
    async function rebuildChart(chartId: string) {
        const history = (await db.scoreHistory.where('chartId').equals(chartId).toArray()).sort(chronological)
        let best: ScoreRecord | undefined
        for (const entry of history) {
            const value = rating(entry)
            if (entry.rating !== value) await db.scoreHistory.update(entry.id!, { rating: value })
            best = mergeBest(best, recordFrom(entry, value))
        }
        const old = await db.scores.where('chartId').equals(chartId).first()
        if (old && old.id !== best?.id) await db.scores.delete(old.id!)
        if (best) await db.scores.put(best)
    }
    async function append(input: ImportedScore, source: ScoreHistory['source'], batchId: string, now: number, media?: MediaKey) {
        const details = validateAchievements(input, library.getChart(input.songId, input.chartId).chart)
        if (source !== 'manual') {
            const latest = await db.scoreHistory.where('[chartId+importedAt+historyKey]').between([input.chartId, Dexie.minKey], [input.chartId, Dexie.maxKey]).reverse().first()
            if (latest && scoreIdentity(latest) === scoreIdentity(input)) return undefined
        }
        const lastPlayed = await db.scoreHistory.where('[chartId+playedAt]').between([input.chartId, Dexie.minKey], [input.chartId, Dexie.maxKey]).reverse().first()
        const entry: ScoreHistory = { historyKey: crypto.randomUUID(), userId: accountContext.userId, songId: input.songId, chartId: input.chartId, score: input.score, ...details, rating: rating(input), source, importedAt: now, playedAt: source === 'nso_ocr' ? input.updatedAt : now, updatedAt: input.updatedAt ?? now, batchId }
        const id = await db.scoreHistory.add(entry)
        await enqueue(db, entry, 'append_history', media)
        return { ...entry, id, backdated: !!lastPlayed && playedAt(entry) <= playedAt(lastPlayed) }
    }
    async function excelPlan(rows: ImportedScore[]) {
        const chosen = selectExcelScores(rows)
        const current = new Map((await db.scores.toArray()).map(row => [row.chartId, row]))
        const selected: ImportedScore[] = []
        const summary = { recorded: 0, added: 0, updated: 0, skipped: chosen.duplicates, ignored: chosen.ignored }
        for (const row of chosen.rows) {
            const latest = await db.scoreHistory.where('[chartId+importedAt+historyKey]').between([row.chartId, Dexie.minKey], [row.chartId, Dexie.maxKey]).reverse().first()
            if (latest && scoreIdentity(latest) === scoreIdentity(row)) { summary.skipped++; continue }
            selected.push(row)
            summary.recorded++
            const old = current.get(row.chartId)
            if (!old) summary.added++
            else if (row.score > old.score || (row.score === old.score && old.maxChain === undefined && row.maxChain !== undefined)) summary.updated++
        }
        return { selected, summary }
    }
    return {
        async reconcile(work: (changed: Set<string>) => Promise<{ epoch: number; replace: boolean } | void>) {
            await db.transaction('rw', [...tables, db.recognitionRuns], async () => {
                checkContext()
                const changed = new Set<string>()
                const baseline = await work(changed)
                if (!changed.size && !baseline) return
                // 首次对齐或解决数据冲突时回填，切回同一代账号时保留本机的历史快照
                if (baseline && (baseline.replace || (await trend().last())?.epoch !== baseline.epoch)) {
                    await rebuildBest(baseline.epoch)
                    return
                }
                // 少量改动按谱面重放，批量导入时一次遍历全库
                if (changed.size > 32) await rebuildBest()
                else for (const chart of changed) await rebuildChart(chart)
                await saveDailySnapshot()
            })
        },
        async initialize() {
            await db.transaction('rw', tables, async () => {
                const previous = await db.metadata.get('calculation')
                if (previous?.ratingRuleVersion !== version.ratingRuleVersion || previous.songLibraryVersion !== version.songLibraryVersion) {
                    await rebuildBest()
                    await db.metadata.put({ key: 'calculation', ...version })
                }
                await saveDailySnapshot()
            })
        },
        list: () => db.scores.orderBy('updatedAt').reverse().toArray(),
        history: () => db.scoreHistory.orderBy('playedAt').reverse().toArray(),
        snapshots: () => trend().toArray(),
        async previewImport(rows: ImportedScore[]) { return db.transaction('r', tables, async () => (await excelPlan(rows)).summary) },
        async importScores(rows: ImportedScore[]) {
            return write(async () => {
                const { selected, summary } = await excelPlan(rows)
                const now = Date.now(), batch = crypto.randomUUID()
                const entries: AppendedHistory[] = []
                for (const row of selected) {
                    const entry = await append(row, 'excel', batch, now)
                    if (entry) entries.push(entry)
                }
                await projectAppended(entries)
                return summary
            })
        },
        async addManual(songId: string, chartId: string, score: number, achievements: ScoreAchievements = {}) {
            return write(async () => {
                const entry = await append({ songId, chartId, score, ...achievements }, 'manual', crypto.randomUUID(), Date.now())
                if (entry) await projectAppended([entry])
                return entry!.id
            })
        },
        async addOcr(songId: string, chartId: string, score: number, achievements: ScoreAchievements = {}, signal?: AbortSignal, datasetEpoch?: number) {
            return write(async () => {
                signal?.throwIfAborted()
                if (datasetEpoch !== undefined && ((await db.albumState.get('album'))?.datasetEpoch ?? 0) !== datasetEpoch) throw new DomainError('ocr.errors.canceled')
                const transaction = Dexie.currentTransaction!
                const abort = () => transaction.abort()
                signal?.addEventListener('abort', abort, { once: true })
                const cleanup = () => signal?.removeEventListener('abort', abort)
                transaction.on('complete', cleanup)
                transaction.on('abort', cleanup)
                const entry = await append({ songId, chartId, score, ...achievements }, 'ocr', crypto.randomUUID(), Date.now())
                if (entry) await projectAppended([entry])
                signal?.throwIfAborted()
                return { id: entry?.id, skipped: !entry }
            })
        },
        async edit(id: number, score: number, allowLower = false, achievements?: ScoreAchievements) {
            return write(async () => {
                validateScore(score)
                const record = await db.scores.get(id)
                if (!record) throw new Error(t('errors.scoreMissing'))
                if (score < record.score && !allowLower) throw new Error(t('errors.lowerUnconfirmed'))
                const details = validateAchievements(achievements ?? record, library.getChart(record.songId, record.chartId).chart)
                if (scoreIdentity({ ...record, ...details, score }) === scoreIdentity(record)) return
                const original = await db.scoreHistory.get(record.historyId)
                if (!original) throw new Error(t('errors.scoreMissing'))
                const now = Date.now()
                const edited = { ...original, score, rating: rating({ ...record, score }), ...details, updatedAt: now, correctedAt: now }
                await db.scoreHistory.put(edited)
                await enqueue(db, edited, 'edit_history')
                await rebuildChart(record.chartId)
                await saveDailySnapshot()
            })
        },
        async removeHistory(id: number) {
            await write(async () => {
                const record = await db.scoreHistory.get(id)
                if (!record) return
                await enqueue(db, record, 'delete_history')
                await db.scoreHistory.delete(id)
                await rebuildChart(record.chartId)
                await saveDailySnapshot()
            })
        },
        async clear(epoch?: number) {
            await db.transaction('rw', [...tables, db.recognitionRuns], async () => {
                const state = await db.albumState.get('album') ?? initialAlbumState()
                await db.albumState.put({ ...state, datasetEpoch: state.datasetEpoch + 1 })
                checkContext()
                if (accountContext.userId) {
                    if (epoch === undefined) throw new Error('epoch_required')
                    await db.syncState.put({ key: 'current', userId: accountContext.userId, datasetEpoch: epoch })
                } else await db.syncState.clear()
                await db.outbox.clear()
                await db.albumItems.clear()
                await db.scores.clear()
                await db.scoreHistory.clear()
                await trend().delete()
                await db.recognitionRuns.clear()
            })
        },
        async commitAlbum(task: AlbumItem, candidate: ImportedScore) {
            const { accountId, mediaId } = task
            return write(async () => {
                checkContext()
                const aligned = await db.syncState.get('current')
                const item = await db.albumItems.get([accountId, mediaId])
                const state = await db.albumState.get('album')
                if (!item || !state || !aligned || aligned.userId !== accountContext.userId || task.userId !== aligned.userId ||
                    item.userId !== task.userId || task.cloudEpoch !== aligned.datasetEpoch || item.cloudEpoch !== task.cloudEpoch ||
                    task.datasetEpoch !== state.datasetEpoch || task.bindingGeneration !== state.bindingGeneration ||
                    state.accountId !== accountId || item.datasetEpoch !== state.datasetEpoch || item.bindingGeneration !== state.bindingGeneration ||
                    !item.contentHash || task.contentHash !== item.contentHash || state.remoteGeneration === undefined) throw new DomainError('album.stale')
                if (item.stage === 'imported' || item.stage === 'skipped') return { recorded: false, updated: false }
                if (item.stage !== 'needs_review' && item.stage !== 'pending_commit') throw new DomainError('album.stale')
                const time = candidate.updatedAt
                if (!Number.isSafeInteger(time) || time! < Date.UTC(2017, 0, 1) || time! > Date.now() + 86400000) throw new Error(t('album.invalidTime'))
                const details = validateAchievements(candidate, library.getChart(candidate.songId, candidate.chartId).chart)
                rating(candidate)
                const old = await db.scores.where('chartId').equals(candidate.chartId).first()
                const entry = await append({ ...candidate, ...details }, 'nso_ocr', crypto.randomUUID(), Date.now(),
                    { mediaId, accountId, contentHash: item.contentHash, bindingGeneration: state.remoteGeneration })
                if (entry) await projectAppended([entry])
                const id = entry?.id
                await db.albumItems.put({ ...item, candidate: { ...candidate, ...details }, capturedAt: time!, stage: id === undefined ? 'skipped' : 'imported', historyId: id, reason: undefined })
                if (id !== undefined) await db.albumState.put({ ...state, lastImportedAt: Date.now() })
                return { recorded: id !== undefined, updated: id !== undefined && (!old || candidate.score > old.score || (candidate.score === old.score && old.maxChain === undefined && details.maxChain !== undefined)) }
            })
        },
    }
}
export const scoreRepository = createScoreRepository(database)
