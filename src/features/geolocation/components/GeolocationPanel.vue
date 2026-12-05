<script setup lang="ts">
import type { LookupProgress } from '../types'

defineProps<{
  provider: 'live' | 'mock'
  consent: boolean
  querying: boolean
  progress: LookupProgress
  canceled: boolean
}>()
const emit = defineEmits<{
  'update:provider': [value: 'live' | 'mock']
  accept: []
  later: []
  withdraw: []
  lookup: [retryFailed: boolean]
  cancel: []
}>()
</script>

<template>
  <section class="lookup-bar" aria-label="위치 조회">
    <div class="lookup-controls">
      <template v-if="provider === 'live' && !consent">
        <button @click="emit('later')">나중에</button>
        <button class="primary" @click="emit('accept')">동의하고 시작</button>
      </template>
      <button v-if="querying" @click="emit('cancel')">조회 취소</button>
      <button v-else-if="provider === 'mock' || consent && (!progress.completed || progress.failed > 0 || canceled)" class="primary" @click="emit('lookup', progress.failed > 0 || canceled)">{{ progress.failed > 0 || canceled ? '미확인 재시도' : '위치 조회' }}</button>
      <button v-if="consent" @click="emit('withdraw')">동의 철회</button>
    </div>
    <details><summary>고급 설정</summary><label class="small">위치 공급자<select :value="provider" :disabled="querying" @change="emit('update:provider', ($event.target as HTMLSelectElement).value as 'live' | 'mock')"><option value="live">실제 DNS / GeoJS</option><option value="mock">MOCK 예시 위치 (외부 요청 없음)</option></select></label></details>
    <div v-if="querying || progress.completed" class="lookup-progress" role="status" aria-live="polite">
      <progress :value="progress.completed" :max="progress.total || 1" aria-label="위치 조회 진행률" />
      {{ progress.completed }} / {{ progress.total }} · 성공 {{ progress.resolved }} · 실패 {{ progress.failed }} <span v-if="canceled">· 취소됨</span>
    </div>
  </section>
</template>
