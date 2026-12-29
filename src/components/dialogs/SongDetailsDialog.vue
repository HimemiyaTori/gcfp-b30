<script setup lang="ts">
import { ChevronDown, History, X } from 'lucide-vue-next'
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useScoreHistory } from '../../composables/useScoreHistory'
import { songLanguage } from '../../composables/useSettings'
import type { Chart } from '../../core/song/models'
import {
    formatLevel,
    formatSongPack,
    getSongArtist,
    getSongTitle,
    songService,
} from '../../core/song/songService'
import { songCategories } from '../../data/categories'
import type { ScoreRow } from '../../db/models'
import ScoreTable, { type SongSelection } from '../ScoreTable.vue'
import SongCover from '../SongCover.vue'
import { afterDialogExit, isBackdropClick } from '../common/motion'
import ScoreDeleteDialog from './ScoreDeleteDialog.vue'
const basicChartFields: { key: keyof Chart; special?: keyof Chart }[] = [
    { key: 'combo', special: 'special' },
    { key: 'note' },
    { key: 'circle' },
    { key: 'hold' },
    { key: 'arrow' },
    { key: 'square' },
]
const advancedChartFields: typeof basicChartFields = [
    ...basicChartFields,
    { key: 'advCircle' },
    { key: 'leftRightCircle' },
    { key: 'advHold' },
    { key: 'advArrow' },
    { key: 'leftRightArrow' },
]
const { t } = useI18n()
const props = defineProps<{ canWrite: boolean; scores: ScoreRow[] }>()
const emit = defineEmits<{ notify: [message: string, title?: string] }>()
const dialog = ref<HTMLDialogElement>(),
    deletion = ref<InstanceType<typeof ScoreDeleteDialog>>()
const songId = ref(''),
    mode = ref('BASIC'),
    active = ref(false),
    notesOpen = ref(false)
const { rows, sort, toggleSort, page, pagination, playCounts, error, loading, reload } =
    useScoreHistory({ songId, mode, pageSize: 30, enabled: active, cacheSong: true })
const song = computed(() => songService.getSong(songId.value))
const chartFields = computed(() =>
    mode.value.toUpperCase() === 'BASIC'
        ? basicChartFields
        : advancedChartFields,
)
const charts = computed(
    () =>
        song.value?.charts.filter(
            (chart) => chart.mode.toUpperCase() === mode.value,
        ) ?? [],
)
const best = computed(
    () =>
        new Map(
            props.scores
                .filter((row) => row.songId === songId.value)
                .map((row) => [row.chartId, row]),
        ),
)
const vocalName = computed(() =>
    (
        song.value?.vocal?.[songLanguage.value] ||
        song.value?.vocal?.ja ||
        ''
    ).trim(),
)
const packName = computed(() =>
    formatSongPack(song.value?.pack, songLanguage.value),
)
const updateName = computed(() => {
    const update = song.value?.updateAt
    if (!update) return ''
    return t(`song.updates.${update.kind}`, {
        number: update.number,
        date: update.date,
    })
})
let source: HTMLElement | undefined
function transition(opening: boolean, update: () => void) {
    const row = source
    const element = dialog.value
    if (!element) return
    if (
        !row?.getClientRects().length ||
        !document.startViewTransition ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
        element.classList.remove('song-morph')
        update()
        return
    }

    // 只标记触发的那一行，避免同一谱面的多条历史记录重名
    element.classList.add('song-morph')
    const from = opening ? row : element
    const to = opening ? element : row
    from.classList.add('song-transition')
    const motion = document.startViewTransition(async () => {
        from.classList.remove('song-transition')
        update()
        await nextTick()
        to.classList.add('song-transition')
    })
    // 快照就绪后释放标记，避免快速反向操作时误删下一次过渡的标记
    const cleanup = () => to.classList.remove('song-transition')
    void motion.ready.then(cleanup, cleanup)
}
function close() {
    transition(false, () => {
        dialog.value?.close()
        void afterDialogExit(dialog.value, () => { active.value = false })
        source = undefined
    })
}
function open(row: SongSelection) {
    if (dialog.value?.open) return
    source = row.source
    transition(true, () => {
        songId.value = row.songId
        mode.value = row.mode
        notesOpen.value = false
        active.value = true
        dialog.value?.showModal()
    })
}
defineExpose({ open })
</script>
<template>
    <dialog
        ref="dialog"
        class="editor-dialog song-dialog"
        aria-labelledby="song-details-title"
        @click.self="isBackdropClick($event) && close()"
        @cancel.prevent="close"
    >
        <template v-if="song && active">
            <div class="between">
                <h2 id="song-details-title">{{ t('song.title') }}</h2>
                <button
                    class="icon-button"
                    :aria-label="t('song.close')"
                    @click="close"
                >
                    <X :size="20" />
                </button>
            </div>
            <div class="song-identity">
                <SongCover :src="song.coverSourceUrl" :size="110" />
                <div>
                    <h3>{{ getSongTitle(song, songLanguage) }}</h3>
                    <p>{{ getSongArtist(song, songLanguage) }}</p>
                </div>
            </div>
            <dl class="song-metadata">
                <div v-if="vocalName">
                    <dt>{{ t('song.vocal') }}</dt>
                    <dd>{{ vocalName }}</dd>
                </div>
                <div>
                    <dt>{{ t('song.category') }}</dt>
                    <dd>
                        {{
                            songCategories.find(
                                (category) => category.id === song!.genre,
                            )?.[songLanguage] ||
                            song.genre ||
                            '--'
                        }}
                    </dd>
                </div>
                <div>
                    <dt>BPM</dt>
                    <dd>
                        {{ song.bpm || '--'
                        }}{{ song.bpmMax ? ` - ${song.bpmMax}` : '' }}
                    </dd>
                </div>
                <div v-if="packName">
                    <dt>{{ t('song.pack') }}</dt>
                    <dd>{{ packName }}</dd>
                </div>
                <div v-if="updateName">
                    <dt>{{ t('song.updateAt') }}</dt>
                    <dd>{{ updateName }}</dd>
                </div>
            </dl>
            <div class="chart-heading">
                <h3>{{ t('song.charts') }}</h3>
                <div
                    class="segmented language-slider chart-mode"
                    role="group"
                    :aria-label="t('song.mode')"
                >
                    <button
                        v-for="item in ['BASIC', 'ADVANCED']"
                        :key="item"
                        :class="{ selected: mode === item }"
                        :aria-pressed="mode === item"
                        @click="mode = item"
                    >
                        {{ item }}
                    </button>
                </div>
            </div>
            <div class="chart-details-grid">
                <article
                    v-for="chart in charts"
                    :key="chart.id"
                    class="chart-detail"
                    :class="chart.difficulty"
                >
                    <div class="chart-body">
                        <div class="chart-copy">
                            <div class="chart-level">
                                Lv. {{ formatLevel(chart.level) }}
                            </div>
                            <p
                                class="chart-score"
                                :class="{ 'is-empty': !best.get(chart.id) }"
                            >
                                {{
                                    best
                                        .get(chart.id)
                                        ?.score.toLocaleString('en-US') ?? '--'
                                }}
                            </p>
                            <span class="chart-caption">{{
                                t('song.best')
                            }}</span>
                            <div class="chart-metrics">
                                <div>
                                    <strong
                                        :class="{
                                            'is-empty': !best.get(chart.id),
                                        }"
                                        >{{
                                            best
                                                .get(chart.id)
                                                ?.rating.toFixed(2) ?? '--'
                                        }}</strong
                                    >
                                    <span>Rating</span>
                                </div>
                                <div>
                                    <strong
                                        :class="{
                                            'is-empty': !playCounts.get(
                                                chart.id,
                                            ),
                                        }"
                                        >{{
                                            playCounts.get(chart.id) ?? 0
                                        }}</strong
                                    >
                                    <span>{{ t('song.plays') }}</span>
                                </div>
                            </div>
                            <button
                                type="button"
                                class="chart-notes-toggle"
                                :aria-expanded="notesOpen"
                                @click="notesOpen = !notesOpen"
                            >
                                {{ t('song.notes') }}
                                <ChevronDown :size="14" />
                            </button>
                        </div>
                        <span class="chart-watermark" aria-hidden="true">{{
                            chart.difficulty.toUpperCase()
                        }}</span>
                    </div>
                    <div class="chart-notes" :aria-hidden="!notesOpen">
                        <div>
                            <dl>
                                <template v-for="field in chartFields" :key="field.key">
                                    <dt
                                        :class="{
                                            'is-empty':
                                                !chart[field.key] &&
                                                (!field.special ||
                                                    !chart[field.special]),
                                        }"
                                    >
                                        {{
                                            t(
                                                `song.fields.${field.key}${field.special ? 'WithSpecial' : ''}`,
                                            )
                                        }}
                                    </dt>
                                    <dd
                                        :class="{
                                            'is-empty': !chart[field.key],
                                        }"
                                    >
                                        {{ chart[field.key] ?? '--' }}
                                        <span
                                            v-if="
                                                field.special &&
                                                (chart[field.key] != null ||
                                                    chart[field.special] != null)
                                            "
                                            class="chart-special-count"
                                            :class="{
                                                'is-empty': !chart[field.special],
                                            }"
                                        >
                                            {{ ` (${chart[field.special] ?? '--'})` }}
                                        </span>
                                    </dd>
                                </template>
                            </dl>
                        </div>
                    </div>
                </article>
            </div>
            <section class="panel song-history">
                <div class="section-title between">
                    <div class="row gap-2">
                        <History :size="18" />
                        <h2>{{ t('song.history') }}</h2>
                    </div>
                    <span class="count-badge">{{
                        t(
                            'table.entries',
                            { count: pagination.total },
                            pagination.total,
                        )
                    }}</span>
                </div>
                <div class="history-table">
                    <ScoreTable
                        :items="rows"
                        :sort="sort"
                        :pagination="pagination"
                        :error="error"
                        :loading="loading"
                        hide-song-when-narrow
                        time-key="importedAt"
                        :empty-title="t('table.noHistory')"
                        empty-description=""
                        deletable
                        :can-write="canWrite"
                        @sort="toggleSort"
                        @page="page = $event"
                        @retry="reload"
                        @remove="deletion?.open($event)"
                        @song="open"
                    />
                </div>
            </section>
        </template>
    </dialog>
    <ScoreDeleteDialog
        ref="deletion"
        :can-write="canWrite"
        @notify="(message, title) => emit('notify', message, title)"
    />
</template>
<style scoped>
.song-dialog {
    width: min(1080px, calc(100vw - 32px));
    /* 按常规歌曲信息、折叠的物量和两行历史成绩预留高度 */
    height: min(834px, calc(100dvh - 32px));
    max-width: 1080px;
    scrollbar-gutter: stable;
    --scroll-thumb: color-mix(in srgb, var(--muted) 45%, transparent);
}
.song-dialog::-webkit-scrollbar {
    width: 10px;
}
.song-dialog::-webkit-scrollbar-track {
    margin-block: 10px;
}
.song-dialog::-webkit-scrollbar-thumb {
    background: var(--scroll-thumb);
    background-clip: padding-box;
    border: 2px solid transparent;
    border-radius: 10px;
}
.song-dialog::-webkit-scrollbar-thumb:hover {
    background-color: var(--muted);
}
@supports not selector(::-webkit-scrollbar) {
    .song-dialog {
        scrollbar-width: thin;
        scrollbar-color: var(--scroll-thumb) transparent;
    }
}
.song-history :deep(.empty) {
    min-height: 137px;
    padding-block: 12px;
    justify-content: center;
}
.song-history h2 {
    font-size: 15px;
    font-weight: 650;
}
.song-identity {
    display: flex;
    align-items: center;
    gap: 18px;
    margin: 22px 0 18px;
    min-width: 0;
}
.song-identity > div {
    min-width: 0;
}
.song-identity h3 {
    font-size: 24px;
    font-weight: 650;
    line-height: 1.35;
    overflow-wrap: anywhere;
}
.song-identity p {
    margin-top: 6px;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.4;
    overflow-wrap: anywhere;
}
.song-metadata {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 32px;
}
dt {
    color: var(--muted);
    font-size: 12px;
}
dd {
    margin: 4px 0;
}
.chart-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 26px 0 14px;
}
.chart-heading h3 {
    font-size: 15px;
    font-weight: 650;
}
.chart-mode {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
}
.chart-mode button {
    padding: 7px 14px;
    font-size: 12px;
    letter-spacing: 0.04em;
    transition: color 180ms ease;
}
.chart-details-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
    margin: 0 0 24px;
}
.chart-detail {
    position: relative;
    overflow: hidden;
    container-type: inline-size;
    border: 1px solid transparent;
    border-radius: 16px;
    padding: 16px 16px 14px;
    color: var(--text);
}
.chart-detail.easy {
    background: linear-gradient(155deg, #f8fbf3 0%, #eef6df 48%, #e4f0c6 100%);
    border-color: #d7e6b6;
}
.chart-detail.normal {
    background: linear-gradient(155deg, #f7fbff 0%, #e7f1fb 48%, #d8e7f7 100%);
    border-color: #c9dcf1;
}
.chart-detail.hard {
    background: linear-gradient(155deg, #fff8f7 0%, #fbeceb 48%, #f7deda 100%);
    border-color: #f0d0cb;
}
.chart-detail.master {
    background: linear-gradient(155deg, #fdf9fe 0%, #f6eaf9 48%, #eedff4 100%);
    border-color: #e5d0eb;
}
.chart-body {
    position: relative;
}
.chart-copy {
    position: relative;
    z-index: 1;
}
.chart-level {
    font-size: 13px;
    font-weight: 650;
    letter-spacing: 0.04em;
}
.chart-detail.easy .chart-level,
.chart-detail.easy .chart-watermark {
    color: #6f8f3d;
}
.chart-detail.normal .chart-level,
.chart-detail.normal .chart-watermark {
    color: #4f7eab;
}
.chart-detail.hard .chart-level,
.chart-detail.hard .chart-watermark {
    color: #c16f68;
}
.chart-detail.master .chart-level,
.chart-detail.master .chart-watermark {
    color: #9a62a8;
}
.chart-score {
    margin-top: 14px;
    font-size: 26px;
    font-weight: 650;
    letter-spacing: -0.04em;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
}
.chart-caption {
    display: block;
    margin-top: 4px;
    font-size: 11px;
    color: var(--muted);
}
.chart-metrics {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 16px;
}
.chart-metrics strong {
    display: block;
    font-size: 16px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
}
.chart-metrics span {
    display: block;
    margin-top: 3px;
    font-size: 11px;
    color: var(--muted);
}
.chart-notes-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-top: 14px;
    padding: 0;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
}
.chart-notes-toggle:hover {
    color: var(--accent);
}
.chart-notes-toggle svg {
    transition: transform 0.2s ease;
}
.chart-notes-toggle[aria-expanded='true'] svg {
    transform: rotate(180deg);
}
.chart-watermark {
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 0;
    max-width: 100%;
    font-size: 20px;
    font-weight: 700;
    font-style: italic;
    letter-spacing: 0.04em;
    line-height: 1;
    white-space: nowrap;
    opacity: 0.16;
    pointer-events: none;
    user-select: none;
}
@container (min-width: 180px) {
    .chart-watermark {
        font-size: 30px;
    }
}
.chart-notes {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition: grid-template-rows 280ms var(--motion-ease-out), opacity 180ms ease;
}
.chart-notes[aria-hidden='false'] {
    grid-template-rows: 1fr;
    opacity: 1;
}
.chart-notes > div {
    overflow: hidden;
}
.chart-detail dl {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 7px 12px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid color-mix(in srgb, currentColor 16%, transparent);
}
.chart-detail dt,
.chart-detail dd {
    font-size: 12px;
    line-height: 1.4;
}
.chart-detail dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--text);
}
.chart-special-count {
    color: var(--text);
}
.chart-detail .is-empty {
    color: color-mix(in srgb, var(--muted) 58%, transparent);
}
:global(.dark .song-dialog .chart-detail.easy) {
    background: linear-gradient(155deg, #1c3224 0%, #274433 52%, #345844 100%);
    border-color: #314434;
}
:global(.dark .song-dialog .chart-detail.normal) {
    background: linear-gradient(155deg, #1a2c44 0%, #243c5c 52%, #305078 100%);
    border-color: #2c3d56;
}
:global(.dark .song-dialog .chart-detail.hard) {
    background: linear-gradient(155deg, #3a2426 0%, #4e3032 52%, #644044 100%);
    border-color: #4a3332;
}
:global(.dark .song-dialog .chart-detail.master) {
    background: linear-gradient(155deg, #2c2238 0%, #3e304e 52%, #524066 100%);
    border-color: #433650;
}
:global(.dark .song-dialog .chart-detail.easy .chart-level),
:global(.dark .song-dialog .chart-detail.easy .chart-watermark) {
    color: #d7f0b4;
}
:global(.dark .song-dialog .chart-detail.normal .chart-level),
:global(.dark .song-dialog .chart-detail.normal .chart-watermark) {
    color: #d4ebff;
}
:global(.dark .song-dialog .chart-detail.hard .chart-level),
:global(.dark .song-dialog .chart-detail.hard .chart-watermark) {
    color: #ffd8d4;
}
:global(.dark .song-dialog .chart-detail.master .chart-level),
:global(.dark .song-dialog .chart-detail.master .chart-watermark) {
    color: #f0d8f8;
}
@media (--mobile) {
    .chart-mode button {
        padding-inline: 8px;
    }
    .song-history h2 {
        font-size: 14px;
    }
    .song-identity h3 {
        font-size: 20px;
    }
    .chart-heading {
        align-items: flex-start;
    }
    .chart-score {
        font-size: 22px;
    }
    .chart-details-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
@media (prefers-reduced-motion: reduce) {
    .chart-notes-toggle svg {
        transition: none;
    }
}
</style>
