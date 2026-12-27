import { accountContext } from '../../db/accountContext'
import { database as db, databaseReady } from '../../db/database'
import { scoreRepository } from '../../db/scoreRepository'
import { AccountError } from '../errors'
import { allowed, pull, reset, submit } from './api'
import { exclusive, sync, startSync as startScheduler } from './scheduler'
import { checkContext, withScoreLock, toRow } from './outbox'
import { align, choiceData, nextBatch, accept, type Choice } from './reconcile'

export { sync, synchronize, beforeRecognition } from './scheduler'

let prompted: { datasetEpoch: number; resetGuard: string; local: string } | undefined

export function startSync() {
    startScheduler(run)
}

async function run(signal: AbortSignal, choice?: Choice) {
    await databaseReady
    let snapshot = await pull(signal)
    const aligned = await withScoreLock('exclusive', async () => {
        allowed(signal)
        const local = await choiceData(snapshot)
        if (local) {
            if (
                !choice ||
                local !== prompted?.local ||
                snapshot.datasetEpoch !== prompted.datasetEpoch ||
                snapshot.resetGuard !== prompted.resetGuard
            ) {
                prompted = { datasetEpoch: snapshot.datasetEpoch, resetGuard: snapshot.resetGuard, local }
                sync.choosing = true
                return false
            }
            if (choice === 'local') {
                const datasetEpoch = await reset(snapshot, signal)
                snapshot = { ...snapshot, datasetEpoch, resetGuard: 'empty', rows: [], count: 0 }
            }
        } else choice = undefined
        checkContext()
        await align(snapshot, choice)
        return true
    })
    if (!aligned) return
    prompted = undefined
    sync.choosing = false
    let refresh = false
    let conflict = ''
    while (true) {
        allowed(signal)
        const items = await nextBatch()
        if (!items.length) break
        const results = await submit(items.map(item => item.operation), signal)
        const failure = await accept(items, results)
        if (failure === 'epoch_changed') throw new AccountError('epoch_changed')
        if (failure && !['chart_exists', 'binding_changed', 'missing_history', 'duplicate_edited'].includes(failure))
            throw new AccountError(failure)
        if (failure) conflict = failure
        refresh ||= results.some((result) => result.status !== 'applied')
    }
    if (refresh) await align(await pull(signal))
    if (conflict) throw new AccountError(conflict)
    return Date.now()
}

async function localHistory() {
    // 收到回执或重算 Rating 不改变用户正在确认的成绩内容
    return JSON.stringify((await db.scoreHistory.toArray()).map(toRow))
}

export async function prepareClear() {
    const local = await localHistory()
    return exclusive(async () => {
        const { datasetEpoch, resetGuard } = await pull(new AbortController().signal)
        return { local, datasetEpoch, resetGuard }
    })
}

export async function clearCloud(preview: Awaited<ReturnType<typeof prepareClear>>) {
    await exclusive(() =>
        withScoreLock('exclusive', async () => {
            const state = await db.syncState.get('current')
            if (
                !state ||
                state.userId !== accountContext.userId ||
                sync.choosing ||
                state.datasetEpoch !== preview.datasetEpoch ||
                preview.local !== (await localHistory())
            )
                throw new AccountError('request_failed')
            const epoch = await reset(preview, new AbortController().signal)
            await scoreRepository.clear(epoch)
            sync.lastSuccess = 0
            sync.error = ''
        }),
    )
}
