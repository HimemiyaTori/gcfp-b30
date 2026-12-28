<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { sync, synchronize } from '../../core/sync/controller'
import { siteAccount } from '../../core/account/controller'
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const warning = ref<HTMLDialogElement>()
const overwrite = ref<'local' | 'remote'>('local')
watchEffect(() => {
    if (sync.choosing && siteAccount.authenticated) dialog.value?.showModal()
    else {
        warning.value?.close()
        dialog.value?.close()
    }
})
function askOverwrite(value: 'local' | 'remote') {
    overwrite.value = value
    warning.value?.showModal()
}
function confirmOverwrite() {
    warning.value?.close()
    void synchronize(overwrite.value)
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
        <div class="dialog-actions">
            <button class="button secondary" :disabled="sync.busy" @click="dialog?.close()">
                {{ t('common.cancel') }}
            </button>
            <button class="button secondary" :disabled="sync.busy" @click="askOverwrite('local')">
                {{ t('scoreSync.local') }}
            </button>
            <button class="button secondary" :disabled="sync.busy" @click="askOverwrite('remote')">
                {{ t('scoreSync.remote') }}
            </button>
            <button class="button primary" :disabled="sync.busy" @click="synchronize('merge')">
                {{ t('scoreSync.merge') }}
            </button>
        </div>
    </dialog>
    <dialog ref="warning" class="editor-dialog" aria-labelledby="sync-warning" aria-describedby="sync-warning-description">
        <h2 id="sync-warning">{{ t('scoreSync.' + overwrite) }}</h2>
        <p id="sync-warning-description" class="muted">{{ t('scoreSync.' + overwrite + 'Warning') }}</p>
        <div class="dialog-actions">
            <button class="button secondary" @click="warning?.close()">{{ t('common.cancel') }}</button>
            <button class="button secondary danger-button" :disabled="sync.busy" @click="confirmOverwrite">
                {{ t('scoreSync.' + overwrite) }}
            </button>
        </div>
    </dialog>
</template>
