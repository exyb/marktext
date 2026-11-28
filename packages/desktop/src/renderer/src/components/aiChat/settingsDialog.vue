<template>
  <el-dialog
    v-model="visible"
    :title="t('aiChat.settings.title')"
    width="500px"
    append-to-body
    custom-class="ag-dialog-table"
  >
    <div class="settings-body">
      <div class="provider-picker">
        <el-select
          v-model="draftProviderId"
          size="small"
          :placeholder="t('aiChat.settings.provider')"
          class="provider-select"
        >
          <el-option
            v-for="provider in draft.providers"
            :key="provider.id"
            :label="provider.name"
            :value="provider.id"
          />
        </el-select>
        <el-button
          size="small"
          @click="addProvider"
        >
          {{ t('aiChat.settings.addProvider') }}
        </el-button>
        <el-button
          size="small"
          type="danger"
          plain
          :disabled="!draftProviderId"
          @click="removeProvider"
        >
          {{ t('aiChat.settings.deleteProvider') }}
        </el-button>
      </div>

      <template v-if="draftProvider">
        <el-form
          label-width="96px"
          size="small"
          class="provider-form"
        >
          <el-form-item :label="t('aiChat.settings.name')">
            <el-input
              v-model="draftProvider.name"
              :placeholder="t('aiChat.settings.name')"
            />
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.type')">
            <el-select v-model="draftProvider.type">
              <el-option
                label="OpenAI Compatible"
                value="openai-compatible"
              />
              <el-option
                label="Anthropic"
                value="anthropic"
              />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.baseUrl')">
            <el-input
              v-model="draftProvider.baseUrl"
              :placeholder="baseUrlPlaceholder"
            />
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.apiKey')">
            <el-input
              v-model="draftProvider.apiKey"
              type="password"
              show-password
              :placeholder="t('aiChat.settings.apiKey')"
            />
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.models')">
            <div class="models-row">
              <el-input
                v-model="modelsText"
                type="textarea"
                :autosize="{ minRows: 2, maxRows: 6 }"
                :placeholder="t('aiChat.settings.modelsPlaceholder')"
              />
              <el-button
                size="small"
                :loading="fetchingModels"
                :disabled="!draftProvider.baseUrl"
                @click="fetchModels"
              >
                {{ t('aiChat.settings.fetchModels') }}
              </el-button>
            </div>
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.contextTokens')">
            <el-input-number
              v-model="draftProvider.contextTokens"
              :min="1024"
              :max="10000000"
              :step="1024"
              :placeholder="t('aiChat.settings.defaultValue')"
              controls-position="right"
              class="param-input"
            />
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.maxOutputTokens')">
            <el-input-number
              v-model="draftProvider.maxOutputTokens"
              :min="16"
              :max="1000000"
              :step="256"
              :placeholder="t('aiChat.settings.defaultValue')"
              controls-position="right"
              class="param-input"
            />
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.temperature')">
            <el-input-number
              v-model="draftProvider.temperature"
              :min="0"
              :max="2"
              :step="0.1"
              :precision="1"
              :placeholder="t('aiChat.settings.defaultValue')"
              controls-position="right"
              class="param-input"
            />
          </el-form-item>
          <el-form-item :label="t('aiChat.settings.testConnection')">
            <div class="test-row">
              <el-select
                v-model="testModelId"
                size="small"
                class="test-model-select"
                :placeholder="t('aiChat.composer.pickModel')"
                :disabled="draftProvider.models.length === 0"
              >
                <el-option
                  v-for="model in draftProvider.models"
                  :key="model"
                  :label="model"
                  :value="model"
                />
              </el-select>
              <el-button
                size="small"
                type="primary"
                plain
                :loading="testing"
                :disabled="draftProvider.models.length === 0"
                @click="testModel"
              >
                {{ t('aiChat.settings.testConnection') }}
              </el-button>
            </div>
            <div
              v-if="testResult"
              class="test-result"
              :class="testResult.ok ? 'is-ok' : 'is-error'"
            >
              <template v-if="testResult.ok">
                {{ t('aiChat.settings.testOk', { latency: testResult.latencyMs }) }} —
                {{ testResult.detail }}
              </template>
              <template v-else>
                {{ testResult.error }}
              </template>
            </div>
          </el-form-item>
        </el-form>
      </template>
      <div
        v-else
        class="no-provider"
      >
        {{ t('aiChat.settings.noProvider') }}
      </div>

      <el-form
        label-width="96px"
        size="small"
        class="global-form"
      >
        <el-form-item :label="t('aiChat.settings.thinkingLevel')">
          <el-select
            v-model="draft.thinkingLevel"
            :disabled="!draftProvider"
          >
            <el-option
              :label="t('aiChat.settings.thinkingOff')"
              value="off"
            />
            <el-option
              :label="t('aiChat.settings.thinkingLow')"
              value="low"
            />
            <el-option
              :label="t('aiChat.settings.thinkingMedium')"
              value="medium"
            />
            <el-option
              :label="t('aiChat.settings.thinkingHigh')"
              value="high"
            />
          </el-select>
        </el-form-item>
      </el-form>

      <div class="sub-section">
        <div class="section-head">
          <span class="section-title">{{ t('aiChat.settings.skills.title') }}</span>
          <el-button
            size="small"
            :loading="loadingSkills"
            @click="refreshSkills"
          >
            {{ t('aiChat.settings.skills.refresh') }}
          </el-button>
          <el-button
            size="small"
            @click="openSkillsFolder"
          >
            {{ t('aiChat.settings.skills.openFolder') }}
          </el-button>
        </div>
        <div
          v-if="skills.length === 0"
          class="section-empty"
        >
          {{ t('aiChat.settings.skills.empty') }}
        </div>
        <div
          v-for="skill in skills"
          :key="skill.name"
          class="skill-row"
        >
          <el-switch
            :model-value="isSkillEnabled(skill.name)"
            @update:model-value="
              (value: string | number | boolean) => toggleSkill(skill.name, value === true)
            "
          />
          <div class="skill-meta">
            <span class="skill-name">{{ skill.name }}</span>
            <span class="skill-desc">{{ skill.description }}</span>
          </div>
        </div>
      </div>

      <div class="sub-section">
        <div class="section-head">
          <span class="section-title">{{ t('aiChat.settings.mcp.title') }}</span>
          <el-button
            size="small"
            @click="addMcpServer"
          >
            {{ t('aiChat.settings.mcp.add') }}
          </el-button>
        </div>
        <div
          v-if="draft.mcpServers.length === 0"
          class="section-empty"
        >
          {{ t('aiChat.settings.mcp.empty') }}
        </div>
        <template v-else>
          <div class="mcp-picker">
            <el-select
              v-model="draftMcpIndex"
              size="small"
              class="provider-select"
            >
              <el-option
                v-for="(server, index) in draft.mcpServers"
                :key="index"
                :label="server.name"
                :value="index"
              />
            </el-select>
            <el-switch
              v-if="draftMcp"
              :model-value="draftMcp.enabled"
              @update:model-value="
                (value: string | number | boolean) => {
                  if (draftMcp) draftMcp.enabled = value === true
                }
              "
            />
          </div>
          <el-form
            v-if="draftMcp"
            label-width="96px"
            size="small"
            class="mcp-form"
          >
            <el-form-item :label="t('aiChat.settings.name')">
              <el-input
                v-model="draftMcp.name"
                :placeholder="t('aiChat.settings.mcp.namePlaceholder')"
              />
            </el-form-item>
            <el-form-item :label="t('aiChat.settings.mcp.transport')">
              <el-select v-model="draftMcp.transport">
                <el-option
                  label="stdio"
                  value="stdio"
                />
                <el-option
                  label="HTTP"
                  value="http"
                />
                <el-option
                  label="SSE"
                  value="sse"
                />
              </el-select>
            </el-form-item>
            <template v-if="draftMcp.transport === 'stdio'">
              <el-form-item :label="t('aiChat.settings.mcp.command')">
                <el-input
                  v-model="draftMcp.command"
                  placeholder="npx"
                />
              </el-form-item>
              <el-form-item :label="t('aiChat.settings.mcp.args')">
                <el-input
                  v-model="mcpArgsText"
                  type="textarea"
                  :autosize="{ minRows: 1, maxRows: 4 }"
                />
              </el-form-item>
              <el-form-item :label="t('aiChat.settings.mcp.cwd')">
                <el-input v-model="draftMcp.cwd" />
              </el-form-item>
            </template>
            <template v-else>
              <el-form-item :label="t('aiChat.settings.mcp.url')">
                <el-input
                  v-model="draftMcp.url"
                  placeholder="https://example.com/mcp"
                />
              </el-form-item>
              <el-form-item :label="t('aiChat.settings.mcp.headers')">
                <el-input
                  v-model="mcpHeadersText"
                  type="textarea"
                  :autosize="{ minRows: 1, maxRows: 4 }"
                />
              </el-form-item>
            </template>
            <el-form-item :label="t('aiChat.settings.mcp.tools')">
              <div class="mcp-tools">
                <el-button
                  size="small"
                  :loading="testingMcp"
                  @click="testMcpServer"
                >
                  {{ t('aiChat.settings.mcp.test') }}
                </el-button>
                <div
                  v-if="mcpTestOk"
                  class="test-result is-ok"
                >
                  {{ t('aiChat.settings.mcp.testOk') }}
                </div>
                <div
                  v-else-if="mcpTestError"
                  class="test-result is-error"
                >
                  {{ mcpTestError }}
                </div>
                <div
                  v-if="mcpToolNames.length > 0"
                  class="mcp-tool-list"
                >
                  {{ mcpToolNames.join(', ') }}
                </div>
              </div>
            </el-form-item>
          </el-form>
        </template>
      </div>
    </div>

    <template #footer>
      <el-button
        size="small"
        @click="visible = false"
      >
        {{ t('aiChat.settings.cancel') }}
      </el-button>
      <el-button
        size="small"
        type="primary"
        :loading="saving"
        @click="save"
      >
        {{ t('aiChat.settings.save') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import type {
  AiChatConfig,
  AiMcpServerConfig,
  AiModelProbeResult,
  AiProviderConfig
} from '@shared/types/aiChat'
import { useAiChatStore } from '@/store/aiChat'

const { t } = useI18n()
const aiChat = useAiChatStore()

const visible = computed({
  get: () => aiChat.settingsVisible,
  set: (value) => {
    aiChat.settingsVisible = value
  }
})

const emptyDraft = (): AiChatConfig => ({
  providers: [],
  activeProviderId: '',
  activeModel: '',
  thinkingLevel: 'off',
  mcpServers: [],
  disabledSkills: []
})

const draft = ref<AiChatConfig>(emptyDraft())
const draftProviderId = ref('')
const fetchingModels = ref(false)
const testing = ref(false)
const saving = ref(false)
const testModelId = ref('')
const testResult = ref<AiModelProbeResult | null>(null)
const loadingSkills = ref(false)
const draftMcpIndex = ref(0)
const testingMcp = ref(false)
const mcpTestOk = ref(false)
const mcpTestError = ref('')

// The dialog edits a deep copy; saving publishes it in one UPDATE_CONFIG call.
watch(visible, (isOpen) => {
  if (!isOpen) return
  draft.value = JSON.parse(JSON.stringify(aiChat.config)) as AiChatConfig
  draftProviderId.value = aiChat.config.activeProviderId || aiChat.config.providers[0]?.id || ''
  testResult.value = null
  testModelId.value = aiChat.config.activeModel
  draftMcpIndex.value = 0
  mcpTestOk.value = false
  mcpTestError.value = ''
  void refreshSkills()
})

const draftProvider = computed(() =>
  draft.value.providers.find((provider) => provider.id === draftProviderId.value)
)

const modelsText = computed({
  get: () => draftProvider.value?.models.join('\n') ?? '',
  set: (value) => {
    if (!draftProvider.value) return
    draftProvider.value.models = value
      .split(/\r?\n|,/)
      .map((model) => model.trim())
      .filter(Boolean)
  }
})

const baseUrlPlaceholder = computed(() =>
  draftProvider.value?.type === 'anthropic'
    ? 'https://api.anthropic.com'
    : 'https://api.openai.com/v1'
)

const createProviderId = (): string => `provider-${Date.now().toString(36)}`

const addProvider = (): void => {
  const provider: AiProviderConfig = {
    id: createProviderId(),
    name: t('aiChat.settings.defaultProviderName'),
    type: 'openai-compatible',
    baseUrl: '',
    apiKey: '',
    models: []
  }
  draft.value.providers.push(provider)
  draftProviderId.value = provider.id
}

const removeProvider = (): void => {
  draft.value.providers = draft.value.providers.filter(
    (provider) => provider.id !== draftProviderId.value
  )
  if (draft.value.activeProviderId === draftProviderId.value) {
    draft.value.activeProviderId = ''
    draft.value.activeModel = ''
  }
  draftProviderId.value = draft.value.providers[0]?.id ?? ''
}

const fetchModels = async (): Promise<void> => {
  const provider = draftProvider.value
  if (!provider || !provider.baseUrl || fetchingModels.value) return
  fetchingModels.value = true
  try {
    const result = await window.aiChat.fetchModels({
      type: provider.type,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey
    })
    if (result.ok) {
      // Keep the authoring order and append newly discovered ids.
      const known = new Set(provider.models)
      const added = result.models.filter((model) => !known.has(model))
      provider.models = [...provider.models, ...added]
      ElMessage.success(t('aiChat.settings.fetchModelsDone', { count: added.length }))
    } else {
      ElMessage.error(`${t('aiChat.settings.fetchModelsFailed')}: ${result.error}`)
    }
  } catch (error) {
    ElMessage.error(`${t('aiChat.settings.fetchModelsFailed')}: ${String(error)}`)
  } finally {
    fetchingModels.value = false
  }
}

const testModel = async (): Promise<void> => {
  const provider = draftProvider.value
  if (!provider || testing.value) return
  const model = testModelId.value || provider.models[0]
  if (!model) return
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await window.aiChat.testModel({
      type: provider.type,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      model
    })
  } catch (error) {
    testResult.value = { ok: false, error: String(error) }
  } finally {
    testing.value = false
  }
}

const save = async (): Promise<void> => {
  const activeProvider = draft.value.providers.find(
    (provider) => provider.id === draftProviderId.value
  )
  if (activeProvider) {
    draft.value.activeProviderId = activeProvider.id
    if (!activeProvider.models.includes(draft.value.activeModel)) {
      draft.value.activeModel = activeProvider.models[0] ?? ''
    }
  } else {
    draft.value.activeProviderId = ''
    draft.value.activeModel = ''
  }
  saving.value = true
  const error = await aiChat.UPDATE_CONFIG(draft.value)
  saving.value = false
  if (error === null) {
    ElMessage.success(t('aiChat.settings.saved'))
    visible.value = false
  } else {
    ElMessage.error(`${t('aiChat.settings.saveFailed')}: ${error}`)
  }
}

// --- Skills: listing lives in the store; toggles edit the draft's disabled list. ---

const skills = computed(() => aiChat.skills)

const refreshSkills = async (): Promise<void> => {
  loadingSkills.value = true
  await aiChat.LIST_SKILLS()
  loadingSkills.value = false
}

const openSkillsFolder = (): void => {
  void window.aiChat.openSkillsFolder()
}

const isSkillEnabled = (name: string): boolean => !draft.value.disabledSkills.includes(name)

const toggleSkill = (name: string, enabled: boolean): void => {
  const disabled = draft.value.disabledSkills
  if (enabled) {
    draft.value.disabledSkills = disabled.filter((item) => item !== name)
  } else if (!disabled.includes(name)) {
    draft.value.disabledSkills = [...disabled, name]
  }
}

// --- MCP servers: edited on the draft; testing connects before saving. ---

const draftMcp = computed(() => draft.value.mcpServers[draftMcpIndex.value])

const mcpArgsText = computed({
  get: () => draftMcp.value?.args?.join('\n') ?? '',
  set: (value) => {
    const server = draftMcp.value
    if (!server) return
    const args = value
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean)
    if (args.length > 0) server.args = args
    else delete server.args
  }
})

// One `Key: value` per line; malformed lines are ignored.
const mcpHeadersText = computed({
  get: () =>
    Object.entries(draftMcp.value?.headers ?? {})
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n'),
  set: (value) => {
    const server = draftMcp.value
    if (!server) return
    const headers: Record<string, string> = {}
    for (const line of value.split(/\r?\n/)) {
      const separator = line.indexOf(':')
      if (separator <= 0) continue
      const key = line.slice(0, separator).trim()
      const headerValue = line.slice(separator + 1).trim()
      if (key && headerValue) headers[key] = headerValue
    }
    if (Object.keys(headers).length > 0) server.headers = headers
    else delete server.headers
  }
})

const addMcpServer = (): void => {
  // Names ride inside tool names, so they must stay underscore-free.
  const server: AiMcpServerConfig = {
    name: `mcp-server-${Date.now().toString(36)}`,
    transport: 'stdio',
    command: '',
    enabled: true
  }
  draft.value.mcpServers.push(server)
  draftMcpIndex.value = draft.value.mcpServers.length - 1
  mcpTestOk.value = false
  mcpTestError.value = ''
}

const mcpToolNames = computed(() =>
  draftMcp.value
    ? aiChat.mcpTools
        .filter((tool) => tool.server === draftMcp.value!.name)
        .map((tool) => tool.name)
    : []
)

const testMcpServer = async (): Promise<void> => {
  const server = draftMcp.value
  if (!server || testingMcp.value) return
  testingMcp.value = true
  mcpTestOk.value = false
  mcpTestError.value = ''
  try {
    const ok = await aiChat.REFRESH_MCP_SERVER(
      JSON.parse(JSON.stringify(server)) as AiMcpServerConfig
    )
    const error = aiChat.mcpErrors.find((item) => item.server === server.name)
    if (error) {
      mcpTestError.value = error.error
    } else if (ok) {
      mcpTestOk.value = true
    } else {
      mcpTestError.value = t('aiChat.settings.mcp.testFailed')
    }
  } catch (error) {
    mcpTestError.value = String(error)
  } finally {
    testingMcp.value = false
  }
}
</script>

<style scoped>
.settings-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.provider-picker {
  display: flex;
  gap: 8px;
  align-items: center;
}

.provider-select {
  flex: 1;
}

.provider-form :deep(.el-select),
.global-form :deep(.el-select) {
  width: 100%;
}

.models-row {
  display: flex;
  gap: 8px;
  width: 100%;
  align-items: flex-start;
}

.models-row .el-textarea {
  flex: 1;
}

.test-row {
  display: flex;
  gap: 8px;
  width: 100%;
}

.test-model-select {
  flex: 1;
}

.test-result {
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  word-break: break-all;
}

.test-result.is-ok {
  color: var(--successColor, #67c23a);
}

.test-result.is-error {
  color: var(--deleteColor);
}

.param-input {
  width: 180px;
}

.no-provider {
  padding: 18px 0;
  text-align: center;
  color: var(--sideBarIconColor);
  opacity: 0.7;
}

.sub-section {
  border-top: 1px solid var(--itemBgColor, #eee);
  padding-top: 8px;
}

.section-head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.section-title {
  flex: 1;
  font-weight: 600;
}

.section-empty {
  padding: 8px 0;
  color: var(--sideBarIconColor);
  opacity: 0.7;
}

.skill-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 4px 0;
}

.skill-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.skill-name {
  font-weight: 500;
}

.skill-desc {
  font-size: 12px;
  color: var(--sideBarIconColor);
  word-break: break-word;
}

.mcp-picker {
  display: flex;
  gap: 8px;
  align-items: center;
}

.mcp-form {
  margin-top: 8px;
}

.mcp-tools {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}

.mcp-tool-list {
  font-size: 12px;
  color: var(--sideBarIconColor);
  word-break: break-word;
}
</style>
