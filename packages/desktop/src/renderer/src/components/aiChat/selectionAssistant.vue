<template>
  <button
    v-show="badgeVisible"
    class="ai-selection-badge"
    :style="{ left: `${badgePos.x}px`, top: `${badgePos.y}px` }"
    type="button"
    :aria-label="t('aiChat.assistant.badge')"
    :title="t('aiChat.assistant.badge')"
    @mousedown.stop.prevent
    @click="openDialog"
  >
    <MagicStick aria-hidden="true" />
  </button>

  <div
    v-show="dialogVisible"
    class="ai-selection-dialog"
    :style="dialogStyle"
    @mousedown.stop
  >
    <el-input
      ref="inputRef"
      v-model="draft"
      class="assistant-input"
      type="textarea"
      resize="none"
      :autosize="{ minRows: 2, maxRows: 6 }"
      :placeholder="t('aiChat.assistant.placeholder')"
      @keydown.enter.ctrl.exact.prevent="confirm"
      @keydown.enter.meta.exact.prevent="confirm"
      @keydown.esc.prevent="closeDialog"
    />
    <div class="dialog-actions">
      <span class="action-hint">
        {{ aiChat.streaming ? t('aiChat.assistant.streaming') : t('aiChat.assistant.hint') }}
      </span>
      <button
        class="dialog-button cancel"
        type="button"
        :aria-label="t('aiChat.assistant.cancel')"
        :title="t('aiChat.assistant.cancel')"
        @click="closeDialog"
      >
        <Close aria-hidden="true" />
      </button>
      <button
        class="dialog-button confirm"
        type="button"
        :aria-label="t('aiChat.assistant.confirm')"
        :title="t('aiChat.assistant.confirm')"
        :disabled="!canConfirm"
        @click="confirm"
      >
        <Check aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Close, MagicStick } from '@element-plus/icons-vue'
import { useAiChatStore } from '@/store/aiChat'

// Selection-triggered AI assistant: a badge floats next to the editor
// selection, clicking it opens a small request dialog, and confirming quotes
// the selection as a copilot reference and sends the request as a user
// message. Positions are viewport-fixed because the selection rect comes
// from getBoundingClientRect().
const { t } = useI18n()
const aiChat = useAiChatStore()

const BADGE_OFFSET = 8
const BADGE_SIZE = 28
const DIALOG_WIDTH = 280
const DIALOG_HEIGHT_ESTIMATE = 170

const badgeVisible = ref(false)
const dialogVisible = ref(false)
const badgePos = reactive({ x: 0, y: 0 })
const selectedText = ref('')
const draft = ref('')
const inputRef = ref<{ focus: () => void } | null>(null)

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max))

const canConfirm = computed(() =>
  !aiChat.streaming && !!draft.value.trim() && !!selectedText.value.trim()
)

const dialogStyle = computed(() => {
  const x = clamp(
    badgePos.x - DIALOG_WIDTH / 2,
    8,
    window.innerWidth - DIALOG_WIDTH - 8
  )
  // Prefer below the badge; flip above when it would overflow the viewport.
  const below = badgePos.y + DIALOG_HEIGHT_ESTIMATE + 40 < window.innerHeight
  const y = below
    ? badgePos.y + BADGE_SIZE + 6
    : Math.max(8, badgePos.y - DIALOG_HEIGHT_ESTIMATE - 10)
  return { left: `${x}px`, top: `${y}px` }
})

const hideBadge = (): void => {
  badgeVisible.value = false
  // An open dialog keeps its captured quote even if the selection collapsed.
  if (!dialogVisible.value) selectedText.value = ''
}

const updateFromSelection = (): void => {
  if (dialogVisible.value) return
  const selection = document.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    hideBadge()
    return
  }
  const range = selection.getRangeAt(0)
  const editor = document.querySelector('.mu-editor')
  if (!editor || !editor.contains(range.commonAncestorContainer)) {
    hideBadge()
    return
  }
  const text = selection.toString()
  if (!text.trim()) {
    hideBadge()
    return
  }
  selectedText.value = text
  const rect = range.getBoundingClientRect()
  badgePos.x = clamp(rect.right + BADGE_OFFSET, 8, window.innerWidth - BADGE_SIZE - 8)
  badgePos.y = clamp(rect.top - 4, 8, window.innerHeight - BADGE_SIZE - 8)
  badgeVisible.value = true
}

// selectionchange fires on every drag extension; one update per frame is plenty.
let rafId = 0
const scheduleUpdate = (): void => {
  cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(updateFromSelection)
}

const openDialog = (): void => {
  dialogVisible.value = true
  draft.value = ''
  nextTick(() => inputRef.value?.focus())
}

const closeDialog = (): void => {
  dialogVisible.value = false
  draft.value = ''
}

const confirm = (): void => {
  const request = draft.value.trim()
  const quote = selectedText.value.trim()
  if (!request || !quote || aiChat.streaming) return
  // The quoted selection rides as a reference chip and lands in the system
  // prompt of the turn; the request itself is the user message.
  aiChat.panelOpen = true
  aiChat.ADD_REFERENCE(quote)
  void aiChat.SEND_PROMPT(request)
  closeDialog()
  badgeVisible.value = false
  selectedText.value = ''
}

const onDocumentMouseDown = (event: MouseEvent): void => {
  if (!dialogVisible.value) return
  const target = event.target as Element | null
  if (target?.closest('.ai-selection-dialog') || target?.closest('.ai-selection-badge')) return
  closeDialog()
}

onMounted(() => {
  document.addEventListener('selectionchange', scheduleUpdate)
  // Capture: the editor scrolls on inner containers, not on window.
  window.addEventListener('scroll', scheduleUpdate, true)
  window.addEventListener('resize', scheduleUpdate)
  document.addEventListener('mousedown', onDocumentMouseDown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', scheduleUpdate)
  window.removeEventListener('scroll', scheduleUpdate, true)
  window.removeEventListener('resize', scheduleUpdate)
  document.removeEventListener('mousedown', onDocumentMouseDown, true)
  cancelAnimationFrame(rafId)
})
</script>

<style scoped>
.ai-selection-badge {
  position: fixed;
  z-index: 10001;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--buttonBorder, transparent);
  border-radius: 50%;
  background: var(--floatBgColor, var(--sideBarBgColor));
  color: var(--primaryColor);
  box-shadow: var(--floatShadow, 0 2px 8px rgba(0, 0, 0, 0.2));
  cursor: pointer;
}

.ai-selection-badge:hover {
  background: var(--buttonBgColorHover, var(--floatHoverColor, var(--sideBarBgColor)));
}

.ai-selection-badge svg {
  width: 14px;
  height: 14px;
}

.ai-selection-dialog {
  position: fixed;
  z-index: 10002;
  box-sizing: border-box;
  width: 280px;
  padding: 8px;
  background: var(--floatBgColor, var(--sideBarBgColor));
  border: 1px solid var(--floatBorderColor, rgba(128, 128, 128, 0.3));
  border-radius: 6px;
  box-shadow: var(--floatShadow, 0 4px 16px rgba(0, 0, 0, 0.25));
}

.dialog-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}

.action-hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  color: var(--sideBarColor, inherit);
  opacity: 0.6;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dialog-button {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--buttonBorder, transparent);
  border-radius: 4px;
  background: transparent;
  color: var(--sideBarColor, inherit);
  cursor: pointer;
}

.dialog-button svg {
  width: 14px;
  height: 14px;
}

.dialog-button:hover {
  background: var(--sideBarItemHoverBgColor, rgba(128, 128, 128, 0.15));
}

.dialog-button.confirm {
  color: #fff;
  background: var(--themeColor, var(--primaryColor));
  border-color: transparent;
}

.dialog-button.confirm:hover {
  background: var(--themeColor, var(--primaryColor));
  filter: brightness(1.1);
}

.dialog-button.confirm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
