<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppHeader from './components/app/AppHeader.vue'
import AppNavigation from './components/app/AppNavigation.vue'
import AppNotification from './components/app/AppNotification.vue'
import B30ExportButton from './components/B30ExportButton.vue'
import ClearScoresDialog from './components/dialogs/ClearScoresDialog.vue'
import ExcelTransferDialog from './components/dialogs/ExcelTransferDialog.vue'
import OcrImportDialog from './components/dialogs/OcrImportDialog.vue'
import ScoreEditorDialog from './components/dialogs/ScoreEditorDialog.vue'
import SongDetailsDialog from './components/dialogs/SongDetailsDialog.vue'
import type { RatingGrain } from './components/RatingTrend.vue'
import { useScoreList } from './composables/useScoreList'
import {
    getModeB30,
    ratingModes,
    type RatingMode,
} from './core/rating/calculator'
import { createScoreFilters } from './core/score/filter'
import { MOBILE_MEDIA_QUERY } from './breakpoints'
import { navigation, type Page } from './navigation'
import B30Page from './pages/B30Page.vue'
import HomePage from './pages/HomePage.vue'
import ScoresPage from './pages/ScoresPage.vue'
import SettingsPage from './pages/SettingsPage.vue'
import type { AccountProfile } from './db/accountContext'
import type { RecognitionSource } from './db/models'
import { useRecognitionStore } from './stores/recognition'
const recognition = useRecognitionStore()
const account = shallowRef<{ user?: AccountProfile }>()
const SiteAccount = import.meta.env.VITE_SERVER === '1' ? defineAsyncComponent(() => import('./components/account/SiteAccount.vue')) : undefined
const SyncChoice = import.meta.env.VITE_SERVER === '1' ? defineAsyncComponent(() => import('./components/account/SyncChoice.vue')) : undefined
const AlbumSync = import.meta.env.VITE_SERVER === '1' ? defineAsyncComponent(() => import('./components/album/AlbumSync.vue')) : undefined
if (import.meta.env.VITE_SERVER === '1') void import('./core/account/controller').then(async module => {
    account.value = module.siteAccount
    await module.initializeAccount()
    const { startSync, sync } = await import('./core/sync/controller')
    watch(() => sync.error, code => {
        if (code === 'client_update_required') notify(t('siteAccount.errors.client_update_required'))
        if (code === 'chart_exists') notify(t('errors.chartExists'))
        if (code === 'binding_changed') notify(t('album.stale'))
    })
    startSync()
    const album = await import('./core/album/controller')
    album.initializeAlbum()
})
const { t } = useI18n()
const page = ref(pageFromHash())
const content = ref<HTMLElement>()
const pageInfo = computed(() => navigation.find((item) => item.id === page.value)!)
const sidebarCollapsed = ref(false)
const {
    scores,
    historyCount,
    error: databaseError,
    loading: databaseLoading,
    reload: reloadDatabase,
} = useScoreList()
const canWrite = computed(() => !databaseLoading.value && !databaseError.value)
const b30Mode = ref<RatingMode>('BASIC')
const ratingGrain = ref<RatingGrain>('day')
const modeRatings = computed(() =>
    ratingModes.map((mode) => getModeB30(scores.value, mode)),
)
const selectedRating = computed(
    () => modeRatings.value.find((summary) => summary.mode === b30Mode.value)!,
)
const scoreFilters = ref(createScoreFilters())
const showAllCharts = ref(false)
const b30Filters = ref(createScoreFilters())
const editor = ref<InstanceType<typeof ScoreEditorDialog>>()
const ocr = ref<InstanceType<typeof OcrImportDialog>>()
const songDetails = ref<InstanceType<typeof SongDetailsDialog>>()
const clearDialog = ref<InstanceType<typeof ClearScoresDialog>>()
const excel = ref<InstanceType<typeof ExcelTransferDialog>>()
const notification = ref<InstanceType<typeof AppNotification>>()
const albumSync = ref<{ open(): Promise<void> }>()
function notify(message: string, title?: string) {
    notification.value?.show(message, title)
}
function viewRecognition(source: RecognitionSource) {
    if (source === 'album') void albumSync.value?.open()
    else void ocr.value?.view()
}
function uploadFiles(files: File[]) {
    if (recognition.activeSource) {
        viewRecognition(recognition.activeSource)
        return
    }
    if (!canWrite.value) {
        notify(t('common.databaseNotReady'))
        return
    }
    const workbooks = files.filter((file) => /\.xlsx$/i.test(file.name))
    if (workbooks.length) {
        if (files.length !== 1) {
            notify(t('app.excelOneFile'), t('app.chooseFileTitle'))
            return
        }
        if (excel.value?.pending) {
            notify(t('app.excelBusy'), t('app.waitTitle'))
            return
        }
        void excel.value?.importFile(workbooks[0]!)
    } else ocr.value?.start(files)
}
function pageFromHash(): Page {
    const id = location.hash.slice(1)
    return navigation.some((item) => item.id === id) ? (id as Page) : 'home'
}
// 在原生弹窗接管焦点前记录本次触发位置，键盘操作使用焦点控件中心
let lastClick: { x: number; y: number; time: number } | undefined
function rememberClick(event: MouseEvent) {
    if (!event.isTrusted) return
    lastClick = event.detail ? { x: event.clientX, y: event.clientY, time: event.timeStamp } : undefined
}
function setDialogOrigin(event: Event) {
    const dialog = event.target
    if (!(dialog instanceof HTMLDialogElement) || dialog.open || dialog.classList.contains('song-morph')) return
    const click = lastClick
    lastClick = undefined
    const focus = document.activeElement
    const bounds = focus && focus !== document.body ? focus.getBoundingClientRect() : null
    const pointer = click && event.timeStamp - click.time < 500 ? click : undefined
    const x = pointer?.x ?? (bounds?.width ? bounds.x + bounds.width / 2 : innerWidth / 2)
    const y = pointer?.y ?? (bounds?.height ? bounds.y + bounds.height / 2 : innerHeight / 2)
    dialog.style.transformOrigin = `${100 * x / innerWidth}% ${100 * y / innerHeight}%`
}
async function navigateFromHash() {
    const target = pageFromHash()
    if (target === page.value) return
    page.value = target
    window.scrollTo({ top: 0, behavior: 'instant' })
    await nextTick()
    if (!content.value?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // 默认按顶层区块入场，只有显式标记的卡片组才拆开播放
    const mobile = window.matchMedia(MOBILE_MEDIA_QUERY).matches
    const blocks = Array.from(content.value.children)
        .filter(block => !(block instanceof HTMLDialogElement))
        .flatMap(block => block.hasAttribute('data-stagger') ? Array.from(block.children) : [block])
    blocks.forEach((block, index) => {
        const offset = index === 0 ? 6 : mobile ? 10 : 16
        block.animate(
            [
                { opacity: index === 0 ? 0.35 : 0, transform: `translateY(${offset}px)` },
                { opacity: 1, transform: 'translateY(0)' },
            ],
            {
                duration: mobile ? 230 : 280,
                delay: Math.min(index, 3) * (mobile ? 22 : 32),
                easing: 'cubic-bezier(.2, .8, .2, 1)',
                fill: 'backwards',
            },
        )
    })
}
onMounted(() => {
    window.addEventListener('hashchange', navigateFromHash)
    // 原生捕获只记录动画起点，避免 Vue 按时间戳跳过同一毫秒内绑定的按钮事件
    window.addEventListener('click', rememberClick, true)
})
onUnmounted(() => {
    window.removeEventListener('hashchange', navigateFromHash)
    window.removeEventListener('click', rememberClick, true)
})
</script>

<template>
    <div
        :class="['app-shell', { 'sidebar-collapsed': sidebarCollapsed }]"
        @beforetoggle.capture="setDialogOrigin"
    >
        <AppNavigation
            v-model:collapsed="sidebarCollapsed"
            :page="page"
            :count="scores.length"
        />
        <div class="workspace">
            <AppHeader :account="account?.user" />
            <main ref="content">
                <div class="page-heading between">
                    <div>
                        <div class="eyebrow">
                            {{
                                page === 'home'
                                    ? 'EVERY PLAY COUNTS'
                                    : page === 'b30'
                                      ? 'MY BEST PERFORMANCES'
                                      : page === 'scores'
                                        ? 'MY PERSONAL COLLECTION'
                                        : 'MAKE IT YOURS'
                            }}
                        </div>
                        <h1>
                            {{
                                page === 'home'
                                    ? t('app.homeTitle')
                                    : t(pageInfo.label)
                            }}
                        </h1>
                        <p>{{ t(pageInfo.intro) }}</p>
                    </div>
                    <button
                        v-if="page === 'scores'"
                        class="button primary"
                        @click="editor?.open()"
                    >
                        <Plus :size="17" /> {{ t('common.manualAdd') }}
                    </button>
                    <B30ExportButton
                        v-show="page === 'b30'"
                        :summary="selectedRating"
                        :ready="canWrite"
                        @notify="notify"
                    />
                    <div v-if="page === 'home'" class="demo-label">
                        FIND YOUR GROOVE <span>{{ t('app.homeTagline') }}</span>
                    </div>
                </div>
                <HomePage
                    v-if="page === 'home'"
                    :scores="scores"
                    :selected-rating="selectedRating"
                    v-model:mode="b30Mode"
                    @upload="uploadFiles"
                    :history-count="historyCount"
                    v-model:grain="ratingGrain"
                    @song="songDetails?.open($event)"
                    @view-last="ocr?.view()"
                    @view-task="viewRecognition"
                />
                <ScoresPage
                    v-if="page === 'scores'"
                    :scores="scores"
                    v-model:filters="scoreFilters"
                    v-model:show-all="showAllCharts"
                    @edit="editor?.open($event)"
                    @add="editor?.openChart($event)"
                    @song="songDetails?.open($event)"
                />
                <B30Page
                    v-if="page === 'b30'"
                    :mode-ratings="modeRatings"
                    :selected-rating="selectedRating"
                    v-model:mode="b30Mode"
                    v-model:filters="b30Filters"
                    @song="songDetails?.open($event)"
                />
                <SettingsPage
                    v-if="page === 'settings'"
                    :count="scores.length"
                    :history-count="historyCount"
                    :can-write="canWrite"
                    :excel-busy="excel?.pending ?? false"
                    @clear="clearDialog?.open()"
                    @import="excel?.start()"
                    @export="excel?.download(false)"
                    @template="excel?.download(true)"
                >
                    <template v-if="SiteAccount" #account>
                        <component :is="SiteAccount" @notify="notify" @view="albumSync?.open()" />
                    </template>
                </SettingsPage>
                <p v-if="databaseLoading" role="status">
                    {{ t('app.loading') }}
                </p>
                <div v-if="databaseError" class="panel error" role="alert">
                    {{ databaseError }}
                    <button class="button secondary" @click="reloadDatabase">
                        {{ t('common.retry') }}
                    </button>
                </div>
                <footer class="page-footer">
                    <span>
                        GROOVE ARCHIVE
                        <span class="footer-dot">·</span>
                        {{ t('app.footerTagline') }}
                    </span>
                </footer>
            </main>
        </div>
        <ScoreEditorDialog
            ref="editor"
            :can-write="canWrite"
            @notify="notify"
        />
        <OcrImportDialog
            ref="ocr"
            :active="page === 'home'"
            :can-write="canWrite"
            @notify="notify"
            @manual-add="editor?.open()"
        />
        <SongDetailsDialog
            ref="songDetails"
            :scores="scores"
            :can-write="canWrite"
            @notify="notify"
        />
        <component :is="SyncChoice" v-if="SyncChoice" />
        <ClearScoresDialog
            ref="clearDialog"
            :can-write="canWrite"
            :count="scores.length"
            :history-count="historyCount"
            @notify="notify"
        />
        <div id="toast-stack" class="toast-stack">
            <AppNotification ref="notification" />
        </div>
        <ExcelTransferDialog
            ref="excel"
            :can-write="canWrite"
            @notify="notify"
        />
        <component
            :is="AlbumSync"
            v-if="AlbumSync"
            ref="albumSync"
            @notify="notify"
            @manual-add="editor?.open()"
        />
    </div>
</template>
