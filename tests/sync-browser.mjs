import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createAccountServer } from './account-server.mjs'

const app = await createAccountServer({ assets: true })
const browser = await chromium.launch({ channel: process.env.OCR_BROWSER || 'msedge', headless: true })
const email = 'history@example.test'
const other = 'other@example.test'
const button = (page, name) => page.getByRole('button', { name, exact: true })
const go = (page, hash) => page.goto(app.origin + '/#' + hash)
async function device() {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 960 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (err) => console.error(err.message))
    return page
}
// 在真实浏览器里准备升级前的本地库，随后从界面核对旧成绩及跨设备同步
async function legacyDevice() {
    const page = await device()
    await page.clock.install()
    await page.route('**/legacy.html', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>旧版</title>' }),
    )
    await page.goto(app.origin + '/legacy.html')
    await page.addScriptTag({ path: 'node_modules/dexie/dist/dexie.min.js' })
    await page.evaluate(async () => {
        const db = new Dexie('groove-archive-fp-history')
        db.version(6).stores({
            scores: '++id,&[songId+chartId],songId,chartId,score,rating,updatedAt',
            metadata: '&key',
            scoreHistory:
                '++id,songId,chartId,source,importedAt,playedAt,[songId+playedAt],[chartId+importedAt],[chartId+playedAt]',
            ratingSnapshots: '++id,&day',
            albumItems: '[accountId+mediaId],accountId,[accountId+contentHash],stage,[accountId+datasetEpoch+stage]',
            albumState: '&key',
            chartProtections: '&chartId',
            recognitionRuns: '&key',
        })
        const now = Date.now()
        await db.scoreHistory.add({
            songId: '1',
            chartId: '1-advanced-master',
            score: 910000,
            source: 'manual',
            importedAt: now,
            playedAt: now,
            updatedAt: now,
            batchId: 'old-history',
            rating: 0,
        })
        db.close()
    })
    return page
}
async function login(page, address = email, choice) {
    await go(page, 'settings')
    await button(page, '登录 / 注册').click()
    const dialog = page.locator('.account-auth-dialog[open]')
    await dialog.getByLabel('邮箱', { exact: true }).fill(address)
    await dialog.getByLabel('密码', { exact: true }).fill('account-test-password')
    await button(dialog, '登录').last().click()
    if (choice) await button(page, choice).click()
    if (choice && choice !== '合并') {
        const warning = page.getByRole('dialog').getByRole('alert')
        await warning.filter({ hasText: /永久/ }).waitFor()
        await page.getByRole('dialog').screenshot({ path: '.preview/sync-' + page.viewportSize().width + '.png', animations: 'disabled' })
        const other = choice === '保留本地' ? '保留云端' : '保留本地'
        await button(page, other).click()
        await warning.filter({ hasText: other }).waitFor()
        await button(page, choice).click()
        await warning.filter({ hasText: choice }).waitFor()
        await button(page, choice).click()
    }
    await page.getByText(/上次同步/).waitFor()
}
async function logout(page) {
    await go(page, 'settings')
    await button(page, '退出登录').click()
    await button(page.getByRole('dialog', { name: '退出登录' }), '退出登录').click()
    await button(page, '登录 / 注册').waitFor()
}
async function save(page, score, edit = false, chain) {
    await go(page, 'scores')
    await button(page, edit ? '编辑成绩' : '手动新增')
        .first()
        .click()
    const dialog = page.locator('dialog[open]')
    await dialog.getByLabel('Score', { exact: true }).fill(String(score))
    if (chain != null) await dialog.getByLabel('Max Chain（可选）', { exact: true }).fill(String(chain))
    await button(dialog, '保存成绩').click()
    await dialog.waitFor({ state: 'hidden' })
}
async function expectScore(page, score) {
    await go(page, 'scores')
    await button(page, '编辑成绩').first().click()
    const field = page.locator('dialog[open]').getByLabel('Score', { exact: true })
    assert.equal(await field.inputValue(), String(score))
    await page.keyboard.press('Escape')
}
async function sync(page) {
    await go(page, 'settings')
    const complete = page.waitForResponse((res) => res.url().endsWith('/api/sync/history') && res.ok())
    await button(page, '立即同步').click()
    await complete
    await page.getByText(/上次同步/).waitFor()
}
try {
    await app.device().register(email)
    await app.device().register(other)
    const a = await legacyDevice(),
        b = await device()
    await expectScore(a, 910000)
    await login(a)
    await login(b)
    await expectScore(b, 910000)
    // 补录连击数后，另一台设备能看到新值，成绩时间保持不变
    await go(b, 'home')
    const played = b.locator('.history-table .score-table time')
    const scoreTime = await played.getAttribute('datetime')
    await save(a, 910000, true, 120)
    await sync(a)
    await sync(b)
    await go(b, 'home')
    await b.locator('.history-table .score-table').getByText(/Max Chain 120/).waitFor()
    assert.equal(await played.getAttribute('datetime'), scoreTime)
    // 不完整的快照不能覆盖本机成绩
    await b.route('**/api/sync/history', async (route) => {
        const original = await route.fetch()
        await route.fulfill({ json: { ...(await original.json()), rows: [] } })
    })
    await go(b, 'settings')
    await button(b, '立即同步').click()
    await b
        .getByRole('alert')
        .filter({ hasText: /未能完成同步/ })
        .waitFor()
    await expectScore(b, 910000)
    await b.unroute('**/api/sync/history')
    await b.context().setOffline(true)
    await save(b, 970000, true)
    await expectScore(b, 970000)
    await b.context().setOffline(false)
    await sync(b)
    await sync(a)
    await expectScore(a, 970000)
    await logout(a)
    await save(a, 990000, true)
    await login(a)
    await sync(b)
    await expectScore(b, 990000)
    // 隔天切换账号，再切回时应能看到原账号第一天的趋势
    await go(a, 'home')
    const trend = a.locator('.rating-trend')
    const firstDay = await trend.locator('.trend-value').innerText()
    await logout(a)
    await save(a, 999999, true)
    await a.clock.setSystemTime(new Date(Date.now() + 86400000))
    await login(a, other)
    await go(a, 'scores')
    await a.locator('.table-scroll').first().waitFor()
    assert.equal(await button(a, '编辑成绩').count(), 0)
    await go(a, 'home')
    await a.getByRole('heading', { name: '录入新成绩', exact: true }).waitFor()
    assert.equal(await trend.count(), 0)
    await save(a, 880000)
    await sync(a)
    await go(a, 'home')
    await trend.getByRole('img').click({ position: { x: 1, y: 1 } })
    const secondDay = await trend.locator('.trend-value').innerText()
    assert.notEqual(secondDay.split(' · ')[0], firstDay.split(' · ')[0])
    await logout(a)
    await login(a)
    await go(a, 'home')
    await trend.getByRole('img').click({ position: { x: 1, y: 1 } })
    assert.equal(await trend.locator('.trend-value').innerText(), firstDay)
    await expectScore(a, 990000)
    await a.clock.setSystemTime(new Date())
    const c = await device()
    await save(c, 980000)
    await login(c, email, '合并')
    await sync(b)
    await expectScore(b, 990000)
    await button(b, '歌曲信息').first().click()
    const best = b.getByRole('dialog', { name: '歌曲信息' }).locator('tbody tr').filter({ hasText: '990,000' })
    await button(best, '删除历史成绩').click()
    await button(b, '确认删除').click()
    await button(b, '关闭歌曲信息').click()
    await sync(b)
    await sync(a)
    await expectScore(a, 980000)
    const d = await device()
    await save(d, 950000)
    await d.setViewportSize({ width: 320, height: 800 })
    await login(d, email, '保留云端')
    await d.setViewportSize({ width: 1280, height: 960 })
    await expectScore(d, 980000)
    const e = await device()
    await save(e, 960000)
    await login(e, email, '保留本地')
    await sync(b)
    await expectScore(b, 960000)
    await go(b, 'settings')
    await button(b, '清空云端成绩').click()
    await button(b, '确认清空全部成绩').click()
    await b.getByText('已清空云端和本机成绩。').waitFor()
    await sync(a)
    await go(a, 'scores')
    await a.locator('.table-scroll').first().waitFor()
    assert.equal(await button(a, '编辑成绩').count(), 0)

    // 两台设备离线新增同一谱面，后到的高分必须在本机可见且不能覆盖云端
    await a.context().setOffline(true)
    await save(a, 999000)
    await save(b, 920000)
    await sync(b)
    await a.context().setOffline(false)
    await a.getByText('仅本机', { exact: true }).first().waitFor()
    await a.reload()
    await expectScore(a, 999000)
    await sync(b)
    await expectScore(b, 920000)

    // 用户打开清空弹窗后，另一设备改分，原确认必须失效
    await go(a, 'settings')
    await a.getByText(/有 1 条成绩因冲突/).waitFor()
    const preview = a.waitForResponse((res) => res.url().endsWith('/api/sync/history') && res.ok())
    await button(a, '清空云端成绩').click()
    await preview
    await save(b, 930000, true)
    await sync(b)
    await button(a, '确认清空全部成绩').click()
    await a.getByRole('dialog').getByRole('alert').waitFor()
    await button(a.getByRole('dialog'), '取消').click()
    await expectScore(a, 999000)
    await sync(b)
    await expectScore(b, 930000)

    // 云端已提交但回执丢失，另一台设备清空后不能自动复活旧成绩
    await go(b, 'settings')
    await button(b, '清空云端成绩').click()
    await button(b, '确认清空全部成绩').click()
    await b.getByText('已清空云端和本机成绩。').waitFor()
    await sync(c)
    let delivered
    const sent = new Promise((resolve) => {
        delivered = resolve
    })
    await c.route('**/api/sync/mutations', async (route) => {
        const response = await route.fetch()
        if (response.ok()) delivered()
        await route.abort()
    })
    await save(c, 945000)
    await Promise.race([
        sent,
        c.waitForTimeout(12000).then(() => {
            throw new Error('上传未完成')
        }),
    ])
    await c.context().setOffline(true)
    await sync(b)
    await expectScore(b, 945000)
    await go(b, 'settings')
    await button(b, '清空云端成绩').click()
    await button(b, '确认清空全部成绩').click()
    await b.getByText('已清空云端和本机成绩。').waitFor()
    await c.unroute('**/api/sync/mutations')
    await c.context().setOffline(false)
    await c.getByText('仅本机', { exact: true }).first().waitFor()
    await expectScore(c, 945000)
    await sync(b)
    await go(b, 'scores')
    await b.locator('.table-scroll').first().waitFor()
    assert.equal(await button(b, '编辑成绩').count(), 0)
    console.log('旧库迁移、双设备离线编辑、退出、换号、合并、清空并发保护和回执丢失验收通过')
} finally {
    await browser.close()
    await app.close()
}
