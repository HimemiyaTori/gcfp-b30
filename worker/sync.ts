import { identifier, integer, libraryVersion, uuid, validHistory, type Mutation, type Outcome } from '../shared/history'
import type { AuthSession } from './auth'
import { ApiError, jsonBody, type Env } from './types'

const epoch = 'COALESCE((SELECT epoch FROM account_state WHERE user_id=?1),0)'
// 既有回执在本代内只追加，取最后一条的随机标识防止清空时误删并发提交
const resetGuard =
    "COALESCE((SELECT attempt FROM mutation_receipts WHERE user_id=?1 ORDER BY rowid DESC LIMIT 1),'empty')"
const active = 'EXISTS(SELECT 1 FROM session WHERE userId=?1 AND id=?2 AND expiresAt>?3)'

function validMutation(m: Mutation) {
    if (
        !uuid(m?.mutationId) ||
        !integer(m.datasetEpoch) ||
        !['append_history', 'edit_history', 'delete_history'].includes(m.action) ||
        (m.existing !== undefined && (m.existing !== true || m.action !== 'append_history')) ||
        !validHistory(m.row, m.existing || m.action === 'delete_history') ||
        (m.action === 'delete_history') !== (m.row.deletedAt !== undefined)
    )
        return false
    const media = m.media
    if (media === undefined) return m.action !== 'append_history' || m.row.source !== 'nso_ocr' || m.existing
    return (
        !!media &&
        m.action === 'append_history' &&
        m.row.source === 'nso_ocr' &&
        identifier(media.mediaId) &&
        identifier(media.accountId) &&
        integer(media.bindingGeneration) &&
        typeof media.contentHash === 'string' &&
        /^[a-f0-9]{64}$/.test(media.contentHash)
    )
}

async function commit(db: D1Database, owner: AuthSession, m: Mutation): Promise<Outcome> {
    if (!validMutation(m)) return { status: 'rejected', error: 'invalid_history' }
    const { row, media, mutationId } = m
    const user = owner.user.id
    const digest = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(m)))),
        (n) => n.toString(16).padStart(2, '0'),
    ).join('')
    const attempt = crypto.randomUUID()
    // 在同一事务内选定结果，只有本次新建且采用的回执能驱动写入，任一步异常均回滚
    const decide = db
        .prepare(
            `WITH
        current AS (SELECT payload FROM score_history WHERE user_id=?1 AND history_key=?4),
        latest AS (SELECT payload FROM score_history WHERE user_id=?1 AND chart_id=?5 AND deleted_at IS NULL
            ORDER BY imported_at DESC,history_key DESC LIMIT 1),
        duplicate AS (SELECT h.payload FROM album_items a JOIN score_history h USING(user_id,history_key)
            WHERE a.user_id=?1 AND a.nintendo_id=?6 AND (a.media_id=?7 OR a.content_hash=?8) LIMIT 1)
        INSERT INTO mutation_receipts(user_id,mutation_id,digest,attempt,result)
        SELECT ?1,?9,?10,?11,CASE
            WHEN ?6 IS NOT NULL AND NOT EXISTS(SELECT 1 FROM nintendo_bindings WHERE user_id=?1
                AND nintendo_account_id=?6 AND generation=?12 AND status='active')
                THEN json_object('status','rejected','error','binding_changed')
            WHEN EXISTS(SELECT 1 FROM duplicate)
                THEN json_object('status','duplicate_media','row',json((SELECT payload FROM duplicate)))
            WHEN EXISTS(SELECT 1 FROM current) AND (?13='append_history' OR
                json_extract((SELECT payload FROM current),'$.updatedAt') >= ?14)
                THEN json_object('status','superseded','row',json((SELECT payload FROM current)))
            WHEN ?13!='append_history' AND NOT EXISTS(SELECT 1 FROM current WHERE
                json_extract(payload,'$.chartId')=?5 AND json_extract(payload,'$.source')=json_extract(?15,'$.source')
                AND json_extract(payload,'$.importedAt')=json_extract(?15,'$.importedAt')
                AND json_extract(payload,'$.playedAt')=json_extract(?15,'$.playedAt'))
                THEN json_object('status','rejected','error','missing_history')
            WHEN ?13='append_history' AND ?16=0 AND EXISTS(SELECT 1 FROM latest)
                AND json_extract(?15,'$.source')='manual'
                THEN json_object('status','rejected','error','chart_exists')
            WHEN ?13='append_history' AND ?16=0 AND EXISTS(SELECT 1 FROM latest WHERE
                json_extract(payload,'$.score','$.fc','$.ap','$.maxChain')=json_extract(?15,'$.score','$.fc','$.ap','$.maxChain'))
                THEN json_object('status','superseded','row',json((SELECT payload FROM latest)))
            ELSE json_object('status','applied','row',json(?15)) END
        WHERE ${active} AND ${epoch}=?17
        ON CONFLICT(user_id,mutation_id) DO NOTHING`,
        )
        .bind(
            user,
            owner.session.id,
            Date.now(),
            row.historyKey,
            row.chartId,
            media?.accountId ?? null,
            media?.mediaId ?? null,
            media?.contentHash ?? null,
            mutationId,
            digest,
            attempt,
            media?.bindingGeneration ?? null,
            m.action,
            row.updatedAt,
            JSON.stringify(row),
            Number(!!m.existing),
            m.datasetEpoch,
        )
    const receipt = 'FROM mutation_receipts WHERE user_id=?1 AND mutation_id=?2 AND attempt=?3'
    const statements = [
        decide,
        db
            .prepare(
                `INSERT INTO score_history(user_id,history_key,payload)
            SELECT ?1,?4,json_extract(result,'$.row') ${receipt} AND json_extract(result,'$.status')='applied'
            ON CONFLICT(user_id,history_key) DO UPDATE SET payload=excluded.payload`,
            )
            .bind(user, mutationId, attempt, row.historyKey),
    ]
    if (media)
        statements.push(
            db
                .prepare(
                    `INSERT INTO album_items(user_id,nintendo_id,media_id,content_hash,history_key)
        SELECT ?1,?4,?5,?6,json_extract(result,'$.row.historyKey') ${receipt}
        AND json_extract(result,'$.status') IN ('applied','superseded')`,
                )
                .bind(user, mutationId, attempt, media.accountId, media.mediaId, media.contentHash),
        )
    statements.push(
        db
            .prepare(
                `SELECT digest,result FROM mutation_receipts WHERE user_id=?1 AND mutation_id=?4
        AND ${active} AND ${epoch}=?5`,
            )
            .bind(user, owner.session.id, Date.now(), mutationId, m.datasetEpoch),
    )
    const stored = (await db.batch<{ digest: string; result: string }>(statements)).at(-1)!.results[0]
    if (!stored) return { status: 'rejected', error: 'epoch_changed' }
    if (stored.digest !== digest) return { status: 'rejected', error: 'mutation_conflict' }
    return JSON.parse(stored.result)
}

export async function syncRoute(route: string, request: Request, env: Env, owner: AuthSession) {
    const db = env.DB,
        user = owner.user.id
    if (request.headers.get('X-App-Account-Id') !== user) throw new ApiError('account_changed', 409)
    if (route === 'GET /api/sync/history') {
        const [state, history] = await db.batch<{ epoch: number; payload: string; guard: string; total: number }>([
            db
                .prepare(
                    `SELECT ${epoch} AS epoch, ${resetGuard} AS guard, (SELECT COUNT(*) FROM score_history WHERE user_id=?1) AS total WHERE ${active}`,
                )
                .bind(user, owner.session.id, Date.now()),
            db.prepare('SELECT payload FROM score_history WHERE user_id=? ORDER BY history_key').bind(user),
        ])
        if (!state.results.length) throw new ApiError('login_required', 401)
        const rows = history.results.map((item) => JSON.parse(String(item.payload)))
        const { epoch: datasetEpoch, guard, total } = state.results[0]
        if (rows.length !== total) throw new ApiError('incomplete_history', 503)
        return { datasetEpoch, resetGuard: guard, libraryVersion, count: total, rows }
    }
    const body = await jsonBody(request)
    if (route === 'POST /api/sync/mutations') {
        if (body.libraryVersion !== libraryVersion) throw new ApiError('client_update_required', 426)
        if (!Array.isArray(body.operations) || !body.operations.length || body.operations.length > 5)
            throw new ApiError('invalid_request')
        const results = []
        for (const operation of body.operations)
            results.push({ mutationId: operation?.mutationId, ...(await commit(db, owner, operation)) })
        return { results }
    }
    if (route === 'POST /api/album/seen') {
        if (
            !Array.isArray(body.mediaIds) ||
            body.mediaIds.length > 100 ||
            !body.mediaIds.every(identifier) ||
            !identifier(body.bindingId)
        )
            throw new ApiError('invalid_request')
        const seen = await db
            .prepare(
                `SELECT a.media_id FROM nintendo_bindings b JOIN album_items a
            ON b.user_id=a.user_id AND b.nintendo_account_id=a.nintendo_id
            WHERE b.user_id=? AND b.status='active' AND b.binding_id=? AND a.media_id IN (SELECT value FROM json_each(?))`,
            )
            .bind(user, body.bindingId, JSON.stringify(body.mediaIds))
            .all<{ media_id: string }>()
        return { mediaIds: seen.results.map((item) => item.media_id) }
    }
    if (route === 'POST /api/history/reset') {
        if (!integer(body.datasetEpoch) || (body.resetGuard !== 'empty' && !uuid(body.resetGuard)))
            throw new ApiError('invalid_request')
        const result = await db.batch([
            db
                .prepare(
                    `INSERT INTO account_state(user_id,epoch) SELECT ?1,0 WHERE ${active}
                ON CONFLICT(user_id) DO NOTHING`,
                )
                .bind(user, owner.session.id, Date.now()),
            db
                .prepare(
                    `UPDATE account_state SET epoch=epoch+1 WHERE user_id=?1 AND ${active}
                AND epoch=?4 AND ${resetGuard}=?5
                AND EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='reset_account_history')
                RETURNING epoch`,
                )
                .bind(user, owner.session.id, Date.now(), body.datasetEpoch, body.resetGuard),
        ])
        if (!result[1].results.length) throw new ApiError('epoch_changed', 409)
        return { datasetEpoch: body.datasetEpoch + 1 }
    }
    throw new ApiError('not_found', 404)
}
