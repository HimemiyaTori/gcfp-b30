<script setup lang="ts">
import { isSettled } from '../../core/ocr/models'
import { Check, CircleAlert, Gamepad2, History, Info, LoaderCircle, RefreshCw } from 'lucide-vue-next'
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AnimatedProgress from '../common/AnimatedProgress.vue'
import AccountAvatar from '../common/AccountAvatar.vue'
import NintendoBindDialog from './NintendoBindDialog.vue'
import { album, migrateBinding, retryFailed, scan, unbind } from '../../core/album/controller'
import { useRecognitionSummary } from '../../db/recognitionRepository'
import { errorMessage } from '../../i18n'
import { useRecognitionStore } from '../../stores/recognition'
import { formatDisplayDateTime } from '../../core/dateTime'
const task = useRecognitionStore().tasks.album
defineProps<{ embedded?: boolean }>()
const emit = defineEmits<{ notify: [message: string, title?: string]; view: [] }>()
const { t, locale } = useI18n()
const bindDialog = ref<InstanceType<typeof NintendoBindDialog>>()
const unbindDialog = ref<HTMLDialogElement>()
const unbinding = ref(false)
const migrating = ref(false), migrationConsent = ref(false), migrationError = ref('')
const unbindError = ref('')
const now = ref(Date.now())
const features = ['auto', 'local', 'private'] as const
const bound = computed(() => !!album.state.accountId)
const name = computed(() => album.state.nickname || t('account.nintendo'))
const initial = computed(() => Array.from(name.value)[0]?.toUpperCase() ?? 'N')
const cooldown = computed(() => Math.max(0, Math.ceil((album.state.nextAllowedAt - now.value) / 1000)))
const done = computed(() => task.jobs.filter(isSettled).length)
const lastRun = useRecognitionSummary('album')
const failures = computed(() => album.retryableItems)
const format = (time?: number | null) =>
    time ? formatDisplayDateTime(time, locale.value, { dateStyle: 'medium', timeStyle: 'short' }) : t('account.never')
let ticker: ReturnType<typeof setInterval> | undefined
watch(
    () => album.state.nextAllowedAt,
    (next) => {
        clearInterval(ticker)
        now.value = Date.now()
        if (next <= now.value) return
        ticker = setInterval(() => {
            now.value = Date.now()
            if (now.value >= next) clearInterval(ticker)
        }, 1000)
    },
    { immediate: true },
)
onUnmounted(() => clearInterval(ticker))
function openUnbind() {
    unbindError.value = ''
    unbindDialog.value?.showModal()
}
async function confirmUnbind() {
    unbinding.value = true
    unbindError.value = ''
    try {
        await unbind()
        unbindDialog.value?.close()
        emit('notify', t('account.unbound'))
    } catch (cause) {
        unbindError.value = errorMessage(cause)
    } finally {
        unbinding.value = false
    }
}
async function migrate() {
    migrating.value = true; migrationError.value = ''
    try { await migrateBinding(); void scan(true) } catch (error) { migrationError.value = errorMessage(error) }
    finally { migrating.value = false }
}
</script>

<template>
    <section class="account-panel" :class="embedded ? 'account-embedded' : 'panel settings-panel'">
        <div class="section-title between">
            <h2>{{ t('account.nintendo') }}</h2>
            <span class="micro-label">NINTENDO ACCOUNT</span>
        </div>
        <div v-if="album.legacyAvailable" class="legacy-migration">
            <p>{{ t('siteAccount.migrationDescription') }}</p>
            <label><input v-model="migrationConsent" type="checkbox" />{{ t('siteAccount.migrationConsent') }}</label>
            <button class="button secondary" :disabled="!migrationConsent || migrating" @click="migrate">{{ t('siteAccount.migrate') }}</button>
            <p v-if="migrationError" class="error" role="alert">{{ migrationError }}</p>
        </div>
        <div v-if="!bound" class="account-intro">
            <span class="account-mark" aria-hidden="true"><Gamepad2 :size="26" /></span>
            <div class="account-copy">
                <h3>{{ t('account.nintendo') }}</h3>
                <p>{{ t('account.unboundDescription') }}</p>
                <ul class="account-features">
                    <li v-for="feature in features" :key="feature">
                        <Check :size="13" />{{ t(`account.features.${feature}`) }}
                    </li>
                </ul>
            </div>
            <button class="button primary" @click="bindDialog?.open()">{{ t('account.bind') }}</button>
        </div>
        <template v-else>
            <div class="account-intro">
                <AccountAvatar class="account-avatar" :src="album.state.avatarUrl" :fallback="initial" />
                <div class="account-copy">
                    <h3 class="row gap-2">
                        <span class="account-name">{{ name }}</span>
                        <span class="account-status"><span></span>{{ t('account.bound') }}</span>
                    </h3>
                    <p>{{ t('account.boundDescription') }}</p>
                </div>
                <div class="account-actions">
                    <button class="button secondary" :class="{ desktopOnly: $slots.footer }" :disabled="task.busy" @click="bindDialog?.open(true)">{{ t('siteAccount.reauthorize') }}</button>
                    <button
                        class="button primary"
                        :disabled="task.busy || cooldown > 0 || album.configured === false"
                        @click="scan(true)"
                    >
                        <LoaderCircle v-if="task.busy" class="spin" :size="15" /><RefreshCw v-else :size="15" />
                        {{
                            task.busy
                                ? t('account.updating')
                                : cooldown
                                  ? t('account.cooldown', { seconds: cooldown })
                                  : t('account.update')
                        }}
                    </button>
                    <button class="button secondary danger-button" @click="openUnbind">
                        {{ t('account.unbind') }}
                    </button>
                </div>
            </div>
            <dl class="account-stats">
                <div>
                    <dt>{{ t('account.stats.media') }}</dt>
                    <dd>{{ album.state.mediaCount ?? '—' }}</dd>
                </div>
                <div>
                    <dt>{{ t('account.stats.imported') }}</dt>
                    <dd>{{ album.importedCount }}</dd>
                </div>
                <div>
                    <dt>{{ t('account.stats.lastUpdate') }}</dt>
                    <dd class="account-time">{{ format(album.state.lastCheckedAt) }}</dd>
                </div>
            </dl>
            <div v-if="task.busy" class="account-progress" role="status">
                <div class="between">
                    <span class="row gap-2">
                        <LoaderCircle class="spin" :size="15" />
                        {{ task.phase === 'importing' ? t('sync.banner.importing') : t('sync.banner.checking') }}
                    </span>
                    <span v-if="task.phase === 'importing'" class="row gap-3">
                        <span class="muted">{{ t('ocr.progress', { done, total: task.jobs.length }) }}</span>
                        <button type="button" class="text-link" @click="emit('view')">{{ t('sync.banner.view') }}</button>
                    </span>
                </div>
                <AnimatedProgress v-if="task.phase === 'importing'" :value="done" :max="task.jobs.length" />
            </div>
            <div v-else-if="lastRun || failures.length" class="account-progress account-last">
                <div v-if="lastRun" class="between">
                    <span class="row gap-2">
                        <History :size="15" />
                        {{ t('account.lastRun', { time: format(lastRun.finishedAt), count: lastRun.total }, lastRun.total) }}
                    </span>
                    <button type="button" class="text-link" @click="emit('view')">{{ t('sync.banner.view') }}</button>
                </div>
                <div v-if="failures.length" class="between account-retry">
                    <span class="row gap-2">
                        <CircleAlert :size="15" />
                        {{ t('account.failures', { count: failures.length }, failures.length) }}
                    </span>
                    <button type="button" class="text-link" :disabled="cooldown > 0" @click="retryFailed()">
                        {{ t('account.retry') }}
                    </button>
                </div>
            </div>
        </template>
        <p v-if="album.error" class="error account-alert" role="alert"><CircleAlert :size="15" />{{ album.error }}</p>
        <p v-if="bound && album.configured === false" class="warning account-alert">{{ t('account.notConfigured') }}</p>
        <p v-if="bound" class="account-note"><Info :size="14" />{{ t('account.note') }}</p>
    </section>
    <div v-if="$slots.footer" class="setting-row">
        <button v-if="bound" class="button secondary mobile-reauthorize" :disabled="task.busy" @click="bindDialog?.open(true)">{{ t('siteAccount.reauthorize') }}</button>
        <slot name="footer" />
    </div>
    <NintendoBindDialog ref="bindDialog" @bound="scan(true)" />
    <dialog
        ref="unbindDialog"
        class="editor-dialog"
        aria-labelledby="unbind-title"
        @cancel="unbinding && $event.preventDefault()"
    >
        <h2 id="unbind-title">{{ t('account.unbindTitle') }}</h2>
        <p class="muted">{{ t('account.unbindDescription') }}</p>
        <p v-if="unbindError" class="error" role="alert">{{ unbindError }}</p>
        <div class="dialog-actions">
            <button class="button secondary" :disabled="unbinding" @click="unbindDialog?.close()">
                {{ t('common.cancel') }}
            </button>
            <button class="button primary danger-button" :disabled="unbinding" @click="confirmUnbind">
                {{ unbinding ? t('account.unbindPending') : t('account.unbindConfirm') }}
            </button>
        </div>
    </dialog>
</template>

<style scoped>
.account-embedded { border-top: 1px solid var(--line); }
.account-embedded .section-title { border-bottom: 0; padding-bottom: 0; }
.legacy-migration { display: grid; gap: 12px; margin: 20px 26px; padding: 16px; border: 1px solid var(--line); border-radius: 10px; font-size: 13px; line-height: 1.8; }
.legacy-migration label { display: flex; align-items: flex-start; gap: 8px; }
.legacy-migration input { margin-top: 5px; }
.legacy-migration .button { justify-self: start; }
.account-intro {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 26px;
}
.account-mark,
.account-avatar {
    width: 54px;
    height: 54px;
    display: grid;
    place-items: center;
    flex-shrink: 0;
}
.account-mark {
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--soft-gradient);
    color: var(--accent);
}
.account-avatar {
    border-radius: 50%;
    background: var(--brand-gradient);
    box-shadow: 0 4px 14px #679aeb33;
    color: #172039;
    font-size: 22px;
    font-weight: 700;
}
.account-copy {
    flex: 1;
    min-width: 0;
}
.account-copy h3 {
    flex-wrap: wrap;
    font-size: 15px;
    font-weight: 650;
}
.account-name {
    overflow-wrap: anywhere;
}
.account-copy p {
    margin-top: 6px;
    font-size: 12px;
    line-height: 1.8;
    color: var(--muted);
}
.account-status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    border-radius: 20px;
    background: color-mix(in srgb, #2fbf71 14%, var(--panel));
    color: #1f8a53;
    font-size: 11px;
    font-weight: 500;
}
:global(.dark) .account-status {
    color: #6ad9a0;
}
.account-status span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
}
.account-features {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    list-style: none;
    padding: 0;
    margin: 12px 0 0;
    font-size: 12px;
}
.account-features li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
.account-features svg {
    color: var(--accent);
}
.account-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px;
    flex-shrink: 0;
}
.account-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin: 0;
    padding: 0 26px 24px;
}
.account-stats div {
    min-width: 0;
    padding: 16px 18px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--field);
}
.account-stats dt {
    font-size: 11px;
    color: var(--muted);
}
.account-stats dd {
    margin: 8px 0 0;
    font-size: 24px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
}
.account-stats .account-time {
    margin-top: 12px;
    font-size: 14px;
    line-height: 1.6;
}
.account-progress {
    display: grid;
    gap: 10px;
    margin: 0 26px 24px;
    padding: 14px 16px;
    border-radius: 10px;
    background: var(--soft);
    font-size: 13px;
}
.account-progress svg {
    color: var(--accent);
}
.account-last .between {
    gap: 12px;
    flex-wrap: wrap;
}
.account-retry,
.account-retry svg {
    color: #b58349;
}
.account-alert {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 26px 20px;
}
.account-alert svg,
.account-note svg {
    margin-top: 3px;
}
.account-note {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 16px 26px;
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: 11px;
    line-height: 1.8;
}
.mobile-reauthorize.button { display: none; }
@media (--mobile) {
    .desktopOnly.button { display: none; }
    .mobile-reauthorize.button { display: inline-flex; }
    .account-intro {
        flex-wrap: wrap;
        gap: 14px;
        padding: 22px 19px;
    }
    .account-intro > .button,
    .account-actions {
        width: 100%;
    }
    .account-actions .button {
        flex: 1;
    }
    .account-stats {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        padding: 0 19px 20px;
    }
    .account-stats div:last-child {
        grid-column: 1 / -1;
    }
    .account-progress {
        margin-inline: 19px;
    }
    .account-alert {
        margin-inline: 19px;
    }
    .account-note {
        padding-inline: 19px;
    }
}
</style>
