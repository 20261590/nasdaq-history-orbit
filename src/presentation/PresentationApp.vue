<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import DemoAnalytics from './components/DemoAnalytics.vue'
import PresentationGlobe from './components/PresentationGlobe.vue'

const sections = [
  { id: 'intro', label: 'Intro' },
  { id: 'problem', label: 'Problem' },
  { id: 'concept', label: 'Concept' },
  { id: 'visualization', label: 'Visualization' },
  { id: 'features', label: 'Features' },
  { id: 'demo', label: 'Demo' },
  { id: 'architecture', label: 'Under the hood' },
  { id: 'challenges', label: 'Challenges' },
  { id: 'conclusion', label: 'Conclusion' },
] as const

const activeIndex = ref(0)
const scrollProgress = ref(0)
const conceptStep = ref(0)
const fullscreen = ref(false)
const fullscreenAvailable = ref(false)
const reducedMotion = ref(false)
const activeSection = computed(() => sections[activeIndex.value] ?? sections[0])
let revealObserver: IntersectionObserver | undefined
let frame = 0

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function updatePresentation(): void {
  frame = 0
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight)
  scrollProgress.value = clamp(scrollY / maxScroll)
  document.documentElement.style.setProperty('--presentation-progress', String(scrollProgress.value))

  const point = scrollY + innerHeight * 0.46
  let nextIndex = 0
  sections.forEach((section, index) => {
    const element = document.getElementById(section.id)
    if (element && element.offsetTop <= point) nextIndex = index
  })
  if (activeIndex.value !== nextIndex) {
    activeIndex.value = nextIndex
    const next = sections[nextIndex]
    if (next) history.replaceState(null, '', `${location.pathname}${location.search}#${next.id}`)
  }

  const hero = document.getElementById('intro')
  if (hero) hero.style.setProperty('--section-progress', String(clamp(-hero.getBoundingClientRect().top / Math.max(hero.offsetHeight, 1))))

  const concept = document.getElementById('concept')
  if (concept) {
    const rect = concept.getBoundingClientRect()
    const progress = clamp(-rect.top / Math.max(1, rect.height - innerHeight))
    concept.style.setProperty('--story-progress', String(progress))
    conceptStep.value = Math.min(3, Math.floor(progress * 4))
  }
}

function scheduleUpdate(): void {
  if (!frame) frame = requestAnimationFrame(updatePresentation)
}

function goTo(index: number): void {
  const bounded = Math.min(sections.length - 1, Math.max(0, index))
  document.getElementById(sections[bounded]?.id ?? 'intro')?.scrollIntoView({
    behavior: reducedMotion.value ? 'auto' : 'smooth',
    block: 'start',
  })
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const target = event.target
  if (target instanceof Element && target.closest('button, a, input, select, textarea, [contenteditable="true"]')) return
  const nextKeys = new Set(['ArrowDown', 'ArrowRight', 'PageDown'])
  const previousKeys = new Set(['ArrowUp', 'ArrowLeft', 'PageUp'])
  if (nextKeys.has(event.key)) {
    event.preventDefault()
    goTo(activeIndex.value + 1)
  } else if (previousKeys.has(event.key)) {
    event.preventDefault()
    goTo(activeIndex.value - 1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    goTo(0)
  } else if (event.key === 'End') {
    event.preventDefault()
    goTo(sections.length - 1)
  }
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    fullscreenAvailable.value = false
  }
}

function updateFullscreen(): void {
  fullscreen.value = Boolean(document.fullscreenElement)
}

onMounted(() => {
  reducedMotion.value = matchMedia('(prefers-reduced-motion: reduce)').matches
  fullscreenAvailable.value = document.fullscreenEnabled
  revealObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.classList.add('is-visible')
    }
  }, { threshold: 0.14 })
  document.querySelectorAll('[data-reveal]').forEach(element => revealObserver?.observe(element))
  addEventListener('scroll', scheduleUpdate, { passive: true })
  addEventListener('resize', scheduleUpdate)
  addEventListener('keydown', handleKeydown)
  document.addEventListener('fullscreenchange', updateFullscreen)
  updatePresentation()
})

onBeforeUnmount(() => {
  if (frame) cancelAnimationFrame(frame)
  revealObserver?.disconnect()
  removeEventListener('scroll', scheduleUpdate)
  removeEventListener('resize', scheduleUpdate)
  removeEventListener('keydown', handleKeydown)
  document.removeEventListener('fullscreenchange', updateFullscreen)
})
</script>

<template>
  <a class="presentation-skip" href="#intro">발표 본문으로 이동</a>
  <header class="presentation-header" aria-label="발표 도구">
    <a class="presentation-brand" href="#intro"><span>◎</span> HISTORY ORBIT</a>
    <div class="presentation-header__status" aria-live="polite">
      <span>{{ String(activeIndex + 1).padStart(2, '0') }}</span>
      <strong>{{ activeSection.label }}</strong>
    </div>
    <div class="presentation-header__actions">
      <button v-if="fullscreenAvailable" type="button" @click="toggleFullscreen">{{ fullscreen ? '전체 화면 종료' : '전체 화면' }}</button>
      <a href="./">실제 앱 열기</a>
    </div>
    <div class="presentation-progress" aria-hidden="true"><i :style="{ transform: `scaleX(${scrollProgress})` }" /></div>
  </header>

  <nav class="presentation-rail" aria-label="발표 섹션 바로가기">
    <a
      v-for="(section, index) in sections"
      :key="section.id"
      :href="`#${section.id}`"
      :aria-current="activeIndex === index ? 'step' : undefined"
      :aria-label="`${index + 1}. ${section.label}`"
      @click.prevent="goTo(index)"
    ><span>{{ section.label }}</span></a>
  </nav>

  <main id="presentation-main">
    <section id="intro" class="pres-section hero-section" data-section>
      <div class="hero-visual" aria-hidden="true">
        <div class="hero-orbit hero-orbit--outer" />
        <div class="hero-orbit hero-orbit--inner" />
        <img src="/earth-preview.webp" alt="">
        <svg viewBox="0 0 900 900" focusable="false">
          <path d="M85 455C205 145 685 95 810 405S655 790 350 735 40 610 85 455Z" />
          <path d="M145 590C285 280 630 220 770 455" />
          <circle cx="145" cy="590" r="6" /><circle cx="770" cy="455" r="6" /><circle cx="525" cy="242" r="5" />
        </svg>
      </div>
      <div class="hero-copy">
        <span class="hero-kicker">BROWSER HISTORY VISUALIZATION</span>
        <h1>Browser History.<br><em>Beyond a List.</em></h1>
        <p>우리가 지나온 웹,<br>데이터로 다시 바라보다.</p>
      </div>
      <div class="hero-meta">
        <span>HISTORY ORBIT · 2026</span>
        <a href="#problem" @click.prevent="goTo(1)">SCROLL TO BEGIN</a>
      </div>
    </section>

    <section id="problem" class="pres-section problem-section" data-section>
      <div class="section-heading" data-reveal>
        <span class="eyebrow">THE PROBLEM</span>
        <h2>기록은 쌓이지만,<br>맥락은 보이지 않습니다.</h2>
      </div>
      <div class="problem-comparison">
        <div class="history-list" data-reveal>
          <span class="visual-caption">DEFAULT HISTORY</span>
          <ol>
            <li><time>10:42</time><span>developer.mozilla.org</span></li>
            <li><time>10:38</time><span>github.com</span></li>
            <li><time>10:21</time><span>www.naver.com</span></li>
            <li><time>09:57</time><span>developer.mozilla.org</span></li>
            <li><time>09:41</time><span>www.wikipedia.org</span></li>
            <li><time>09:13</time><span>github.com</span></li>
          </ol>
        </div>
        <div class="problem-divider" aria-hidden="true"><i /></div>
        <div class="history-questions" data-reveal>
          <span class="visual-caption">THE MISSING CONTEXT</span>
          <p>어디를 반복해서 방문했는가?</p>
          <p>시간대와 요일에 어떤 패턴이 있는가?</p>
          <p>방문 사이의 흐름은 어떻게 이어지는가?</p>
          <p>공유하기 전 무엇을 가려야 하는가?</p>
        </div>
      </div>
    </section>

    <section id="concept" class="pres-section concept-section" data-section>
      <div class="concept-sticky">
        <div class="section-heading">
          <span class="eyebrow">FROM HISTORY TO INSIGHT</span>
          <h2>목록을, 탐색 가능한<br>데이터로 재구성합니다.</h2>
        </div>
        <div class="concept-flow" :data-step="conceptStep">
          <div class="concept-line" aria-hidden="true"><i /></div>
          <article :class="{ active: conceptStep >= 0 }">
            <span>01</span><strong>Raw History</strong><small>JSON · Takeout</small>
          </article>
          <article :class="{ active: conceptStep >= 1 }">
            <span>02</span><strong>Structured Data</strong><small>정규화 · 중복 제거 · 순서 보존</small>
          </article>
          <article :class="{ active: conceptStep >= 2 }">
            <span>03</span><strong>Visualization</strong><small>위치 · 궤적 · 시간 분포</small>
          </article>
          <article :class="{ active: conceptStep >= 3 }">
            <span>04</span><strong>Insight</strong><small>비교 · 활동 · 보안 검토</small>
          </article>
        </div>
        <div class="concept-evidence" aria-live="polite">
          <div v-if="conceptStep === 0" class="raw-code"><code>{ "url": "https://github.com/...", "timestamp": "..." }</code></div>
          <div v-else-if="conceptStep === 1" class="structured-row"><span>order</span><span>domain</span><span>UTC timestamp</span><strong>chronology preserved</strong></div>
          <div v-else-if="conceptStep === 2" class="mini-orbit"><i v-for="index in 7" :key="index" :style="{ '--i': index }" /></div>
          <div v-else class="insight-sentence">“전체 통계는 줄이지 않고,<br>표시 복잡성만 제어한다.”</div>
        </div>
      </div>
    </section>

    <section id="visualization" class="pres-section visualization-section" data-section>
      <div class="section-heading" data-reveal>
        <span class="eyebrow">CORE VISUALIZATION</span>
        <h2>방문 순서가<br>하나의 궤도가 됩니다.</h2>
        <p>좌표가 확인된 인접 방문만 연결하고, 동일 좌표의 사이트는 하나의 마커로 모읍니다.</p>
      </div>
      <div data-reveal><PresentationGlobe /></div>
    </section>

    <section id="features" class="features-section" data-section>
      <div class="feature-act feature-playback">
        <div class="feature-copy" data-reveal>
          <span class="eyebrow">PLAYBACK</span>
          <h2>데이터를 읽는 대신,<br>시간을 따라 이동합니다.</h2>
          <p>대권거리 기반 비행, 가속·순항·감속, 목적지 관찰 상태를 하나의 모션 시계로 관리합니다. 드래그와 터치는 자동 재생을 즉시 사용자 제어로 전환합니다.</p>
        </div>
        <div class="motion-demo" data-reveal aria-label="방문 재생 상태 예시">
          <div class="motion-demo__route"><i /><b /><i /><i /><i /></div>
          <div class="motion-demo__labels"><span>SEOUL</span><span>SAN FRANCISCO</span><span>LONDON</span><span>TOKYO</span></div>
          <div class="motion-demo__status"><span>ACCELERATING</span><progress max="100" value="64" /></div>
        </div>
      </div>

      <div class="feature-act feature-analytics">
        <div class="feature-copy" data-reveal>
          <span class="eyebrow">ANALYTICS</span>
          <h2>샘플은 재생에만.<br>통계는 전체 기록으로.</h2>
          <p>시간·요일 분포, 사이트 순위, 기간 A/B 비교와 관찰 세션 조각을 계산합니다. 방문 횟수를 체류시간이나 생산성으로 해석하지 않습니다.</p>
        </div>
        <div class="editorial-metrics" data-reveal>
          <div><strong>24</strong><span>UTC hour buckets</span></div>
          <div><strong>7</strong><span>weekday buckets</span></div>
          <div><strong>A / B</strong><span>half-open period comparison</span></div>
        </div>
      </div>

      <div class="feature-act feature-security">
        <div class="feature-copy" data-reveal>
          <span class="eyebrow">PRIVACY & SECURITY</span>
          <h2>분석하기 전에 찾고,<br>공유하기 전에 제외합니다.</h2>
          <p>인증·세션·이메일·전화번호 후보를 로컬에서 마스킹합니다. 외부 위험 조회는 동의 후 URL 전체가 아닌 SHA-256 해시 접두사만 사용합니다.</p>
        </div>
        <div class="security-demo" data-reveal>
          <div><span>authentication</span><code>access_token=••••••••</code><b>분석 제외</b></div>
          <div><span>contact</span><code>email=d•••@example.com</code><b>공유 제외</b></div>
          <div><span>session</span><code>sessionid=••••••••</code><b>로컬 검토</b></div>
        </div>
      </div>

      <div class="feature-act feature-share">
        <div class="feature-copy" data-reveal>
          <span class="eyebrow">ANONYMOUS SHARE</span>
          <h2>원본 기록이 아닌,<br>허용된 집계만 이동합니다.</h2>
          <p>App 어댑터가 집계 필드만 명시적으로 복사하고, Deflate + Base64URL로 링크를 만듭니다. 원본 URL·사이트명·IP·개별 시각은 공유 입력을 넘지 않습니다.</p>
        </div>
        <div class="share-boundary" data-reveal>
          <span>LOCAL HISTORY</span><i>FILTER</i><span>AGGREGATES</span><i>ENCODE</i><span>URL · QR · PNG</span>
        </div>
      </div>
    </section>

    <section id="demo" class="pres-section demo-section" data-section>
      <div class="section-heading" data-reveal>
        <span class="eyebrow">INTERACTIVE DEMO</span>
        <h2>실제 계산과 차트를,<br>발표 안에서 직접.</h2>
        <p>개인 기록이 아닌 프로젝트 내 합성 데이터 420건을 사용합니다. 시간대와 요일을 전환해 보세요.</p>
      </div>
      <div data-reveal><DemoAnalytics /></div>
      <div class="demo-cta" data-reveal>
        <p>직접 JSON을 분석하려면 실제 앱으로 이동해 주세요.<br><small>업로드 파일은 브라우저 안에서 읽으며, 외부 조회는 별도 동의 후 시작됩니다.</small></p>
        <a class="presentation-cta" href="./">History Orbit 실행</a>
      </div>
    </section>

    <section id="architecture" class="pres-section architecture-section" data-section>
      <div class="section-heading" data-reveal>
        <span class="eyebrow">UNDER THE HOOD</span>
        <h2>브라우저 안에서 끝나는<br>정적 데이터 파이프라인.</h2>
      </div>
      <div class="architecture-flow" data-reveal>
        <article><span>INPUT</span><strong>JSON File / Drop</strong><small>Takeout · array · history envelope</small></article>
        <i aria-hidden="true" />
        <article><span>HISTORY</span><strong>Parse & Normalize</strong><small>public URL · dedupe · chronology</small></article>
        <i aria-hidden="true" />
        <article class="architecture-branch"><span>LOCAL CORE</span><strong>Visit[]</strong><small>Security · Analytics · Filters</small></article>
        <i aria-hidden="true" />
        <article><span>OPT-IN</span><strong>DNS + GeoIP</strong><small>동의 후 hostname / public IP</small></article>
        <i aria-hidden="true" />
        <article><span>OUTPUT</span><strong>Globe + Insight</strong><small>Three.js · ECharts · anonymous share</small></article>
      </div>
      <div class="architecture-stack" data-reveal>
        <span>Vue 3</span><span>TypeScript</span><span>Vite</span><span>Three.js</span><span>three-globe</span><span>ECharts</span><span>Zod</span><span>Vitest</span><span>Playwright</span>
      </div>
      <p class="architecture-note" data-reveal>백엔드 없음 · 데이터베이스 없음 · 추적 스크립트 없음 · 정적 호스팅</p>
    </section>

    <section id="challenges" class="pres-section challenges-section" data-section>
      <div class="section-heading" data-reveal>
        <span class="eyebrow">CHALLENGES & SOLUTIONS</span>
        <h2>정확성, 복잡성, 프라이버시.<br>세 가지 경계를 설계했습니다.</h2>
      </div>
      <ol class="challenge-list">
        <li data-reveal>
          <span>01 · CHRONOLOGY</span>
          <h3>빠진 이벤트를 임의로 잇지 않기</h3>
          <p>필터·제외·위치 미확인 뒤에도 원본 <code>Visit.order</code>를 유지합니다. 인접성이 확인되지 않으면 아크와 활동 연속성을 만들지 않습니다.</p>
        </li>
        <li data-reveal>
          <span>02 · VISUAL BUDGET</span>
          <h3>전체 계산과 표시량 분리하기</h3>
          <p>입력은 최대 100,000건까지 검사하고 전체 유효 기록으로 통계를 계산합니다. 재생 800건, 전체 아크 400개, 마커 1,500개는 렌더링 예산으로만 적용됩니다.</p>
        </li>
        <li data-reveal>
          <span>03 · PRIVACY BOUNDARY</span>
          <h3>편리한 공유보다 먼저 경계 세우기</h3>
          <p>원본 기록은 브라우저 메모리에 남기고, 공유 어댑터에는 익명 집계만 허용합니다. 외부 DNS·GeoIP·위험 조회는 사용자 동의 전에 실행하지 않습니다.</p>
        </li>
      </ol>
    </section>

    <section id="conclusion" class="pres-section conclusion-section" data-section>
      <div class="conclusion-orbit" aria-hidden="true"><img src="/earth-preview.webp" alt=""><i /><i /></div>
      <div class="conclusion-copy" data-reveal>
        <span class="eyebrow">HISTORY ORBIT</span>
        <h2>Every visit leaves a trace.<br><em>Every trace tells a story.</em></h2>
        <p>하나의 방문 기록에서,<br>하나의 새로운 관점으로.</p>
        <a class="presentation-cta" href="./">프로젝트 시작하기</a>
      </div>
      <footer>
        <span>20243864 장은영</span><span>20261590 김지민</span><span>20261591 김치훈</span>
      </footer>
    </section>
  </main>
</template>
