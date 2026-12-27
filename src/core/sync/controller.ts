import { reactive, watch } from 'vue'
import { ACCOUNT_KEY, accountContext } from '../../db/accountContext'
import { database as db, databaseReady } from '../../db/database'
import { scoreRepository } from '../../db/scoreRepository'
import { accountRequest } from '../account/api'
import { siteAccount, refreshAccount } from '../account/controller'
import { AccountError } from '../errors'
import {
    integer,
    libraryVersion,
    uuid,
    validHistory,
    matchesOutcome,
    type Snapshot,
    type Outcome,
} from '../../../shared/history'
import { checkContext, withScoreLock, toRow } from './outbox'
import { align, choiceData, nextBatch, accept, type Choice } from './reconcile'

export const sync = reactive({ busy: false, choosing: false, error: '', lastSuccess: 0 })
const lock = 'groove-score-sync'
const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(lock + ':' + accountContext.userId) : undefined
let active: AbortController | undefined
let retryAt = 0,
    failures = 0,
    timer = 0
let prompted: { snapshot: Snapshot; local: string } | undefined
let incompatible = false
let inFlight: Promise<void> | undefined

function allowed(signal: AbortSignal) {
    signal.throwIfAborted()
    checkContext()
    if (document.hidden || !siteAccount.authenticated) throw new DOMException('paused', 'AbortError')
}
async function pull(signal: AbortSignal) {
    allowed(signal)
    const snapshot = await accountRequest<Snapshot>('sync/history', 'GET', undefined, true, signal)
    allowed(signal)
    if (snapshot.libraryVersion !== libraryVersion) throw new AccountError('client_update_required')
    if (
        !integer(snapshot.datasetEpoch) ||
        (snapshot.resetGuard !== 'empty' && !uuid(snapshot.resetGuard)) ||
        !Array.isArray(snapshot.rows) ||
        snapshot.count !== snapshot.rows.length ||
        !snapshot.rows.every((row) => validHistory(row, true)) ||
        new Set(snapshot.rows.map((row) => row.historyKey)).size !== snapshot.count
    )
        throw new AccountError('request_failed')
    return snapshot
}
type ResetGuard = Pick<Snapshot, 'datasetEpoch' | 'resetGuard'>
async function reset({ datasetEpoch, resetGuard }: ResetGuard, signal: AbortSignal) {
    allowed(signal)
    const result = await accountRequest<{ datasetEpoch: number }>(
        'history/reset',
        'POST',
        { datasetEpoch, resetGuard },
        true,
        signal,
    )
    if (result.datasetEpoch !== datasetEpoch + 1) throw new AccountError('request_failed')
    checkContext()
    return result.datasetEpoch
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
                snapshot.datasetEpoch !== prompted.snapshot.datasetEpoch ||
                snapshot.resetGuard !== prompted.snapshot.resetGuard
            ) {
                prompted = { snapshot, local }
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
        allowed(signal)
        const operations = items.map((item) => item.operation)
        const { results } = await accountRequest<{ results: (Outcome & { mutationId: string })[] }>(
            'sync/mutations',
            'POST',
            { libraryVersion, operations },
            true,
            signal,
        )
        allowed(signal)
        if (
            !Array.isArray(results) ||
            results.length !== items.length ||
            results.some((result, index) => !matchesOutcome(result, operations[index]))
        )
            throw new AccountError('request_failed')
        const failure = await accept(items, results)
        if (failure === 'epoch_changed') throw new AccountError('epoch_changed')
        if (failure && !['chart_exists', 'binding_changed', 'missing_history', 'duplicate_edited'].includes(failure))
            throw new AccountError(failure)
        if (failure) conflict = failure
        refresh ||= results.some((result) => result.status !== 'applied')
    }
    if (refresh) await align(await pull(signal))
    if (conflict) throw new AccountError(conflict)
    const lastSuccess = Date.now()
    await db.syncState.update('current', { lastSuccess })
    sync.lastSuccess = lastSuccess
    channel?.postMessage({ lastSuccess })
    retryAt = failures = 0
}

function exclusive<T>(work: () => Promise<T>, signal?: AbortSignal) {
    return navigator.locks ? navigator.locks.request(lock, { signal }, work) : work()
}
function schedule(delay = 450) {
    if (incompatible || document.hidden || !siteAccount.authenticated || sync.choosing) return
    clearTimeout(timer)
    timer = window.setTimeout(() => void synchronize(), Math.max(delay, retryAt - Date.now()))
}
export async function beforeRecognition() {
    if (!navigator.onLine || !siteAccount.authenticated) return
    if (inFlight) await inFlight
    else await synchronize()
}

export function synchronize(choice?: Choice) {
    if (inFlight) {
        schedule()
        return inFlight
    }
    inFlight = attemptSync(choice).finally(() => {
        inFlight = undefined
    })
    return inFlight
}

async function attemptSync(choice?: Choice) {
    if (incompatible || document.hidden || !siteAccount.authenticated || (sync.choosing && !choice)) return
    if (retryAt > Date.now()) {
        schedule()
        return
    }
    clearTimeout(timer)
    sync.busy = true
    sync.error = ''
    active = new AbortController()
    const { signal } = active
    try {
        await exclusive(() => run(signal, choice), signal)
    } catch (cause) {
        if (signal.aborted || document.hidden) return
        const code = cause instanceof AccountError ? cause.code : 'request_failed'
        sync.error = code
        if (code === 'client_update_required') {
            incompatible = true
            sync.choosing = false
        } else if (code === 'login_required' || code === 'account_changed') await refreshAccount()
        else if (
            ['network_error', 'request_failed', 'upstream_unavailable', 'rate_limited', 'epoch_changed'].includes(code)
        ) {
            retryAt = Math.max(
                cause instanceof AccountError ? cause.retryAt : 0,
                Date.now() + Math.min(120000, 1000 * 2 ** Math.min(failures++, 7)) * (1 + Math.random() / 4),
            )
            schedule()
        }
    } finally {
        active = undefined
        sync.busy = false
    }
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

export function startSync() {
    if (!accountContext.userId) return
    window.addEventListener('storage', (event) => {
        if (event.key === ACCOUNT_KEY) {
            try {
                checkContext()
            } catch {
                active?.abort()
            }
        }
    })
    watch(
        () => siteAccount.authenticated,
        (ok) => {
            if (ok) schedule(0)
            else active?.abort()
        },
        { immediate: true },
    )
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) active?.abort()
        else schedule(0)
    })
    window.addEventListener('pagehide', () => active?.abort())
    window.addEventListener('online', () => schedule(0))
    window.addEventListener('scores-written', () => {
        if (document.hidden) channel?.postMessage({ written: true })
        else schedule()
    })
    channel?.addEventListener('message', (event) => {
        if (event.data.written) schedule()
        if (event.data.lastSuccess) {
            sync.lastSuccess = event.data.lastSuccess
            if (sync.choosing) {
                sync.choosing = false
                schedule()
            }
        }
    })
}
