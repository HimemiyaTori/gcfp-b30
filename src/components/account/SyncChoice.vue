<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { sync, synchronize } from '../../core/sync/controller'
import { siteAccount } from '../../core/account/controller'
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
watchEffect(() => {
    if (sync.choosing && siteAccount.authenticated) dialog.value?.showModal()
    else dialog.value?.close()
})
function choose(value: 'local' | 'remote' | 'merge') {
    if (value === 'merge' || confirm(t('scoreSync.' + value + 'Warning'))) void synchronize(value)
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
        <h2 id="sync-choice">{{ t('scoreSync.choose') }}</h2>
        <p class="muted">{{ t('scoreSync.explain', { email: siteAccount.user?.email }) }}</p>
        <p v-if="sync.choosing && sync.error" class="error" role="alert">{{ t('scoreSync.failed') }}</p>
        <div class="dialog-actions" style="flex-wrap: wrap">
            <button v-if="sync.error" class="button secondary" :disabled="sync.busy" @click="dialog?.close()">
                {{ t('common.cancel') }}
            </button>
            <button class="button secondary" :disabled="sync.busy" @click="choose('local')">
                {{ t('scoreSync.local') }}
            </button>
            <button class="button secondary" :disabled="sync.busy" @click="choose('remote')">
                {{ t('scoreSync.remote') }}
            </button>
            <button class="button primary" :disabled="sync.busy" @click="choose('merge')">
                {{ t('scoreSync.merge') }}
            </button>
        </div>
    </dialog>
</template>
