import Dexie from 'dexie'
import type { ScoreDatabase } from '../../db/database'
import type { ScoreHistory } from '../../db/models'
import type { HistoryRow, MediaKey, Mutation } from '../../../shared/history'
import { accountContext, currentContext } from '../../db/accountContext'

export interface Pending {
    id?: number
    userId: string
    operation: Mutation
    sent?: boolean
}
export interface SyncState {
    key: 'current'
    userId: string
    datasetEpoch: number
}

export function toRow(entry: ScoreHistory): HistoryRow {
    const { historyKey, songId, chartId, score, importedAt, updatedAt, batchId, source, correctedAt } = entry
    return {
        historyKey,
        songId,
        chartId,
        score,
        importedAt,
        updatedAt,
        batchId,
        source,
        correctedAt,
        fc: !!(entry.fc || entry.ap),
        ap: !!entry.ap,
        maxChain: entry.maxChain ?? null,
        playedAt: entry.playedAt ?? importedAt,
    }
}

// 清空等待云端时，其他标签页的录入在清空完成后再执行
export function withScoreLock<T>(mode: LockMode, work: () => Promise<T>): Promise<T> {
    if (!accountContext.userId || !navigator.locks) return work()
    return navigator.locks.request('groove-score-writes', { mode }, work)
}

export function checkContext() {
    if (!currentContext()) throw new Error('account_changed')
}

// Dexie 按回调引用去重，批量导入在事务提交后只通知一次
const notifyWritten = () => window.dispatchEvent(new Event('scores-written'))

export async function enqueue(
    db: ScoreDatabase,
    entry: ScoreHistory,
    action: Mutation['action'],
    media?: MediaKey,
    existing = false,
) {
    checkContext()
    const userId = entry.userId
    if (!userId) return
    if (accountContext.userId && accountContext.userId !== userId) throw new Error('account_changed')
    if (entry.syncIssue) return
    const state = await db.syncState.get('current')
    const datasetEpoch = state?.userId === userId ? state.datasetEpoch : -1
    const row = toRow(entry)
    if (action === 'delete_history') row.deletedAt = row.updatedAt = Date.now()
    const previous = await db.outbox.where('operation.row.historyKey').equals(row.historyKey).reverse().first()
    // 已发出的内容可能已被服务器接受，后续操作必须另排队
    if (previous && !previous.sent) {
        if (previous.operation.action === 'append_history') {
            if (action === 'delete_history') return db.outbox.delete(previous.id!)
            action = 'append_history'
            media = previous.operation.media
            existing = !!previous.operation.existing
        }
        await db.outbox.delete(previous.id!)
    }
    const operation: Mutation = {
        mutationId: crypto.randomUUID(),
        action,
        row,
        datasetEpoch,
        media,
        existing: existing || undefined,
    }
    await db.outbox.add({ userId, operation })
    if (!existing) Dexie.currentTransaction!.on('complete', notifyWritten)
}
