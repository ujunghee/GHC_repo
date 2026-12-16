# 메인 검색(Report Search) 개발자 이식 가이드

이 문서는 **지금 프로토타입이 보이는 화면·인터랙션을 그대로** 백엔드/운영 코드에 넣기 위한 계약서다.  
개발자용 AI는 이 파일을 기준으로 **파일 단위 복사 → 엔트리 연결 → 동작 검증** 순서로 이식한다.  
임의로 레이아웃·모션·클래스명·sticky 구조를 재구성하지 않는다.

**인터랙션도 그대로 된다.** 단, 아래 조건을 모두 지켜야 한다.

1. `framer-motion`을 설치하고 `AnimatePresence` / `motion.*` / `useReducedMotion` 호출을 유지한다.
2. `motionConfig.ts`를 그대로 가져가고, duration·easing·delay를 컴포넌트에 하드코딩으로 대체하지 않는다.
3. `report-main.css`의 sticky 슬롯·체크·empty·toast CSS를 유지한다.
4. CSS Transition만으로 모션을 “비슷하게” 재구현하지 않는다. (스펙 수치가 달라짐)

→ 라이브러리·버전·트리거별 스펙은 **§0.5**, **§0.6** 참고.

---

## 0. 한 줄 요약

| 항목 | 값 |
| --- | --- |
| 화면 엔트리 | `MainSearchPage` (`src/features/report-search/MainSearchPage.tsx`) |
| 앱 연결 | `src/App.tsx` → `<MainSearchPage onStartChat={startChat} />` |
| UI/모션 소스 | `components/MainSearchSections.tsx`, `components/ReportSearchSections.tsx`, `motionConfig.ts` |
| 스타일 소스 | `solvekdesignsystem-web/css/` (특히 `css/component/report-main.css`, `map-panel.css`) |
| 에셋 소스 | `solvekdesignsystem-web/image/` (Parcel `staticFiles`로 `./image`, `./css` 복사) |
| 모션 라이브러리 | **`framer-motion` ^12.42.2** (필수) |
| 지도 라이브러리 | **`leaflet` ^1.9.4** (필수) |

**필수 원칙:** JS만 옮기고 CSS/클래스를 바꾸면 인터랙션이 깨진다. sticky 슬롯(`height: 0`)·체크박스 폭 애니메이션·빈 화면 말풍선 구조는 CSS와 세트로 유지한다.

---

## 0.5 사용 라이브러리 / 스택 (버전 고정 권장)

소스: `solvek-react/package.json`

### 런타임 필수 (메인 검색 인터랙션)

| 패키지 | 버전 | 어디에 쓰는지 | 대체 가능? |
| --- | --- | --- | --- |
| `react` | `^18.3.1` | UI | 불가 (18 기준) |
| `react-dom` | `^18.3.1` | 마운트 | 불가 |
| **`framer-motion`** | **`^12.42.2`** | **모든 등장/퇴장/체크/패널/CTA/토스트/칩 모션**, `AnimatePresence`, `layout`, `useReducedMotion` | **불가** — CSS만으로 재구현 금지 |
| **`leaflet`** | **`^1.9.4`** | 미니맵·지도 탭 마커/타일/팝업 | 불가 (동일 마커 스펙 유지 시) |

CSS도 함께 로드:

```ts
import "leaflet/dist/leaflet.css";
// + ./css/index.css (디자인 시스템)
```

### 빌드 / 에셋

| 패키지 | 버전 | 역할 |
| --- | --- | --- |
| `parcel` | `^2.12.0` | 번들러 (`npm run dev` / `build`) |
| `parcel-reporter-static-files-copy` | `^1.5.3` | DS `css`·`image`를 `./css`, `./image`로 복사 |
| `typescript` | `^5.5.4` | 타입 |
| `@types/react` / `@types/react-dom` / `@types/leaflet` | package.json 참고 | 타입 |

### 프로젝트에 있으나 메인 Empty에는 현재 미사용

| 패키지 | 버전 | 비고 |
| --- | --- | --- |
| `lottie-react` | `^3.1.2` | Empty는 **PNG 확정**. Lottie로 되돌리지 말 것. (json 에셋은 DS에 남아 있을 수 있음) |
| `swiper` | `^14.0.1` | `ReportSearchSections` 구형 Helper 등. 메인 `MainSearchPage` 플로우의 핵심 인터랙션과는 무관 |

### npm 설치 예시 (이식 쪽 package에 추가)

```bash
npm i react@^18.3.1 react-dom@^18.3.1 framer-motion@^12.42.2 leaflet@^1.9.4
npm i -D @types/leaflet @types/react @types/react-dom
```

**framer-motion import 패턴 (코드와 동일하게):**

```ts
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
```

- `prefers-reduced-motion` → `useReducedMotion() === true`이면 모든 전환 `duration: 0` / initial false.

---

## 0.6 인터랙션 스펙표 (트리거 → 동작 → 수치)

단일 소스: `motionConfig.ts`. 아래 수치를 바꾸면 “지금 화면”과 달라진다.

### A. 페이지 / 헤더 / 검색

| ID | 트리거 | 동작 | 라이브러리·토큰 | 스펙 |
| --- | --- | --- | --- | --- |
| I-01 | 첫 로드 | 스켈레톤 표시 후 콘텐츠 fade-in | `fadeEase` | duration **0.3**, ease `[0.25,0.1,0.25,1]` / 프로토타입 로딩 **1400ms** |
| I-02 | 스켈레톤 블록 | 아래에서 올라오며 등장 | `skeletonEnter` | duration **0.36**, stagger ~0.04~0.07 |
| I-03 | 결과 영역 등장 | results `y:28→0` + opacity | inline + enterRise 계열 | duration **0.48**, delay **0.16**, ease `[0.33,0,0.2,1]` |
| I-04 | 히어로 검색 ↔ 헤더 검색 | 스크롤로 흡수/복귀 | `searchSlide` + 히스테리시스 | tween **0.32s**, ease `[0.33,0,0.2,1]` / ON: `root.top+52` / OFF: `+52+24` |
| I-05 | 히어로 raised | opacity만 0 (y 변환 금지) | `motion.form` | bounce 방지 필수 |
| I-06 | 히어로 최초 진입 | 보더 conic spin | CSS `@keyframes report-search-border-spin` | **1.1s** ease-out, `.is-enter` |
| I-07 | 검색 제출/리셋 점프 | 모션 끄고 top=0 | `skipSearchMotionRef` | 더블 rAF 후 모션 재개 |

### B. 필터 / 칩

| ID | 트리거 | 동작 | 토큰 | 스펙 |
| --- | --- | --- | --- | --- |
| I-10 | 피커 열기/닫기 | height collapse | `collapseEase` | **0.24s** |
| I-11 | 적용 필터 바 | height 0→auto, mb 0→32 | `appliedBarEase` | **0.28s** |
| I-12 | 칩 추가 | 위에서 드롭 | `appliedChipIn` | **0.22s**, y -12→0, scale 0.94→1 |
| I-13 | 칩 제거 | 축소 fade | `appliedChipOut` | **0.16s** |
| I-14 | 새 칩 | `is-fresh` | — | **700ms** |

### C. 리스트 / 체크 / 선택 한도

| ID | 트리거 | 동작 | 토큰 | 스펙 |
| --- | --- | --- | --- | --- |
| I-20 | 행 등장 | opacity + y | `enterRiseItem` | **0.4s**, delay `0.2 + min(i,8)*0.045` |
| I-21 | 1건 이상 선택 | 전 행 체크 슬롯 오픈 | `listCheckSlot` | width **0→32**, **0.22s** — **제목만** 밀림 |
| I-22 | 체크 박스 등장 | opacity + scale spring | `listCheckIn` + `listCheckScaleIn` | delay **0.05**; spring stiffness **520**, damping **12**, mass **0.55** |
| I-23 | 선택/해제 색 | bg `#CFD4DB` ↔ `#1A76FF` | `listCheckToggle` | **0.28s** |
| I-24 | 선택 모드 종료 | 슬롯·박스 퇴장 | `listCheckExit` + slot | exit **0.14s** |
| I-25 | 최대 2건 | `MAX_SELECTED_REPORTS=2` | — | 3번째 시도 시 추가 안 함 |
| I-26 | 한도 초과 | 상단 토스트 | `toastIn`/`toastOut` | in **0.32s** y -28→0; out **0.22s**; 표시 **2400ms**; 카피 `최대 2 건만 비교 가능해요` |
| I-27 | 무한 스크롤 | +10건 | IntersectionObserver | 최초 20, rootMargin **120px**, 로딩 딜레이 **550ms** |

### D. 선택 패널 / CTA / 포커스 스크롤

| ID | 트리거 | 동작 | 토큰 | 스펙 |
| --- | --- | --- | --- | --- |
| I-30 | 선택 ≥1 | 패널 등장 | `selectedPanelIn` | **0.28s**, y 20→0 |
| I-31 | 패널 타이틀 | 먼저 등장 | `selectedTitleIn` | **0.24s**, delay **0.02** |
| I-32 | 패널 아이템 | 타이틀 후 stagger | `selectedChipIn` + `selectedChipInDelay` | item **0.24s**; 첫 선택 delay **0.22** + `i*0.05` |
| I-33 | 아이템 제거 | fade/scale out | `selectedChipOut` | **0.16s** |
| I-34 | 패널 퇴장 | | `selectedPanelOut` | **0.2s** |
| I-35 | 선택 ≥1 | 하단 CTA | `chatBarIn`/`Out` | in **0.32s** (btn y 16 + scale 0.96); out **0.2s** |
| I-36 | 패널 제목 클릭 | 리스트 행으로 스크롤 | 수동 scrollTo | offset **헤더 52px**; `scrollIntoView` 금지; smooth(감쇠모션 off면 auto) |
| I-37 | sticky 배치 | 문서 흐름 안 유지 | CSS | selected: `top: calc(52px + 40px)`, height 0; chat: `top: calc(100vh - 151px)`, bar height **151px** |

### E. Empty / 지도

| ID | 트리거 | 동작 | 스펙 |
| --- | --- | --- | --- |
| I-40 | 0건 | Empty fade+rise | `fadeEase` 0.3s; 아이콘 PNG **109×109**; bubble + `empty-bubble-tail.svg` |
| I-41 | kind | `not-found` / `no-match` / `error` | 키워드 있으면 not-found, 필터만이면 no-match |
| I-42 | 미니맵 마커 | Leaflet `L.icon` | `report.svg` **24×24**, class `report-map-marker` |
| I-43 | 지도 탭 마커 | Leaflet | `report.svg` **26×26**, drop-shadow CSS |
| I-44 | 마커 hover | CSS | translateY -0.2rem + shadow 강화 (`map-panel.css`) |

### F. 접근성 / 포커스

| ID | 트리거 | 동작 |
| --- | --- | --- |
| I-50 | Tab | `.report-main.is-keyboard` → outline 표시 |
| I-51 | pointerdown | 클래스 제거 (마우스에선 링 숨김) |
| I-52 | reduced-motion | 위 모든 framer 전환 duration 0 |

---

## 1. 이식 체크리스트 (그대로 따라하기)

1. **의존성 설치 (§0.5)**
   - 필수: `react`, `react-dom`, **`framer-motion@^12.42.2`**, **`leaflet@^1.9.4`**
   - Empty를 Lottie로 바꾸지 말 것 (`lottie-react`는 메인 Empty 미사용)
2. **폴더 통째 복사**
   - `solvek-react/src/features/report-search/` 전체 (`motionConfig.ts` 포함)
   - (채팅 연결까지 필요하면) `solvek-react/src/features/report-chat/` 전체
3. **디자인 시스템 CSS/이미지 연결**
   - `solvekdesignsystem-web/css` → 런타임 `./css`
   - `solvekdesignsystem-web/image` → 런타임 `./image`
   - 엔트리에서 `./css/index.css` 로드 + `leaflet/dist/leaflet.css`
4. **라우트/페이지에 `MainSearchPage` 마운트**
   - `onStartChat(ids: number[])` 만 실제 챗 진입으로 교체
5. **데이터만 교체**
   - 목록: `data.ts` / `reports-source.json` → API
   - 지도 좌표: `v1Api.ts`의 `fetchReportsWithGeo` → API
   - **UI 컴포넌트 시그니처·클래스·모션 토큰은 유지**
6. **§0.6 인터랙션 스펙 + §11 시나리오 전부 통과**

---

## 2. 파일 맵 (어디서 무엇을 쓰는가)

```
report-search/
├── MainSearchPage.tsx          # 페이지 상태·레이아웃 조립 (여기서 시작)
├── motionConfig.ts             # 모션 duration/easing 단일 소스 (수정 시 전역 영향)
├── data.ts                     # 목 데이터·suggestions
├── reports-source.json         # 보고서 카탈로그 스냅샷
├── region-tree.json            # 지역 캐스케이드 트리
├── types.ts                    # Report 등 타입
├── v1Api.ts                    # 지도/좌표 API, VWorld 타일
├── searchUtils.ts              # 검색 유틸
└── components/
    ├── MainSearchSections.tsx  # 헤더·히어로·필터·리스트·선택패널·CTA·토스트·미니맵
    ├── ReportSearchSections.tsx# EmptyState (로봇 PNG + 말풍선)
    └── V1MapEmbed.tsx          # 홈→지도 탭 전체 지도
```

**스타일 (디자인 시스템 — 삭제/재작성 금지 대상):**

| CSS | 역할 |
| --- | --- |
| `solvekdesignsystem-web/css/component/report-main.css` | 메인 검색 전용 레이아웃·sticky·empty·toast·체크·스켈레톤 |
| `solvekdesignsystem-web/css/component/map-panel.css` | `.report-map-marker` drop-shadow / hover |
| `solvekdesignsystem-web/css/index.css` | 토큰·공통·컴포넌트 진입점 |
| 기타 `css/component/*`, `css/uikit/*`, `css/tokens/*` | 버튼·칩·메타태그 등 |

**에셋 (경로를 바꾸면 깨짐 — 상대경로 `./image/...` 유지):**

| 경로 | 용도 |
| --- | --- |
| `./image/robot-ani.gif` | 헤더 로고 |
| `./image/icon/default/report.svg` | 지도 마커 |
| `./image/icon/default/geoai-robot-error.png` | Empty `error` |
| `./image/icon/default/geoai-robot-report.png` | Empty `not-found` |
| `./image/icon/default/geoai-robot-filter.png` | Empty `no-match` |
| `./image/icon/default/empty-bubble-tail.svg` | Empty 말풍선 꼬리 |
| `./image/icon/generated/sticky-note-text.svg` | 선택 패널 아이템 |
| `./image/icon/generated/toast-alert.svg` | 2건 초과 토스트 |
| `./image/icon/generated/location.svg` | 리스트 “지도 연동” 태그 |
| `./image/icon/generated/search-gradient.svg` 등 | 검색 아이콘 |

---

## 3. 엔트리 연결 (App)

현재 프로토타입:

```tsx
// src/App.tsx
import { MainSearchPage } from "./features/report-search/MainSearchPage";

const startChat = (reportIds: number[]) => {
  if (reportIds.length === 0) return;
  // → 실제 라우터/채팅 페이지로 교체
};

return <MainSearchPage onStartChat={startChat} />;
```

`MainSearchPage` props:

| prop | 타입 | 의미 |
| --- | --- | --- |
| `onStartChat?` | `(ids: number[]) => void` | 하단 “N 건 채팅하기” 클릭 시 선택 ID 전달 |

페이지 루트 마크업 계약:

```tsx
<main className="report-main" ref={scrollRef}>
  {/* SelectionLimitToast, MainHeader, hero/layout 또는 map */}
</main>
```

- 스크롤 컨테이너는 **반드시** `.report-main` 이다 (`html/body/#root`는 overflow hidden).
- sticky 헤더/슬롯/포커스 스크롤이 전부 이 ref를 기준으로 동작한다.

---

## 4. 페이지 DOM 골격 (클래스 순서 유지)

`view === "home"` 이고 로딩이 끝난 뒤의 구조:

```html
<main class="report-main">
  <!-- fixed toast -->
  <header class="report-main-header">...</header>

  <section class="report-main-hero">
    <h1>대화할 조사보고서를 선택하거나 찾아보세요</h1>
    <div class="report-main-search-anchor">
      <form class="report-main-search">...</form>
    </div>
  </section>

  <div class="report-main-layout">
    <aside class="report-main-facets">...</aside>

    <section class="report-main-results">
      <!-- ★ sticky slots: 문서 흐름에서 height:0, 결과는 밀지 않음 -->
      <div class="report-main-selected-slot">
        <aside class="report-main-selected">...</aside>
      </div>
      <div class="report-main-chat-slot">
        <div class="report-main-chat-bar">
          <button class="blue-button-48">N 건 채팅하기</button>
        </div>
      </div>

      <div class="report-main-applied-wrap">...</div>
      <div class="report-main-result-header">총 N 건 + SortSelect</div>
      <ul class="report-main-list">...</ul>
      <!-- 또는 EmptyState -->
    </section>
  </div>
</main>
```

**금지:** CTA/선택 패널을 `results` 밖으로 빼거나 `position: fixed`만으로 재구현하지 말 것.  
현재는 **results 안 sticky + height:0 슬롯**으로 뷰포트 하단/우측에 붙는다.

---

## 5. 섹션별 상세 계약

### 5.1 헤더 (`MainHeader`)

**파일:** `MainSearchSections.tsx` → `MainHeader`, `BrandLogo`

| 동작 | 구현 요약 |
| --- | --- |
| sticky | CSS `.report-main-header { top:0; height:52px; z-index:2000 }` |
| 홈/지도 탭 | `view: "home" \| "map"`, `aria-current` |
| 헤더 검색 등장 | 히어로 검색이 헤더 하단선에 겹치면 `showSearch=true` |
| 히스테리시스 | ON: `anchor.top <= root.top + 52` / OFF: `<= root.top + 52 + 24` |
| 검색 모션 | `searchSlide` (y 12→0). 히어로는 **opacity만** (y 금지 — bounce 방지) |
| 검색 실행 시 점프 | `jumpToTopWithoutMotion`: 모션 끄고 scrollTop=0 후 다시 켬 |

키보드 포커스 링:

- Tab → `.report-main.is-keyboard`
- pointerdown → 클래스 제거
- CSS는 `is-keyboard`일 때만 outline 표시

### 5.2 히어로 검색 (`HeroSearch`)

| 항목 | 값 |
| --- | --- |
| 클래스 | `.report-main-search` + 최초 `.is-enter` (보더 spin) |
| raised | 헤더로 올라간 뒤 `opacity:0`, `pointer-events:none`, input `tabIndex=-1` |
| placeholder | `“키워드 1”, “키워드 2”` |

### 5.3 검색 도우미 / 패싯 (`FacetedFilters`)

| 항목 | 값 |
| --- | --- |
| 필터 키 | `region`, `type`, `era` |
| 적용 방식 | 사이드에서 pending → 적용 시 `onApply(filters)` |
| 지역 | `region-tree.json` 캐스케이드 + 주소 검색 패널 + 미니맵 |
| 미니맵 마커 | `report.svg`, **iconSize `[24,24]`**, class `report-map-marker` |

### 5.4 적용 필터 칩 (`AppliedFilters`)

| 동작 | 값 |
| --- | --- |
| 등장 | height 0→auto, `marginBottom: 32`, `appliedBarEase` |
| 칩 | 위에서 떨어짐 `appliedChipIn` / 제거 `appliedChipOut` |
| 새 칩 | `is-fresh` 700ms |
| 클릭 | 해당 칩 제거 / 초기화는 전체 필터 리셋 |

### 5.5 결과 헤더 + 정렬

- `총 N 건` (`aria-live="polite"`)
- `SortSelect`: `newest` | `oldest` | `title`

### 5.6 리스트 + 체크박스 (`ReportList`) — 핵심

**선택 모드**

- `selected.length > 0` 이면 `selecting=true`
- 모든 행 제목 앞에 체크 슬롯이 **동시에** 열린다

**체크 애니메이션 (제목만 밀림 — 요약/태그는 그대로)**

```
.report-main-row-title
  └─ .report-main-row-check  (width 0 → 32, listCheckSlot)
       └─ .report-main-row-check-box (opacity+scale spring, 선택시 #1A76FF / 미선택 #CFD4DB)
  └─ 제목 텍스트
```

- 체크는 **제목 flex row 안**에만 있다. summary/tags에 padding-left를 주지 않는다.
- 색 토글: `listCheckToggle`
- 퇴장: `listCheckExit` + 슬롯 width 0

**선택 한도**

- `MAX_SELECTED_REPORTS = 2`
- 3번째 시도 → 선택 추가 없음 + `SelectionLimitToast` (“최대 2 건만 비교 가능해요”, 2400ms)
- 토스트 모션: `toastIn` / `toastOut`, 위치 fixed `top:64px; left:50%; x:-50%`

**하이라이트**

- `keyword` + `activeTerms`(필터 칩 값) → `<mark>` (CSS: 배경 투명, `color: blue-500`)

**지도 연동 태그**

- `fetchReportsWithGeo`로 sourceId 매칭 시 `meta-tag--map` + location.svg
- 라벨: `지도 연동`

**무한 스크롤**

- 최초 20건, 이후 IntersectionObserver로 +10 (`rootMargin: 120px`, 딜레이 550ms)

**행 등장 모션**

- `enterRiseItem`, delay `0.2 + min(index,8)*0.045`

### 5.7 선택 패널 (`SelectedReportsPanel`)

**레이아웃 CSS (건드리면 깨짐)**

```css
.report-main-selected-slot {
  position: sticky;
  top: calc(52px + 40px);
  height: 0;
  pointer-events: none;
}
.report-main-selected {
  position: absolute;
  left: calc(100% + 21px); /* results 오른쪽 밖 */
  width: 140px;
  pointer-events: auto;
}
```

반응형:

- `≤1480px`: slot `fixed; bottom:170px; right:16px`
- `≤900px`: 숨김

**모션 순서 (반드시 유지)**

1. 패널 본체 `selectedPanelIn` (opacity + y)
2. 타이틀 `selectedTitleIn` (delay 0.02)
3. 아이템: 첫 선택 시 `selectedChipInDelay = 0.22` 이후 stagger  
   (`reports.length <= 1` 일 때 delay = 0.22 + index*0.05, 그 외 0.04 + …)

**클릭 → 리스트 포커스**

1. 아이템 메인 버튼 → `onFocus(id)` → 페이지 `focusReportId`
2. `ReportList`가 `data-report-id` 행을 찾고
3. 가상 스크롤(visibleCount) 밖이면 `setVisibleCount(index+1)` 후 재시도
4. 스크롤: **scrollIntoView 금지**. 수동 계산  
   `root.scrollTop + row.top - root.top - 52` (헤더 52px)
5. `onFocused()`로 focusId 클리어

### 5.8 채팅 CTA (`ChatStartBar`)

**레이아웃 CSS**

```css
.report-main-chat-slot {
  position: sticky;
  top: calc(100vh - 151px);
  height: 0;
  pointer-events: none;
}
.report-main-chat-bar {
  height: 151px;
  padding: 79px 0 24px;
  /* 하단 그라데이션 ::before */
}
.report-main-chat-bar button {
  width: 240px;
  pointer-events: auto;
  background: var(--blue-500); /* common.css button inherit 덮어쓰기 필수 */
}
```

- `count > 0` 일 때만 표시
- 라벨: `{count} 건 채팅하기`
- 모션: `chatBarIn` / `chatBarOut`
- 클릭: `onStartChat(selected)`

**금지:** `bottom: calc(...)` 뷰포트 fixed로 바꾸지 말 것. results 내부 sticky가 스펙이다.

### 5.9 EmptyState

**파일:** `ReportSearchSections.tsx` → `EmptyState`

| kind | 언제 | 아이콘 | 타이틀 |
| --- | --- | --- | --- |
| `not-found` | 키워드 검색 0건 | `geoai-robot-report.png` | `“{query}” 를 찾을 수 없습니다` |
| `no-match` | 필터만으로 0건 | `geoai-robot-filter.png` | `선택한 조건에 맞는 보고서가 없어요` |
| `error` | API 실패 시(연결 시 사용) | `geoai-robot-error.png` | `콘텐츠를 불러오지 못했어요` |

마크업 계약:

```html
<section class="report-main-empty">
  <div class="report-main-empty-figure">
    <div class="report-main-empty-hero">
      <div class="report-main-empty-bubble">
        <p class="report-main-empty-title">...</p>
        <img class="report-main-empty-bubble-tail" src="./image/icon/default/empty-bubble-tail.svg" />
      </div>
      <img class="report-main-empty-icon" width="109" height="109" />
    </div>
    <p class="report-main-empty-desc">...</p>
  </div>
  <!-- not-found: suggestions 버튼들 / error: 다시 시도 -->
</section>
```

- 아이콘 **109×109** 고정
- Lottie 쓰지 말고 **PNG** 유지 (현재 확정)
- suggestions 소스: `data.ts`의 `suggestions`

페이지 분기 (`MainSearchPage`):

```tsx
kind={keyword.trim() ? "not-found" : "no-match"}
```

### 5.10 스켈레톤 (`SearchSkeleton`)

- 프로토타입: 마운트 후 1400ms → 실데이터
- API 연결 시: request pending과 동일한 UI로 교체
- 블록 등장: `skeletonEnter` stagger

### 5.11 지도 탭 (`V1MapEmbed`)

| 항목 | 값 |
| --- | --- |
| 타일 | VWorld (`v1Api.VWORLD_BASE`) |
| 마커 | `./image/icon/default/report.svg` |
| 크기 | **iconSize `[26, 26]`**, anchor `[13,13]` |
| className | `report-map-marker` |
| 그림자 | CSS `filter: drop-shadow(0 2px 3px rgba(26,30,35,.18))` |

미니맵(패싯 안)은 **24×24**, 풀맵/챗맵은 **26×26** — 섞지 말 것.

---

## 6. 상태 모델 (페이지)

`MainSearchPage`가 소유하는 상태:

| state | 역할 |
| --- | --- |
| `loading` | 스켈레톤 |
| `view` | `"home"` \| `"map"` |
| `query` / `keyword` | 입력 vs 확정 검색어 |
| `filters` | `{ region, type, era: string[] }` |
| `sort` | 정렬 |
| `selected` | 선택 ID[] (최대 2) |
| `focusReportId` | 선택 패널 → 리스트 스크롤 |
| `limitToast` | 한도 토스트 |
| `headerSearch` / `searchMotion` | 헤더 검색 표시·모션 억제 |

필터 변경 시 목록에서 사라진 선택은 자동 제거 (`useEffect` on `shownReports`).

---

## 7. motionConfig.ts — 복사 필수 토큰

파일을 **그대로** 가져간다. 트리거별 수치·동작은 **§0.6 인터랙션 스펙표**가 계약이다.  
여기 export는 §0.6의 토큰 이름과 1:1로 대응한다.

| export | 용도 | §0.6 |
| --- | --- | --- |
| `searchSlide` | 헤더/히어로 검색 전환 0.32s | I-04 |
| `listCheckSlot` | 체크 폭 0→32 | I-21 |
| `listCheckIn` / `listCheckScaleIn` / `listCheckToggle` / `listCheckExit` | 체크 박스 | I-22~24 |
| `appliedBarEase` / `appliedChipIn` / `appliedChipOut` | 적용 필터 | I-11~13 |
| `selectedPanelIn` / `Out` / `selectedTitleIn` / `selectedChipIn` / `selectedChipInDelay=0.22` | 선택 패널 | I-30~34 |
| `chatBarIn` / `chatBarOut` | CTA | I-35 |
| `toastIn` / `toastOut` | 한도 토스트 | I-26 |
| `enterRise` / `enterRiseItem` | 결과/행 등장 | I-03, I-20 |
| `fadeEase` / `collapseEase` | 페이드·접기 | I-01, I-10, I-40 |
| `tapScale` | 버튼 탭 scale 0.98 | Empty/버튼 |
| `skeletonEnter` | 스켈레톤 | I-02 |

모든 모션은 `useReducedMotion()`이면 duration 0 / 애니메이션 스킵 (I-52).

---

## 8. API 교체 지점 (UI는 유지)

| 현재 | 교체 |
| --- | --- |
| `reportData` (`reports-source.json`) | 검색/목록 API 응답 → 동일 shape로 매핑 |
| `fetchReportsWithGeo` (`v1Api.ts`) | 좌표 있는 보고서 API |
| `region-tree.json` | 지역 트리 API |
| `loading` 1.4s 타이머 | 실제 pending |
| `V1_ORIGIN` | 환경변수 베이스 URL |

**Report shape (최소):**

```ts
{
  id: number;
  sourceId: string;
  title: string;
  summary: string;
  year: string | number;
  tags: string[];
  // 기타 필드 유지 가능
}
```

리스트의 “지도 연동”은 `sourceId` ↔ geo API `id` 매칭.

---

## 9. CSS 동기화 규칙

- **소스 of truth:** `solvekdesignsystem-web/css/...`
- Parcel `staticFiles`가 빌드 시 `dist/css`, `dist/image`로 복사
- React만 수정하고 DS CSS를 안 맞추면 sticky/empty/marker가 어긋남
- `report-main.css`의 sticky 슬롯·empty·toast·check 블록을 재발명하지 말 것

---

## 10. AI 이식 시 Do / Don’t

### Do

- `report-search` 폴더 + DS css/image를 세트로 옮긴다
- 클래스명 `report-main-*`를 그대로 쓴다
- 선택 패널/CTA를 `report-main-results` **안** sticky 슬롯에 둔다
- 체크박스는 제목 옆 width 애니메이션만 사용한다
- Empty는 PNG 109px + bubble + tail SVG
- 포커스 스크롤은 headerOffset **52** 수동 계산
- 마커는 `report.svg` + `report-map-marker` drop-shadow

### Don’t

- CTA를 `position:fixed; bottom:…`로 재구현
- 체크 시 summary/tags에 padding-left 추가
- Empty를 Lottie로 되돌리기 / 아이콘 크기 임의 변경
- `scrollIntoView`로 선택 패널 포커스 구현
- motion 값을 컴포넌트에 하드코딩 (반드시 `motionConfig`)
- `solvekdesignsystem-web/CLAUDE.md`, `README.md` 삭제

---

## 11. 검증 시나리오 (배포 전)

1. 첫 진입: 스켈레톤 → 히어로+필터+리스트 등장
2. 스크롤: 히어로 검색이 헤더로 흡수 / 다시 스크롤 업 시 복귀 (히스테리시스)
3. 검색어 제출: 상단 점프, 헤더 검색 깜빡임(모션) 없음
4. 필터 적용: 칩 바 높이 애니메이션 + 리스트 건수 갱신
5. 1건 선택: 모든 행 체크 슬롯 열림(제목만 밀림), 우측 선택 패널 타이틀→아이템 순 등장, 하단 CTA 등장
6. 2건 선택: 패널 아이템 추가 모션, CTA “2 건 채팅하기”
7. 3건 시도: 토스트만, 선택 유지 2건
8. 선택 패널 제목 클릭: 해당 행이 헤더 아래 52px 여유 두고 스크롤
9. 선택 해제 전부: 체크 슬롯·패널·CTA 퇴장
10. 키워드 0건: robot-report Empty + suggestions
11. 필터만 0건: robot-filter Empty
12. 지도 탭: report.svg 26px 마커 + 그림자
13. 패싯 미니맵: 24px 마커
14. `prefers-reduced-motion`: 모션 사실상 없음
15. CTA 클릭: `onStartChat`에 선택 ID 전달

---

## 12. Claude AI 전용 작업 가이드

개발자가 **Claude**(claude.ai / Claude Code / Cursor에서 Claude 모델)로 이식할 때 쓰는 절차다.  
Claude는 설명을 잘해도 **마크업·모션을 “개선”하려는 경향**이 있으므로, 아래를 **프로젝트 규칙 + 첫 메시지**에 고정한다.

### 12.1 Claude에게 맡기기 전 (사람)

1. 이 파일 `DEV_INTEGRATION_GUIDE.md`를 레포에 둔다.
2. 가능하면 아래 **§12.3 `CLAUDE.md` 조각**을 이식 대상 레포 루트(또는 `report-search` 폴더)에 추가한다.  
   Claude Code / Cursor는 대화 시작 시 이 파일을 우선 읽는다.
3. 첨부(또는 `@` 참조) 최소 세트:
   - `DEV_INTEGRATION_GUIDE.md` (이 문서)
   - `motionConfig.ts`
   - `MainSearchPage.tsx`
   - `components/MainSearchSections.tsx`
   - `components/ReportSearchSections.tsx` (EmptyState)
   - `solvekdesignsystem-web/css/component/report-main.css`
4. 한 번에 “전부 다시 짜줘” 하지 말고, **§12.4 단계 프롬프트** 순서로 돌린다.

### 12.2 Claude에게 못 하게 할 것 (환각 방지)

Claude가 자주 하는 실수 — **명시적으로 금지**한다.

| 금지 | 이유 |
| --- | --- |
| CSS transition으로 framer-motion 대체 | §0.6 수치·시퀀스가 깨짐 |
| sticky CTA를 `position: fixed; bottom`으로 “정리” | 레이아웃 계약 위반 (I-37) |
| 체크 시 row 전체 padding | 요약/태그가 같이 밀림 (I-21) |
| Empty를 Lottie/`lottie-react`로 교체 | PNG 109px 확정 (I-40) |
| `scrollIntoView`로 포커스 스크롤 | headerOffset 52 수동 계산 필수 (I-36) |
| “더 깔끔한” 클래스명/구조 리팩터 | DS CSS와 클래스 계약이 어긋남 |
| 없는 API·파일을 추측해 생성 | 가이드 §8 지점만 교체 |
| `solvekdesignsystem-web/CLAUDE.md` 무시/삭제 | DS 토큰·컴포넌트 규칙 유지 |

### 12.3 이식 레포에 넣을 `CLAUDE.md` 조각 (복붙)

아래를 이식 프로젝트의 `CLAUDE.md`(또는 `.claude/instructions`)에 **그대로** 넣는다.

```md
# 조사보고서 메인 검색 UI — Claude 규칙

이 기능은 디자인 프로토타입을 **픽셀·인터랙션 동일**하게 이식하는 작업이다.
창작/개선이 아니라 **복제 + API 연결**이다.

## 읽을 문서 (순서 고정)
1. `DEV_INTEGRATION_GUIDE.md` — 전체 계약 (§0.5 라이브러리, §0.6 인터랙션 I-01~I-52)
2. `motionConfig.ts` — 모션 수치 단일 소스 (수정·인라인 하드코딩 금지)
3. `MainSearchPage.tsx` + `components/MainSearchSections.tsx` + EmptyState
4. `report-main.css` (디자인 시스템) — sticky/empty/toast/check

## 필수 라이브러리
- framer-motion ^12.42.2 (AnimatePresence, motion, useReducedMotion)
- leaflet ^1.9.4 + leaflet.css
- react ^18.3.1
Empty 상태에는 lottie-react를 쓰지 않는다. PNG 아이콘만 사용.

## 작업 원칙
- 클래스명 `report-main-*` 유지
- 선택 패널·채팅 CTA는 `.report-main-results` 안 sticky height:0 슬롯 유지
- API는 data / v1Api / loading 지점만 교체
- §0.6 스펙 수치 변경 금지
- 응답 끝에 §11 검증 + 건드린 I-ID 목록을 체크리스트로 보고

## 하지 말 것
- framer-motion → CSS 재구현
- fixed bottom CTA
- scrollIntoView 포커스
- Empty Lottie화
- 임의 리팩터/이름 변경
```

### 12.4 Claude 단계별 프롬프트 (복붙)

**Step 0 — 컨텍스트 고정 (매 새 대화 첫 메시지)**

```
역할: 조사보고서 메인 검색 UI 이식. 창작 금지, 프로토타입 복제 + API 연결만.

반드시 읽고 따르기:
@DEV_INTEGRATION_GUIDE.md
특히 §0.5 라이브러리, §0.6 인터랙션 스펙, §10 Do/Don’t, §12 Claude 규칙.

확인 질문 없이, 가이드와 충돌하는 “개선”은 하지 마.
이해했으면 §1 체크리스트만 요약하고 Step 1을 기다려.
```

**Step 1 — 의존성·파일 배치**

```
§1 체크리스트 1~3만 수행해.
- framer-motion, leaflet 버전을 package에 맞추고
- report-search 폴더·css·image 경로를 가이드대로 연결해.
끝나면 변경 파일 목록만 보고해. UI 리팩터 금지.
```

**Step 2 — 페이지 마운트**

```
MainSearchPage를 라우트/페이지에 연결해.
onStartChat(ids)만 우리 챗 진입으로 연결.
DOM 골격(§4)·클래스명은 가이드와 동일해야 해.
```

**Step 3 — API만 교체**

```
§8 API 교체 지점만 수정해.
- 목록: reportData → 우리 검색 API (Report shape 유지)
- 좌표: fetchReportsWithGeo → 우리 geo API
- loading 1.4s 타이머 → 실제 pending
모션/CSS/클래스/컴포넌트 구조는 건드리지 마.
```

**Step 4 — 인터랙션 검증 보고**

```
§0.6 I-01~I-52와 §11 시나리오를 기준으로
구현이 가이드와 같은지 항목별 PASS/FAIL로 보고해.
FAIL이면 가이드 수치로 되돌려 수정해. 새로운 모션 제안 금지.
```

### 12.5 한 방에 시킬 때 (짧은 통합 프롬프트)

대화가 하나뿐일 때만 사용. 가능하면 §12.4 단계를 권장.

```
너는 조사보고서 메인 검색 UI를 이식한다. 창작·리팩터·모션 재구현 금지.

단일 진실 소스:
- DEV_INTEGRATION_GUIDE.md (§0.5, §0.6 I-01~I-52, §12)
- MainSearchPage.tsx, MainSearchSections.tsx, ReportSearchSections.tsx, motionConfig.ts
- solvekdesignsystem-web/css/component/report-main.css

필수: framer-motion ^12.42.2, leaflet ^1.9.4, react ^18.3.1

할 일:
1) 폴더·CSS/image·엔트리 연결
2) onStartChat만 우리 라우트로
3) data/v1Api/loading만 API로 교체
4) sticky CTA/체크/Empty PNG/포커스 스크롤 52px 유지

끝나면 §11 + §0.6 ID별 PASS/FAIL 보고.
```

### 12.6 Claude Code 팁

- 워크트리에서 `CLAUDE.md`(§12.3)를 먼저 두기
- `@DEV_INTEGRATION_GUIDE.md`를 매 세션 첫 턴에 첨부
- “모션이 어색한데 바꿔줘” 요청이 와도 Claude에게 **가이드 수치로만 맞추라**고 재지시
- DS 토큰/버튼 등 공통 UI는 `solvekdesignsystem-web/CLAUDE.md`도 함께 참조
- 긴 파일은 통째 재생성보다 **검색 후 최소 diff**를 요청 (“이 함수만 수정”)

### 12.7 일반 AI용 짧은 템플릿 (Claude 외)

```
너는 조사보고서 메인 검색 UI를 이식한다.
단일 진실 소스: DEV_INTEGRATION_GUIDE.md (§0.5, §0.6, §10, §11)
필수: framer-motion ^12.42.2, leaflet ^1.9.4
규칙: 모션/클래스/sticky 재구현 금지. API는 data/v1Api/loading만.
끝나면 §11 + I-ID PASS/FAIL 보고.
```

---

## 13. 관련 화면

- 채팅 UI: `src/features/report-chat/` (`ChatPage`, `MapPanel` 마커 26px 동일 규칙)
- 메인↔채팅 연결: `App.tsx`의 `startChat` / `onBack`

이 가이드는 **메인 검색 화면**이 1순위다. 채팅은 동일 디자인 시스템·마커 규칙을 따른다.
