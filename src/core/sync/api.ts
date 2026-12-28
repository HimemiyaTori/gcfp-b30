import { siteAccount } from '../account/controller'
import { checkContext } from './outbox'
import { accountRequest } from '../account/api'
import { AccountError } from '../errors'
import {
    integer,
    libraryVersion,
    uuid,
    validHistory,
    matchesOutcome,
    type Snapshot,
    type Outcome,
    type Mutation,
} from '../../../shared/history'

export function allowed(signal: AbortSignal) {
    signal.throwIfAborted()
    checkContext()
    if (document.hidden || !siteAccount.authenticated) throw new DOMException('paused', 'AbortError')
}
export async function pull(signal: AbortSignal) {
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
export async function reset({ datasetEpoch, resetGuard }: ResetGuard, signal: AbortSignal) {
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

export async function submit(operations: Mutation[], signal: AbortSignal) {
    allowed(signal)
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
        results.length !== operations.length ||
        results.some((result, index) => !matchesOutcome(result, operations[index]))
    )
        throw new AccountError('request_failed')
    return results
}
