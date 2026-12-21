import { APP_VERSION } from '../version';
import { $, escapeHtml } from '../utils/dom';

/** 🔒 잠금 보호된 사용설명서 (예시 1 + 예시 3 조합 · 메인 디자인 통일) */
export function buildManualModalHtml(): string {
  return `
    <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col">
      <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-teal-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm text-sm font-extrabold">📖</div>
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-sm sm:text-base font-extrabold tracking-tight text-slate-900">사용설명서 및 빠른 해결 가이드</h3>
              <span id="manualVerBadge" class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold">v${escapeHtml(APP_VERSION)}</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5 truncate">내부 각계정원장 ↔ 외부 연구비 시스템(이지바로·RCMS) 실무 절차 · 단축키 · FAQ</p>
          </div>
        </div>
        <button type="button" data-close-modal="manualModal" class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-800 text-sm font-bold flex items-center justify-center transition flex-shrink-0">✕</button>
      </div>
      <div class="p-5 space-y-4 max-h-[72vh] overflow-y-auto bg-slate-50/80 text-slate-700 leading-relaxed text-xs">
        <div id="manualLockedMarker" data-manual-lock="v1" class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-extrabold">빠른 시작</span>
              <h4 class="text-xs font-extrabold text-slate-900">실무 3단계 점검 워크플로우</h4>
            </div>
            <span class="text-[11px] text-slate-400">매월 반복 점검용 핵심 순서</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
            <div class="p-3 rounded-xl border border-blue-100 bg-blue-50/40 space-y-1">
              <div class="flex items-center gap-1.5 font-extrabold text-blue-900"><span class="w-5 h-5 rounded-md bg-blue-600 text-white text-[10px] flex items-center justify-center">1</span>파일 업로드</div>
              <p class="text-slate-600 leading-relaxed"><b>A(내부 원장)</b>·<b>B(이지바로·RCMS)</b> 엑셀/CSV를 올리면 다중 파일 합산과 프리셋 전환이 자동 처리됩니다.</p>
            </div>
            <div class="p-3 rounded-xl border border-emerald-100 bg-emerald-50/40 space-y-1">
              <div class="flex items-center gap-1.5 font-extrabold text-emerald-900"><span class="w-5 h-5 rounded-md bg-emerald-600 text-white text-[10px] flex items-center justify-center">2</span>비목 정리 &amp; 대조</div>
              <p class="text-slate-600 leading-relaxed">특수문자·공백·1~2글자 차이는 자동 보정되며, 남은 항목은 <b>유사도 추천 팝업</b>에서 확인 후 <b>[▶ 대조 실행]</b>을 누릅니다.</p>
            </div>
            <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/80 space-y-1">
              <div class="flex items-center gap-1.5 font-extrabold text-slate-900"><span class="w-5 h-5 rounded-md bg-slate-700 text-white text-[10px] flex items-center justify-center">3</span>조치 · 메모 · 저장</div>
              <p class="text-slate-600 leading-relaxed">비교표에서 차액 행을 확인하고 수동 매칭·메모 작성 후 <b>엑셀 5시트</b> 또는 <b>과제 검토 JSON</b>으로 저장합니다.</p>
            </div>
          </div>
        </div>

        <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h4 class="text-xs font-extrabold text-slate-900">⚡ 자주 쓰는 단축키 및 원클릭 편의 기능</h4>
            <span class="text-[11px] text-slate-400">전 화면·모달 공통 적용</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-mono font-extrabold text-[10px] whitespace-nowrap shadow-sm">Enter</kbd><div><div class="font-bold text-slate-800">모든 검색창 실행</div><p class="text-slate-500 mt-0.5">상세 표·수동 매칭·통합 조회·세부 설정 검색은 Enter로 실행 (빈 칸+Enter로 전체 복원)</p></div></div>
            <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-mono font-extrabold text-[10px] whitespace-nowrap shadow-sm">Ctrl+F</kbd><div><div class="font-bold text-slate-800">열린 창 검색창 즉시 이동</div><p class="text-slate-500 mt-0.5">수동 매칭·통합 조회 팝업이 열려 있으면 해당 팝업 검색창으로 우선 포커스</p></div></div>
            <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-mono font-extrabold text-[10px] whitespace-nowrap shadow-sm">ESC</kbd><div><div class="font-bold text-slate-800">맨 위 팝업만 단계별 닫기</div><p class="text-slate-500 mt-0.5">확인창·매칭 상세 팝업만 먼저 닫혀 뒤의 조회/매칭 작업을 그대로 이어감</p></div></div>
            <div class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"><kbd class="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 font-bold text-[10px] whitespace-nowrap">클릭 복사</kbd><div><div class="font-bold text-slate-800">결의번호 · 이체/등록일자 복사</div><p class="text-slate-500 mt-0.5">내부 발의/결의번호(개별 분리)와 외부 이체·등록일자 클릭 시 즉시 복사</p></div></div>
          </div>
        </section>

        <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
          <h4 class="text-xs font-extrabold text-slate-900 flex items-center gap-2"><span class="w-5 h-5 rounded-lg bg-blue-600 text-white text-[11px] flex items-center justify-center">A</span>파일 파싱 · 스마트 비목 보정 · 0~5단계 자동 대조</h4>
          <ul class="list-disc pl-5 space-y-1 text-xs text-slate-600">
            <li><b>다중 파일 합산 &amp; 요약 행 제외:</b> 여러 엑셀/CSV를 동시·순차 업로드해도 누락 없이 합산되며, RCMS 2단 병합 헤더(<code>사용금액</code>·<code>복원공급금액</code>)와 <code>합계·소계·월계·누계</code> 행을 자동 제외합니다.</li>
            <li><b>스마트 비목 자동 보정 &amp; 유사도 추천:</b> 표준 49종 기준에 더해 특수문자·공백·1~2글자 차이는 자동 보정되며, 외부 미연계(공란) 항목은 불필요한 경고를 띄우지 않습니다. 미매칭 항목은 가장 유사한 외부 항목과 유사도(%)를 추천해 드립니다.</li>
          </ul>
          <div class="rounded-xl border border-slate-200 overflow-x-auto">
            <table class="w-full text-[11px] border-collapse">
              <thead><tr class="bg-slate-100 text-slate-600 border-b border-slate-200 font-bold"><th class="px-2.5 py-1.5 text-left">단계</th><th class="px-2.5 py-1.5 text-left">자동 대조 처리</th><th class="px-2.5 py-1.5 text-left">핵심 검증 기준</th></tr></thead>
              <tbody class="divide-y divide-slate-200 text-slate-700">
                <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">0단계</td><td class="px-2.5 py-1.5">외부 반납(음수) ↔ 내부 대변</td><td class="px-2.5 py-1.5 text-slate-500">동일 비목·금액·날짜 근접 우선</td></tr>
                <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">1단계 / 1-2차</td><td class="px-2.5 py-1.5">당월·타월 내부 자체 상쇄 (차변↔대변)</td><td class="px-2.5 py-1.5 text-slate-500">반납 허용일(기본 30일) · 날짜 역전 방어</td></tr>
                <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">2단계</td><td class="px-2.5 py-1.5">1:1 정밀 일치 (내부 ↔ 외부)</td><td class="px-2.5 py-1.5 text-slate-500">인명·적요 내 일자 충돌 검증</td></tr>
                <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">3단계</td><td class="px-2.5 py-1.5">반납 차감 일치 (차변 - 대변 = 외부)</td><td class="px-2.5 py-1.5 text-slate-500">RCMS 복원공급금액 일치 우선</td></tr>
                <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">4단계</td><td class="px-2.5 py-1.5">분할·합산 일치 (1:N · N:1)</td><td class="px-2.5 py-1.5 text-slate-500">최대 4건 조합 (초과는 수동 매칭 지원)</td></tr>
                <tr><td class="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap">5단계</td><td class="px-2.5 py-1.5">비목 불일치 탐지</td><td class="px-2.5 py-1.5 text-slate-500">금액·적요/일자 유사하나 연결 비목 상이</td></tr>
              </tbody>
            </table>
          </div>
          <div class="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600"><b>비목별 비교표:</b> 표준 49종 고정 순서로 표시되며 N:1 통합 그룹은 최상위 세세세목 위치에 병합됩니다. <b>왼쪽 셀</b>(세세세목 개별 필터) · <b>오른쪽 병합 셀</b>(통합 그룹 필터) · <b>총합계</b>(필터 해제).</div>
        </section>

        <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
          <h4 class="text-xs font-extrabold text-slate-900 flex items-center gap-2"><span class="w-5 h-5 rounded-lg bg-emerald-600 text-white text-[11px] flex items-center justify-center">B</span>수동 매칭 · 검토 메모 · 엑셀 보고서(5시트) · 보안 정책</h4>
          <ul class="list-disc pl-5 space-y-1 text-xs text-slate-600">
            <li><b>수동 매칭 &amp; 상세 팝업:</b> 체크박스로 1:N·N:1 다중 일괄 매칭하거나 기존 수동 매칭 그룹(잔여 차액 배지 표시)에 <b>[+ 추가]</b>할 수 있습니다. <code>일치 내역</code>·<code>통합 조회</code>의 <b>[매칭 보기]/[상세]</b> 버튼으로 3단계 차감 대변 포함 전체 건을 확인하고 즉시 해제합니다.</li>
            <li><b>검토 메모 &amp; 기록 비우기:</b> <code>확인 필요</code> 표에서 행별 메모를 입력·검색하고 JSON(프리셋·기간·제외비목 컨텍스트 포함)으로 보관할 수 있습니다. <b>[확인 기록 비우기]</b> 시 <code>[체크만 해제]</code>와 <code>[전체 비우기]</code>를 선택할 수 있습니다.</li>
            <li><b>📊 엑셀 보고서 저장(.xlsx):</b> 화면 필터와 무관하게 전체 대조 결과를 5개 시트(<code>점검 요약</code>·<code>비목별 비교표</code>·<code>확인 필요</code>·<code>일치 내역</code>·<code>외부 0원·취소·복원</code>)로 저장합니다.</li>
            <li><b>🔒 로컬 보안 및 3분 자동 파기:</b> 모든 엑셀 데이터는 외부 서버로 단 1바이트도 전송되지 않으며(CSP 봉쇄), 브라우저의 모든 앱 탭을 닫은 뒤 <b>3분이 지나면</b> 임시 검토 기록이 자동 파기됩니다.</li>
          </ul>
        </section>

        <section id="manualFaqSection" class="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h4 class="text-xs font-extrabold text-amber-950 flex items-center gap-2"><span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold">FAQ</span>자주 묻는 질문 &amp; 트러블슈팅</h4>
            <span class="text-[11px] text-amber-700/80">질문을 클릭해 답변을 확인하세요</span>
          </div>
          <div class="space-y-1.5 text-xs">
            <details open class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q1. 수동 매칭 창에서 원하는 후보가 보이지 않아요.</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">상단 <b>☐ ±30일 이내</b> 또는 <b>☐ 연결 비목만</b> 체크가 켜져 있는지 확인하세요. 이미 다른 건과 묶여 <code>일치 내역</code> 탭으로 넘어간 건은 후보에 표시되지 않으며, <b>[외부/내부 조회]</b>에서 매칭 여부를 확인할 수 있습니다.</div></details>
            <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q2. 비목별 비교표 총차액이 0원인데 확인 필요 건이 남아 있어요.</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">서로 다른 비목 간 교차 집행이 있거나 내부 대변·차변 상쇄가 남았을 때 발생합니다. 비교표 상단의 <b>☐ 미확인 비목만 보기</b>를 체크하면 해당 비목을 즉시 찾을 수 있습니다.</div></details>
            <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q3. 필터나 검색을 건 상태로 [엑셀 보고서 저장]을 누르면 필터된 건만 저장되나요?</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">아니요. 정산 증빙 누락을 막기 위해 화면 필터·검색 상태와 무관하게 항상 <b>전체 대조 결과(5개 시트)</b>가 저장됩니다.</div></details>
            <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q4. 다른 PC로 옮길 때 프리셋 설정은 어떻게 이관하나요?</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100">세부 설정의 <b>[JSON 백업]</b>으로 프리셋 파일을 저장한 뒤, 새 PC에서 <b>[JSON·HTML 불러오기]</b>로 불러오시면 됩니다.</div></details>
            <details class="rounded-xl border border-amber-200/80 bg-white overflow-hidden"><summary class="px-3 py-2 font-bold text-slate-800 cursor-pointer hover:bg-slate-50 select-none">Q5. 상단 [초기화]와 비교표의 [확인 기록 비우기]는 무엇이 다른가요?</summary><div class="px-3 pb-2.5 pt-1 text-[11px] text-slate-600 border-t border-slate-100"><b>[확인 기록 비우기]</b>는 올려둔 파일과 대조 결과를 유지한 채 체크·메모·수동매칭만 정리합니다. 반면 상단 <b>[초기화]</b>는 업로드 파일·결과·임시 기록을 모두 처음 상태로 비웁니다.</div></details>
          </div>
        </section>
      </div>
      <div class="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] text-slate-400">🔒 사용설명서 구조·디자인 잠금 보호됨 · 100% 브라우저 로컬 처리</span>
        <button type="button" data-close-modal="manualModal" class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white shadow-sm transition">확인 (닫기)</button>
      </div>
    </div>
  `;
}

export function mountManualModal(): void {
  const modal = $('manualModal');
  if (!modal) return;
  modal.innerHTML = buildManualModalHtml();
}
