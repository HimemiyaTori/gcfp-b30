<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { scoreRepository } from '../../db/scoreRepository'
import { accountContext } from '../../db/accountContext'
const cloud = import.meta.env.VITE_SERVER === '1' && !!accountContext.userId
const props = defineProps<{
    canWrite: boolean
    count: number
    historyCount: number
}>()
const emit = defineEmits<{ notify: [message: string, title?: string] }>()
const { t } = useI18n()
const pending = ref(false)
const clearDialog = ref<HTMLDialogElement>(),
    clearError = ref('')
function releasePreview() {
    if (clearDialog.value?.open) return
    clearRequest = undefined
}
let clearRequest: Promise<(() => Promise<void>) | undefined> | undefined
function open() {
    if (import.meta.env.VITE_SERVER === '1' && cloud) {
        clearRequest = import('../../core/sync/controller')
            .then(async (module) => {
                const preview = await module.prepareClear()
                return () => module.clearCloud(preview)
            })
            .catch(() => undefined)
    }
    clearError.value = ''
    clearDialog.value?.showModal()
}
async function clearScores() {
    if (pending.value || !props.canWrite) return
    pending.value = true
    clearError.value = ''
    try {
        if (cloud) {
            const clear = await clearRequest
            if (!clear) throw new Error('snapshot_unavailable')
            await clear()
        } else await scoreRepository.clear()
        clearDialog.value?.close()
        emit('notify', t(cloud ? 'scoreSync.clearDone' : 'clear.done'))
    } catch {
        clearError.value = t(cloud ? 'scoreSync.clearFailed' : 'clear.failed')
    } finally {
        pending.value = false
    }
}

defineExpose({ open })
</script>

<template>
    <dialog
        ref="clearDialog"
        @close="releasePreview"
        class="editor-dialog"
        aria-labelledby="clear-data-title"
        @cancel="pending && $event.preventDefault()"
    >
        <h2 id="clear-data-title">{{ t(cloud ? 'scoreSync.clearTitle' : 'clear.title') }}</h2>
        <p class="muted">
            {{ t(cloud ? 'scoreSync.clearDescription' : 'clear.description', { count, history: historyCount }) }}
        </p>
        <p v-if="clearError" class="error" role="alert">{{ clearError }}</p>
        <div class="dialog-actions">
            <button class="button secondary" :disabled="pending" @click="clearDialog?.close()">
                {{ t('common.cancel') }}
            </button>
            <button class="button secondary danger-button" :disabled="pending || !canWrite" @click="clearScores">
                {{ pending ? t('clear.pending') : t('clear.confirm') }}
            </button>
        </div>
    </dialog>
</template>
