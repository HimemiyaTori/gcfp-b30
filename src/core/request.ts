import { accountContext } from '../db/accountContext'
import { AccountError, AlbumError } from './errors'

export function apiHeaders(body?: object, includeOwner = true) {
    const headers: Record<string, string> = { 'X-App-Protocol-Version': '1' }
    if (includeOwner && accountContext.userId) headers['X-App-Account-Id'] = accountContext.userId
    if (body) headers['Content-Type'] = body instanceof Blob ? body.type : 'application/json'
    return headers
}

export function retryAt(response: Response) {
    return Date.now() + Math.max(0, Number(response.headers.get('retry-after')) || 0) * 1000
}

export async function requestJson<T>(
    path: string, method: string, body: object | undefined, signal: AbortSignal | undefined,
    Failure: typeof AlbumError | typeof AccountError, includeOwner = true,
): Promise<T> {
    const timeout = AbortSignal.timeout(Failure === AlbumError ? 120000 : 30000)
    try {
        const response = await fetch('/api/' + path, {
            method, credentials: 'same-origin', cache: 'no-store', headers: apiHeaders(body, includeOwner),
            body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        })
        if (!response.ok) {
            const { error } = await response.json().catch(() => ({}))
            const code = Failure === AccountError && signal && response.status >= 500
                ? 'upstream_unavailable'
                : typeof error === 'string' && /^[a-z_0-9]+$/.test(error) ? error : 'request_failed'
            throw new Failure(code, retryAt(response))
        }
        const result = await response.json()
        signal?.throwIfAborted()
        return result as T
    } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof Failure) throw error
        throw new Failure('network_error')
    }
}
