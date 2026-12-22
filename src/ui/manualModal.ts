import { APP_VERSION } from '../version';
import { $, escapeHtml } from '../utils/dom';

/** 사용자 관점 3탭 인터랙티브 사용설명서 (수동 내부 상쇄 정책 반영 + 잠금 무결성 마커 유지) */
export function buildManualModalHtml(): string {
  return `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col">
      <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-teal-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm text-base font-extrabold">📖</div>
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-sm sm:text-base font-extrabold tracking-tight text-slate-900">사용설명서 및 빠른 해결 가이드</h3>
              <span id="manualVerBadge" class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">v${escapeHtml(APP_VERSION)}</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5 truncate">처음 쓰는 분도 3분 만에 따라 하는 실무 절차 · 원인 추론 활용법 · FAQ</p>
          </div>
        </div>
        <button type="button" data-close-modal="manualModal" class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-800 text-sm font-bold flex items-center justify-center transition flex-shrink-0">✕</button>
      </div>

      <div class="px-5 pt-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto">
        <button type="button" data-manual-tab="start" class="px-3.5 py-2 rounded-t-xl border-b-2 border-blue-600 bg-white text-blue-700 text-xs font-extrabold whitespace-nowrap transition">🚀 1. 3분 빠른 시작</button>
        <button type="button" data-manual-tab="smart" class="px-3.5 py-2 rounded-t-xl border-b-2 border-transparent text-slate-500 hover:text-slate-800 text-xs font-bold whitespace-nowrap transition">💡 2. 원인 추론 · 단축키</button>
        <button type="button" data-manual-tab="guide" class="px-3.5 py-2 rounded-t-xl border-b-2 border-transparent text-slate-500 hover:text-slate-800 text-xs font-bold whitespace-nowrap transition">📋 3. 대조 기준 · FAQ · 보안</button>
      </div>

      <div class="p-5 space-y-4 max-h-[68vh] overflow-y-auto bg-slate-50/80 text-slate-700 leading-relaxed text-xs">

        <!-- TAB 1: 3분 빠른 시작 -->
        <div data-manual-panel="start" class="space-y-4">
          <div id="manualLockedMarker" data-manual-lock="v1" class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-extrabold">핵심 흐름</span>
                <h4 class="text-xs font-extrabold text-slate-900">매월 반복 점검 3단계 워크플로우</h4>
              </div>
              <span class="text-[11px] text-slate-400">엑셀 원본은 절대 수정되지 않습니다</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
              <div class="p-3 rounded-xl border border-blue-100 bg-blue-50/40 space-y-1">
                <div class="flex items-center gap-1.5 font-extrabold text-blue-900"><span class="w-5 h-5 rounded-md bg-blue-600 text-white text-[10px] flex items-center justify-center">1</span>파일 올리기</div>
                <p class="text-slate-600 leading-relaxed"><b>A(내부 각계정원장)</b>와 <b>B(이지바로·RCMS)</b> 엑셀/CSV를 드래그합니다. 여러 파일을 함께 올려도 자동 합산되며 프리셋이 자동 선택됩니다.</p>
              </div>
              <div class="p-3 rounded-xl border border-emerald-100 bg-emerald-50/40 space-y-1">
                <div class="flex items-center gap-1.5 font-extrabold text-emerald-900"><span class="w-5 h-5 rounded-md bg-emerald-600 text-white text-[10px] flex items-center justify-center">2</span>비목 확인 &amp; 대조</div>
                <p class="text-slate-600 leading-relaxed">특수문자·공백·1~2글자 차이는 자동 보정됩니다. 남은 항목만 추천 팝업에서 확인한 뒤 <b>[▶ 대조 실행]</b>을 누릅니다.</p>
              </div>
              <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/90 space-y-1">
                <div class="flex items-center gap-1.5 font-extrabold text-slate-900"><span class="w-5 h-5 rounded-md bg-slate-700 text-white text-[10px] flex items-center justify-center">3</span>추론 조치 · 저장</div>
                <p class="text-slate-600 leading-relaxed"><b>💡 원인 추론 배지</b>를 클릭해 원클릭 매칭·상쇄·메모 입력 후 <b>[📊 엑셀 보고서 저장]</b>(5시트) 또는 <b>[과제 검토 저장]</b>으로 보관합니다.</p>
              </div>
            </div>
          </div>

          <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
            <h4 class="text-xs font-extrabold text-slate-900">🎯 화면 클릭 포인트 한눈에 보기</h4>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <div class="font-bold text-slate-800">상단 KPI 카드 원클릭 이동</div>
                <p class="text-slate-500 mt-0.5"><b>총 차액 카드</b> 클릭 → 차액 발생 비목만 필터 토글 / <b>점검 현황 카드</b> 클릭 → 확인 필요·미확인 목록으로 즉시 이동</p>
              </div>
              <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <div class="font-bold text-slate-800">비목별 비교표 셀별 필터</div>
                <p class="text-slate-500 mt-0.5"><b>왼쪽 세세세목</b>(개별 필터) · <b>오른쪽 병합 셀</b>(N:1 통합 그룹 필터) · <b>맨 아래 총합계 행</b>(필터 해제)</p>
              </div>
              <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60">
                <div class="font-bold text-slate-800">1:N · N:1 수동 매칭 &amp; 수동 내부 상쇄</div>
                <p class="text-slate-500 mt-0.5">합계(1건) 쪽에서 <b>[수동 매칭]</b>으로 여러 건을 일괄 연결하고, 내부 자체 취소 건은 <b>[내부 상쇄]</b> 버튼으로 직접 선택해 정리합니다.</p>
              </div>
              <div class="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40">
                <div class="font-bold text-emerald-900">⬇ 공유용 단독 실행파일 배포</div>
                <p class="text-slate-600 mt-0.5">상단 <b>[⬇ 공유용 실행파일]</b>로 <code>.html</code> 1개를 내려받아 공유하면 인터넷 없는 PC에서도 더블클릭으로 즉시 실행됩니다.</p>
              </div>
            </div>
          </section>
        </div>

        <!-- TAB 2: 원인 추론 · 단축키 -->
        <div data-manual-panel="smart" class="hidden space-y-4">
          <section class="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm space-y-2.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <h4 class="text-xs font-extrabold text-slate-900">💡 미매칭 원인 6종 자동 추론 배지 (클릭 즉시 연결 · ✎ 메모)</h4>
              <span class="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-bold">Phase 2 지능화</span>
            </div>
            <p class="text-[11px] text-slate-500"><code>확인 필요</code> 행의 적요 아래에 자동으로 표시됩니다. 배지를 클릭하면 후보가 자동 체크된 연결/상쇄/조회 창이 열리고, 옆 <b>[✎ 메모]</b>를 누르면 추론 사유가 검토 메모에 즉시 입력됩니다.</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div class="p-2.5 rounded-xl border border-indigo-200 bg-indigo-50/40"><div class="font-extrabold text-indigo-900">💡 품목 합산 N건 일치</div><p class="text-slate-600 mt-0.5">사무용품비처럼 내부에 품목별 분할 기표된 N건(동일 발의번호·동일일자·최대 10건 부분합) ↔ 외부 1건 합산을 양방향 포착</p></div>
              <div class="p-2.5 rounded-xl border border-amber-200 bg-amber-50/40"><div class="font-extrabold text-amber-900">💡 부가세(10%) 차이 의심</div><p class="text-slate-600 mt-0.5">내부 <code>110,000원</code> ↔ 외부 <code>100,000원</code>처럼 10% 부가세 환급/불공제 차이(±10원 오차) 자동 포착</p></div>
              <div class="p-2.5 rounded-xl border border-sky-200 bg-sky-50/40"><div class="font-extrabold text-sky-900">💡 원단위 절사 · 환율·소액 차액</div><p class="text-slate-600 mt-0.5">±10원 절사 차액 또는 국외출장비·외화 결제 ±3% 이내 유사 건 자동 제안</p></div>
              <div class="p-2.5 rounded-xl border border-rose-200 bg-rose-50/40"><div class="font-extrabold text-rose-900">💡 외부 취소·0원 이력 존재</div><p class="text-slate-600 mt-0.5">외부에서 취소·반려됐는데 내부 원장에 미반납 상태로 남은 의심 건을 강조 조회</p></div>
              <div class="p-2.5 rounded-xl border border-purple-200 bg-purple-50/40"><div class="font-extrabold text-purple-900">💡 내부 반납 / 부분 차감 후보</div><p class="text-slate-600 mt-0.5">동일 비목·금액의 내부 대변/차변 존재 시 클릭 한 번으로 <b>수동 내부 상쇄 창</b>을 열어 확인 후 연결</p></div>
              <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50/80"><div class="font-extrabold text-slate-800">💡 기간 경계 · 타비목 시차</div><p class="text-slate-600 mt-0.5">기간 필터 ±14일 경계 시차 건 또는 45일 초과 타비목 동일 금액 후보 안내</p></div>
            </div>
            <div class="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 text-[11px] text-amber-950">
              <b>⚠ 확신도(%) · 중복 의심 경고:</b> <code>일치 내역</code> 탭에서 적요 상이·날짜 큰 차이 건은 <b>[⚠ 재확인 권장]</b> 칩으로 추려볼 수 있고, 동일 일자·비목·금액·적요·발의번호 중복 기표 건은 <b>[⚠ 중복 의심]</b> 배지가 표시됩니다. (인건비·수당 제외, 출장비 <code>외 N명</code>은 <code>1+N</code>건까지 정상 허용)
            </div>
          </section>

          <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
            <h4 class="text-xs font-extrabold text-slate-900">⚡ 자주 쓰는 단축키 및 원클릭 편의 기능</h4>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-mono font-extrabold text-[10px] whitespace-nowrap shadow-sm">Enter</kbd><div><div class="font-bold text-slate-800">모든 검색창 실행</div><p class="text-slate-500 mt-0.5">미적용 입력 시 <code>Enter ↵</code> 배지가 표시됩니다. 빈 칸+Enter 또는 배지 <code>✕</code>로 전체 복원</p></div></div>
              <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-mono font-extrabold text-[10px] whitespace-nowrap shadow-sm">Ctrl+F</kbd><div><div class="font-bold text-slate-800">열린 창 검색창 즉시 이동</div><p class="text-slate-500 mt-0.5">수동 매칭·통합 조회 팝업이 열려 있으면 해당 팝업 검색창으로 우선 포커스</p></div></div>
              <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-mono font-extrabold text-[10px] whitespace-nowrap shadow-sm">ESC</kbd><div><div class="font-bold text-slate-800">맨 위 팝업만 단계별 닫기</div><p class="text-slate-500 mt-0.5">확인창·매칭 상세 팝업만 먼저 닫혀 뒤의 조회/매칭 작업을 그대로 이어감</p></div></div>
              <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 font-bold text-[10px] whitespace-nowrap">클릭 복사</kbd><div><div class="font-bold text-slate-800">결의번호 · 이체/등록일자 복사</div><p class="text-slate-500 mt-0.5">결의번호 개별 분리 버튼 및 외부 이체·등록일자 클릭 시 클립보드 즉시 복사</p></div></div>
            </div>
          </section>
        </div>

        <!-- TAB 3: 대조 기준 · FAQ · 보안 -->
        <div data-manual-panel="guide" class="hidden space-y-4">
          <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
            <h4 class="text-xs font-extrabold text-slate-900">A. 자동 정밀 대조 및 수동 내부 상쇄 기준</h4>
            <div class="rounded-xl border border-slate-200 overflow-x-auto">
              <table class="w-full text-[11px] border-collapse">
                <thead><tr class="bg-slate-100 text-slate-600 border-b border-slate-200 font-bold"><th class="px-2.5 py-1.5 text-left">단계</th><th class="px-2.5 py-1.5 text-left">대조 처리</th><th class="px-2.5 py-1.5 text-left">핵심 검증 기준</th></tr></thead>
                <tbody class="divide-y divide-slate-200 text-slate-700">
                  <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">0단계</td><td class="px-2.5 py-1.5">외부 반납(음수) ↔ 내부 대변</td><td class="px-2.5 py-1.5 text-slate-500">동일 비목·금액·날짜 근접 우선</td></tr>
                  <tr><td class="px-2.5 py-1.5 font-bold text-purple-900 whitespace-nowrap">수동 상쇄</td><td class="px-2.5 py-1.5">내부 자체 상쇄 (차변 ↔ 대변)</td><td class="px-2.5 py-1.5 text-slate-500">오상쇄 방지를 위해 자동 상쇄 비활성화 · 필요 시 [내부 상쇄]로 직접 선택</td></tr>
                  <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">2단계</td><td class="px-2.5 py-1.5">1:1 정밀 일치 (전역 최적 매칭)</td><td class="px-2.5 py-1.5 text-slate-500">동일 금액 경합 최적 배정 · 인명/일자 충돌 차단</td></tr>
                  <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">3단계</td><td class="px-2.5 py-1.5">반납 차감 일치 (차변 - 대변 = 외부)</td><td class="px-2.5 py-1.5 text-slate-500">RCMS 복원공급금액 일치 우선 · 해제 시 대변 추적</td></tr>
                  <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">4단계</td><td class="px-2.5 py-1.5">분할·합산 일치 (1:N · N:1)</td><td class="px-2.5 py-1.5 text-slate-500">최대 4건 자동 조합 (5건+는 추론 배지로 원클릭 지원)</td></tr>
                  <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">5단계</td><td class="px-2.5 py-1.5">비목 불일치 탐지 (전역 최적)</td><td class="px-2.5 py-1.5 text-slate-500">금액·적요/일자 유사하나 연결 비목 상이</td></tr>
                </tbody>
              </table>
            </div>
            <div class="rounded-xl bg-emerald-50/60 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-950">
              <b>🔒 로컬 보안 및 3분 자동 파기:</b> 모든 엑셀 데이터는 외부 서버로 단 1바이트도 전송되지 않으며(CSP 봉쇄), 브라우저의 모든 앱 탭을 닫거나 강제 종료된 뒤 <b>3분이 지나면</b> 임시 검토 기록이 자동 파기됩니다.
            </div>
          </section>

          <section id="manualFaqSection" class="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <h4 class="text-xs font-extrabold text-amber-950 flex items-center gap-2"><span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold">FAQ</span>자주 묻는 질문 &amp; 트러블슈팅</h4>
              <span class="text-[11px] text-amber-700/80">질문을 클릭해 답변을 확인하세요</span>
            </div>
            <div class="space-y-1.5 text-xs">
              <details open class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q1. 사무용품비를 내부에는 물품별 5건, 외부에는 합계 1건으로 올렸어요.</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">행 아래의 <b>💡 품목 합산 N건 일치</b> 배지를 클릭하면 수동 매칭 창이 열리며 해당 5건이 <b>자동 체크(차액 0원)</b>됩니다. 하단 <b>[선택한 N건 일괄 매칭]</b> 버튼 1번으로 바로 완료됩니다.</div></details>
              <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q2. 수동 매칭 창에서 원하는 후보가 보이지 않아요.</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">상단 <b>☐ ±30일 이내</b> 또는 <b>☐ 연결 비목만</b> 체크가 켜져 있는지 확인하세요. 이미 <code>일치 내역</code>으로 넘어간 건은 후보에 표시되지 않으며 <b>[외부/내부 조회]</b>에서 매칭 여부를 확인할 수 있습니다.</div></details>
              <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q3. 비목별 비교표 총차액이 0원인데 확인 필요 건이 남아 있어요.</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">서로 다른 비목 간 교차 집행이 있거나 내부 대변·차변 상쇄가 남았을 때 발생합니다. 비교표 상단의 <b>☐ 미확인 비목만 보기</b>를 체크하고, 내부 자체 취소 건은 <b>[내부 상쇄]</b>로 직접 묶어 정리할 수 있습니다.</div></details>
              <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q4. 필터나 검색을 건 상태로 [엑셀 보고서 저장]을 누르면 필터된 건만 저장되나요?</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">아니요. 정산 증빙 누락을 막기 위해 화면 필터·검색 상태와 무관하게 항상 <b>전체 대조 결과(5개 시트)</b>가 저장됩니다.</div></details>
              <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q5. 공유용 단독 실행파일은 계속 그 파일 하나로 쓰면 되나요?</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">네, 디자인·엑셀 엔진·모든 기능이 내장되어 있어 파일 1개만으로 오프라인에서도 계속 쓸 수 있습니다. 새 기능이 배포되면 <b>[↻ 버전 확인]</b>에서 최신 실행파일을 다시 내려받거나 고정 웹 링크로 바로 이용할 수 있습니다.</div></details>
              <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q6. 상단 [초기화]와 비교표의 [확인 기록 비우기]는 무엇이 다른가요?</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100"><b>[확인 기록 비우기]</b>는 올려둔 파일과 대조 결과를 유지한 채 체크·메모·수동매칭만 정리합니다. 반면 상단 <b>[초기화]</b>는 업로드 파일·결과·임시 기록을 모두 처음 상태로 비웁니다.</div></details>
            </div>
          </section>
        </div>
      </div>

      <div class="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] text-slate-400">🔒 사용설명서 무결성 보호됨 · 100% 브라우저 로컬 처리</span>
        <button type="button" data-close-modal="manualModal" class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white shadow-sm transition">확인 (닫기)</button>
      </div>
    </div>
  `;
}

export function mountManualModal(): void {
  const modal = $('manualModal');
  if (!modal) return;
  modal.innerHTML = buildManualModalHtml();

  modal.addEventListener('click', (e) => {
    const tabBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-manual-tab]');
    if (!tabBtn?.dataset.manualTab) return;
    const target = tabBtn.dataset.manualTab;

    modal.querySelectorAll<HTMLElement>('[data-manual-tab]').forEach((btn) => {
      const active = btn.dataset.manualTab === target;
      btn.className = active
        ? 'px-3.5 py-2 rounded-t-xl border-b-2 border-blue-600 bg-white text-blue-700 text-xs font-extrabold whitespace-nowrap transition'
        : 'px-3.5 py-2 rounded-t-xl border-b-2 border-transparent text-slate-500 hover:text-slate-800 text-xs font-bold whitespace-nowrap transition';
    });
    modal.querySelectorAll<HTMLElement>('[data-manual-panel]').forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.manualPanel !== target);
    });
  });
}
