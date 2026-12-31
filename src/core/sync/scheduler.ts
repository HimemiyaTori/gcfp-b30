import { reactive, watch } from 'vue'
import { ACCOUNT_KEY, accountContext } from '../../db/accountContext'
import { siteAccount, refreshAccount } from '../account/controller'
import { AccountError } from '../errors'
import { checkContext } from './outbox'
import type { Choice } from './reconcile'

export const sync = reactive({ busy: false, choosing: false, error: '', lastSuccess: 0 })
const lock = 'groove-score-sync'
const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(lock + ':' + accountContext.userId) : undefined
type SyncTask = (signal: AbortSignal, choice?: Choice) => Promise<number | undefined>
let run: SyncTask | undefined
let active: AbortController | undefined
let retryAt = 0,
    failures = 0,
    timer = 0
let incompatible = false
let inFlight: Promise<void> | undefined

export function exclusive<T>(work: () => Promise<T>, signal?: AbortSignal) {
    return navigator.locks ? navigator.locks.request(lock, { signal }, work) : work()
}
function schedule(delay = 450) {
    if (!navigator.onLine || incompatible || document.hidden || !siteAccount.authenticated || sync.choosing) return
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
    const task = run
    if (!task || incompatible || document.hidden || !siteAccount.authenticated || (sync.choosing && !choice)) return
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
        const completed = await exclusive(() => task(signal, choice), signal)
        if (completed) {
            sync.lastSuccess = completed
            channel?.postMessage({ lastSuccess: completed })
            retryAt = failures = 0
        }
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

export function startSync(task: SyncTask) {
    run = task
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
    window.addEventListener('offline', () => clearTimeout(timer))
    window.addEventListener('online', () => {
        // 只解除断网造成的退避，保留服务端限流和其他错误的重试期限
        if (sync.error === 'network_error') retryAt = failures = 0
        schedule(0)
    })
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
