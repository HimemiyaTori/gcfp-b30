import { AccountError } from '../errors'
import { requestJson } from '../request'

export async function accountRequest<T>(path: string, method = 'GET', body?: object | Blob, includeOwner = true, signal?: AbortSignal): Promise<T> {
    const work = () => requestJson<T>(path, method, body, signal, AccountError, includeOwner)
    // 登录、退出和会话续期共用跨标签页锁，避免晚到的旧响应覆盖新会话 Cookie
    if (navigator.locks && (path === 'account' || path.startsWith('auth/'))) return navigator.locks.request('groove-site-session', work)
    return work()
}
