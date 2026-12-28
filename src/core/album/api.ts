import { AlbumError, DomainError } from '../errors'
import { apiHeaders, requestJson, retryAt } from '../request'
export interface Binding { generation?: number; status: 'active' | 'unbound'; configured: boolean; accountId?: string; bindingId?: string; nickname?: string; avatarUrl?: string; legacyAvailable?: boolean; nextAllowedAt?: number; lastCheckedAt?: number }
export interface AlbumMedia { mediaId: string; applicationId: string; capturedAt: number | null; contentLength: number; expiresAt: number; ticket: string }
export interface MediaResponse { accountId: string; bindingId: string; avatarUrl?: string; media: AlbumMedia[] }
export async function request<T>(path: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
    return requestJson<T>(path, method, body, signal, AlbumError)
}
export function credentialLock<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!navigator.locks) throw new DomainError('album.locksRequired')
    signal?.throwIfAborted()
    return navigator.locks.request('groove-nintendo-credentials', { signal }, work) as Promise<T>
}
export async function download(media: AlbumMedia, signal: AbortSignal) {
    let response: Response
    try {
        response = await fetch('/api/album/content', { method: 'POST', headers: apiHeaders({}), body: JSON.stringify({ ticket: media.ticket }), signal, cache: 'no-store' })
    } catch { signal.throwIfAborted(); throw new AlbumError('download_failed') }
    if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        const code = response.status === 429 ? 'rate_limited' : typeof data.error === 'string' ? data.error : response.status === 403 || response.status === 404 ? 'media_expired' : 'download_failed'
        throw new AlbumError(code, retryAt(response))
    }
    const max = 20 * 1024 * 1024
    const type = response.headers.get('content-type')?.split(';')[0] || ''
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) { await response.body?.cancel(); throw new AlbumError('invalid_image') }
    if (Number(response.headers.get('content-length')) > max) { await response.body?.cancel(); throw new AlbumError('too_large') }
    if (!response.body) throw new AlbumError('download_failed')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
        while (true) {
            signal.throwIfAborted()
            const result = await reader.read()
            if (result.done) break
            size += result.value.length
            if (size > max) throw new AlbumError('too_large')
            chunks.push(result.value)
        }
    } finally { await reader.cancel().catch(() => {}) }
    if (!size) throw new AlbumError('invalid_image')
    return new Blob(chunks, { type })
}
