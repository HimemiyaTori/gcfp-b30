import assert from 'node:assert/strict'
import { createAccountServer } from './account-server.mjs'
import { libraryVersion } from '../shared/history.ts'

const app = await createAccountServer()
try {
    const a = app.device(),
        b = app.device()
    const user = await a.register('sync@example.test')
    assert.equal(
        (await b.api('/api/auth/sign-in/email', 'POST', { email: user.email, password: 'account-test-password' }))
            .status,
        200,
    )
    const headers = { 'X-App-Account-Id': user.id }
    const read = async (response) => {
        assert.equal(response.status, 200, await response.clone().text())
        return response.json()
    }
    const history = () => a.api('/api/sync/history', 'GET', undefined, headers).then(read)
    const post = (operations, device = a) =>
        device.api('/api/sync/mutations', 'POST', { libraryVersion, operations }, headers)
    const send = async (op, device) => (await read(await post([op], device))).results[0]
    const uuid = () => crypto.randomUUID()
    const now = Date.now()
    const row = {
        historyKey: uuid(),
        chartId: '1-basic-easy',
        songId: '1',
        score: 980000,
        fc: false,
        ap: false,
        maxChain: null,
        source: 'manual',
        importedAt: now,
        playedAt: now,
        updatedAt: now,
        batchId: uuid(),
    }
    const append = { mutationId: uuid(), datasetEpoch: 0, action: 'append_history', row }
    const second = { ...append, mutationId: uuid(), row: { ...row, historyKey: uuid() } }
    for (const version of ['', '2']) {
        const outdated = await a.api(
            '/api/sync/mutations',
            'POST',
            { libraryVersion, operations: [append] },
            { ...headers, 'X-App-Protocol-Version': version },
        )
        assert.equal(outdated.status, 426)
        assert.equal((await outdated.json()).error, 'client_update_required')
    }
    assert.equal((await a.api('/api/sync/history', 'GET', undefined, { 'X-App-Account-Id': 'other' })).status, 409)
    assert.equal((await post(Array(6).fill(append))).status, 400)
    assert.equal((await post([{ ...append, pad: 'x'.repeat(16384) }])).status, 400)
    assert.equal((await history()).count, 0)
    const first = await Promise.all([send(append), send(second, b)])
    assert.deepEqual(first.map((item) => item.status), ['applied', 'applied'])
    const original = async () => (await history()).rows.find(item => item.historyKey === row.historyKey)
    const edit = (offset, score) => ({
        ...append,
        mutationId: uuid(),
        action: 'edit_history',
        row: { ...append.row, score, updatedAt: now + offset },
    })
    await Promise.all([send(edit(2, 990000)), send(edit(1, 940000), b)])
    assert.equal((await send(edit(2, 950000))).status, 'superseded')
    assert.equal((await send(append)).row.score, 980000)
    assert.equal((await send({ ...append, row: { ...append.row, score: 1 } })).error, 'mutation_conflict')
    assert.equal((await original()).score, 990000)
    const del = edit(3, 990000)
    del.action = 'delete_history'
    del.row.deletedAt = now + 3
    assert.equal((await send(del)).status, 'applied')
    assert.equal((await original()).deletedAt, now + 3)
    assert.equal((await send(edit(4, 930000), b)).status, 'applied')
    const start = await read(await a.api('/api/nintendo/auth/start', 'POST', { consent: true }))
    const callback =
        'npf71b963c1b7b6d119://auth#state=' +
        new URL(start.url).searchParams.get('state') +
        '&session_token_code=test-code'
    const binding = await read(await a.api('/api/nintendo/auth/complete', 'POST', { callback }))
    const beforePhoto = await history()
    const photo = {
        ...append,
        mutationId: uuid(),
        row: { ...row, historyKey: uuid(), score: 970000, source: 'nso_ocr' },
        media: {
            accountId: binding.accountId,
            mediaId: 'test-photo',
            contentHash: 'a'.repeat(64),
            bindingGeneration: binding.generation,
        },
    }
    const seen = () =>
        b.api('/api/album/seen', 'POST', { bindingId: binding.bindingId, mediaIds: ['test-photo'] }, headers).then(read)
    // 模拟写入去重键失败，从公开接口确认整笔操作可重试
    await app.db
        .prepare("CREATE TRIGGER fail_photo BEFORE INSERT ON album_items BEGIN SELECT RAISE(ABORT,'simulated'); END")
        .run()
    assert.equal((await post([photo])).status, 502)
    assert.equal((await history()).count, 2)
    assert.deepEqual((await seen()).mediaIds, [])
    await app.db.prepare('DROP TRIGGER fail_photo').run()
    assert.equal((await send(photo)).status, 'applied')
    assert.equal(
        (await send({ ...photo, mutationId: uuid(), row: { ...photo.row, historyKey: uuid() } }, b)).status,
        'duplicate_media',
    )
    assert.deepEqual((await seen()).mediaIds, ['test-photo'])
    assert.equal((await history()).count, 3)
    await read(await a.api('/api/nintendo/binding', 'DELETE'))
    const stale = {
        ...photo,
        mutationId: uuid(),
        row: { ...photo.row, historyKey: uuid() },
        media: { ...photo.media, mediaId: 'old', contentHash: 'b'.repeat(64) },
    }
    assert.equal((await send(stale)).error, 'binding_changed')
    assert.equal((await history()).count, 3)
    const current = await history()
    const reset = (snapshot = current) =>
        a.api(
            '/api/history/reset',
            'POST',
            {
                datasetEpoch: snapshot.datasetEpoch,
                resetGuard: snapshot.resetGuard,
            },
            headers,
        )
    assert.equal((await reset(beforePhoto)).status, 409)
    assert.equal((await history()).count, 3)
    await app.db
        .prepare(
            "CREATE TRIGGER fail_reset BEFORE DELETE ON mutation_receipts BEGIN SELECT RAISE(ABORT,'simulated'); END",
        )
        .run()
    assert.equal((await reset()).status, 502)
    assert.deepEqual(await history(), current)
    await app.db.prepare('DROP TRIGGER fail_reset').run()
    assert.equal((await read(await reset())).datasetEpoch, 1)
    assert.equal((await reset()).status, 409)
    assert.equal((await send(photo)).error, 'epoch_changed')
    assert.deepEqual((await seen()).mediaIds, [])
    assert.equal((await history()).count, 0)
    await read(await a.api('/api/account', 'DELETE', { confirm: user.id }, headers))
    assert.equal((await b.api('/api/account')).status, 401)
    console.log('成绩同步 HTTP 验收通过')
} finally {
    await app.close()
}
