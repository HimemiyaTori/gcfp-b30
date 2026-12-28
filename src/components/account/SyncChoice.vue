<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { sync, synchronize } from '../../core/sync/controller'
import { siteAccount } from '../../core/account/controller'
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const overwrite = ref<'local' | 'remote'>()
watchEffect(() => {
    if (sync.choosing && siteAccount.authenticated) dialog.value?.showModal()
    else {
        overwrite.value = undefined
        dialog.value?.close()
    }
})
function choose(value: 'local' | 'remote' | 'merge') {
    if (value !== 'merge' && overwrite.value !== value) {
        overwrite.value = value
        return
    }
    overwrite.value = undefined
    void synchronize(value)
}
</script>

<template>
    <dialog
        ref="dialog"
        class="editor-dialog"
        aria-labelledby="sync-choice"
        @cancel="sync.busy && $event.preventDefault()"
        @close="!dialog?.open && (sync.choosing = false)"
    >
        <div class="between">
            <h2 id="sync-choice">{{ t('scoreSync.choose') }}</h2>
            <button class="icon-button" :aria-label="t('common.close')" :disabled="sync.busy" @click="dialog?.close()"><X :size="18" /></button>
        </div>
        <p class="muted">{{ t('scoreSync.explain', { email: siteAccount.user?.email }) }}</p>
        <p v-if="sync.choosing && sync.error" class="error" role="alert">{{ t('scoreSync.failed') }}</p>
        <p v-if="overwrite" class="error" role="alert">{{ t('scoreSync.' + overwrite + 'Warning') }} {{ t('scoreSync.confirmAgain', { action: t('scoreSync.' + overwrite) }) }}</p>
        <div class="dialog-actions sync-actions">
            <button v-for="action in (['local', 'remote'] as const)" :key="action" class="button secondary" :class="{ 'danger-button': overwrite === action }" :disabled="sync.busy" @click="choose(action)">
                {{ t('scoreSync.' + action) }}
            </button>
            <button class="button primary" :disabled="sync.busy" @click="choose('merge')">
                {{ t('scoreSync.merge') }}
            </button>
        </div>
    </dialog>
</template>

<style scoped>
@media (--mobile) {
    .sync-actions { flex-wrap: nowrap; gap: 6px; }
    .sync-actions .button { flex: 1 1 auto; padding-inline: 5px; min-width: 0; font-size: 13px; white-space: normal; }
}
</style>
