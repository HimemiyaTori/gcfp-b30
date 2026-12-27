import type { ScoreHistory } from '../../db/models'
import { database as db } from '../../db/database'
import { scoreRepository } from '../../db/scoreRepository'
import { accountContext } from '../../db/accountContext'
import { initialAlbumState } from '../../db/albumModels'
import { enqueue, checkContext, toRow, type Pending } from './outbox'
import { sameHistory, type HistoryRow, type Outcome, type Snapshot } from '../../../shared/history'

const userId = accountContext.userId!
export type Choice = 'local' | 'remote' | 'merge'

export async function choiceData(snapshot: Snapshot) {
    const previous = await db.syncState.get('current')
    if (previous?.userId === userId || !(snapshot.datasetEpoch || snapshot.count)) return
    const unassigned = await db.scoreHistory.filter((row) => !row.userId).toArray()
    if (unassigned.length) return JSON.stringify(unassigned.map(toRow))
}

async function putRemote(row: HistoryRow, changed: Set<string>, known?: Map<string, ScoreHistory>) {
    const local = known ? known.get(row.historyKey) : await db.scoreHistory.where('historyKey').equals(row.historyKey).first()
    if (!local && row.deletedAt !== undefined) return
    changed.add(row.chartId)
    if (row.deletedAt !== undefined) {
        if (local) await db.scoreHistory.delete(local.id!)
        return
    }
    await db.scoreHistory.put({
        ...row,
        id: local?.id,
        accepted: true,
        userId,
        maxChain: row.maxChain ?? undefined,
        rating: local?.rating ?? 0,
    })
}

export async function align(snapshot: Snapshot, choice?: Choice) {
    const { datasetEpoch, rows } = snapshot
    const cloud = new Map(rows.map((row) => [row.historyKey, row]))
    await scoreRepository.reconcile(async (changedCharts) => {
        const previous = await db.syncState.get('current')
        const same = previous?.userId === userId
        if (same && previous.datasetEpoch > datasetEpoch) throw new Error('epoch_changed')
        const reset = same && previous.datasetEpoch < datasetEpoch
        if (reset) {
            const album = (await db.albumState.get('album')) ?? initialAlbumState()
            await db.albumState.put({ ...album, datasetEpoch: album.datasetEpoch + 1 })
            await db.albumItems.clear()
            await db.recognitionRuns.clear()
        }
        if (!same || reset) await db.syncState.put({ key: 'current', userId, datasetEpoch })
        const local = await db.scoreHistory.toArray()
        const byKey = new Map(local.map((entry) => [entry.historyKey, entry]))
        const unpublished = new Map<string, Pending>()
        const pending = new Map<string, Pending[]>()
        for (const item of await db.outbox.toArray()) {
            const key = item.operation.row.historyKey
            if (reset && item.userId === userId && item.operation.action === 'append_history')
                unpublished.set(key, item)
            if (
                item.userId !== userId ||
                reset ||
                (item.operation.action !== 'append_history' && !cloud.has(key) && !pending.has(key))
            ) {
                await db.outbox.delete(item.id!)
                continue
            }
            if (item.operation.datasetEpoch === -1) {
                item.operation.datasetEpoch = datasetEpoch
                await db.outbox.put(item)
            }
            const list = pending.get(key) ?? []
            list.push(item)
            pending.set(key, list)
        }
        for (const entry of local) {
            if (
                (entry.userId && entry.userId !== userId) ||
                (!entry.userId && choice === 'remote') ||
                (entry.accepted && (reset || !cloud.has(entry.historyKey)))
            ) {
                changedCharts.add(entry.chartId)
                byKey.delete(entry.historyKey)
                await db.scoreHistory.delete(entry.id!)
                continue
            }
            if (!entry.userId) {
                entry.userId = userId
                await db.scoreHistory.put(entry)
            }
            if (!entry.syncIssue && !cloud.has(entry.historyKey) && !pending.has(entry.historyKey)) {
                const original = unpublished.get(entry.historyKey)
                // 旧代次回执已删除，无法区分丢失响应与从未送达，保留本机副本防止复活已清空成绩
                if (original?.sent) {
                    changedCharts.add(entry.chartId)
                    await db.scoreHistory.update(entry.id!, { syncIssue: 'unconfirmed_reset' })
                } else
                    await enqueue(
                        db,
                        entry,
                        'append_history',
                        original?.operation.media,
                        original?.operation.existing ?? !original,
                    )
            }
        }
        for (const row of rows) {
            const list = pending.get(row.historyKey)
            if (list) {
                if (list.at(-1)!.operation.row.updatedAt > row.updatedAt) {
                    await db.scoreHistory.where('historyKey').equals(row.historyKey).modify({ accepted: true })
                    continue
                }
                await db.outbox.bulkDelete(list.map((item) => item.id!))
            }
            const entry = byKey.get(row.historyKey)
            if (
                entry?.accepted &&
                entry.userId === userId &&
                !reset &&
                !list &&
                sameHistory(toRow(entry), row) &&
                row.deletedAt === undefined
            )
                continue
            await putRemote(row, changedCharts, byKey)
        }
        return !same || reset
    })
}

export async function nextBatch() {
    return db.transaction('rw', db.outbox, async () => {
        checkContext()
        const queued = await db.outbox.where('userId').equals(userId).limit(5).toArray()
        const items: Pending[] = []
        for (const item of queued) {
            // 后续编辑必须等新增得到确认，拒绝或去重时不能操作错误的历史
            if (items.some((previous) => previous.operation.row.historyKey === item.operation.row.historyKey)) break
            items.push(item)
        }
        for (const item of items) if (!item.sent) await db.outbox.update(item.id!, { sent: true })
        return items
    })
}

export async function accept(items: Pending[], results: Outcome[]) {
    // 常规成功回执不改变成绩，批量导入时避免每五条都重建全库
    if (results.every((result) => result.status === 'applied')) {
        await db.transaction('rw', db.outbox, db.scoreHistory, async () => {
            checkContext()
            await db.outbox.bulkDelete(items.map((item) => item.id!))
            await db.scoreHistory
                .where('historyKey')
                .anyOf(items.map((item) => item.operation.row.historyKey))
                .modify({ accepted: true })
        })
        return ''
    }
    let failure = ''
    await scoreRepository.reconcile(async (changedCharts) => {
        for (const [index, item] of items.entries()) {
            const outcome = results[index]
            if (!(await db.outbox.get(item.id!))) continue
            const key = item.operation.row.historyKey
            changedCharts.add(item.operation.row.chartId)
            if (outcome.status === 'rejected') {
                if (!['chart_exists', 'binding_changed', 'missing_history'].includes(outcome.error)) {
                    failure = outcome.error
                    continue
                }
                failure ||= outcome.error
                await db.outbox.where('operation.row.historyKey').equals(key).delete()
                // 云端拒绝并不代表本机录入无效，保留原分数和提交期间的编辑
                await db.scoreHistory.where('historyKey').equals(key).modify({ syncIssue: outcome.error })
                continue
            }
            await db.outbox.delete(item.id!)
            if (outcome.row.historyKey !== key) {
                const changed = await db.outbox.where('operation.row.historyKey').equals(key).count()
                if (changed) {
                    await db.scoreHistory.where('historyKey').equals(key).modify({ syncIssue: 'duplicate_edited' })
                    failure ||= 'duplicate_edited'
                } else {
                    const adopted = outcome.row
                    if (
                        !(await db.scoreHistory.where('historyKey').equals(adopted.historyKey).count()) &&
                        !(await db.outbox.where('operation.row.historyKey').equals(adopted.historyKey).count())
                    )
                        await putRemote(adopted, changedCharts)
                    await db.scoreHistory.where('historyKey').equals(key).delete()
                }
                await db.outbox.where('operation.row.historyKey').equals(key).delete()
                continue
            }
            const newer = await db.outbox.where('operation.row.historyKey').equals(key).last()
            if (!newer) await putRemote(outcome.row, changedCharts)
            else await db.scoreHistory.where('historyKey').equals(key).modify({ accepted: true })
        }
    })
    return failure
}
