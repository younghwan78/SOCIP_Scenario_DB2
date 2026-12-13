# What-if 검토 대화 운영 안내

시범 기능 · 2026-12-12 · React SPA, FastAPI, Claude Code 세션, 전용 PostgreSQL

## 사용 흐름

1. 설정에서 개인 ScenarioDB Key ID와 API Key를 현재 창에 연결합니다. 이 키는 사내 서비스 로그인에 쓰며 Claude 모델 API 키를 입력할 필요가 없습니다.
2. 과제와 scenario, variant를 고른 뒤 What-if의 **검토 대화**를 엽니다. 제목 검색, 새 대화, 이름 변경, 내보내기와 삭제를 지원합니다. Enter로 전송하고 Shift+Enter로 줄을 바꿉니다.
3. 대화가 이어지면 이전 문답과 당시 화면을 위로 스크롤해 확인합니다. 추천 질문을 누르면 입력창에 들어가며, 수정 후 보냅니다. 답변 대기 중에도 다른 대화로 이동할 수 있습니다. 같은 대화에는 한 건씩 보냅니다.
4. 다른 variant로 바꾼 뒤 같은 대화를 선택하면 기준 변경을 확인합니다. 과거 수치는 당시 기준대로 남습니다. 현재 계산기에서 편집 중인 미실행 변경 조건은 전송되지 않습니다. 기준 모델 설정과 질문에 적은 조건을 사용합니다.
5. 새로고침 시 개인 키는 지워집니다. 다시 연결하면 서버의 과제별 대화가 보입니다. 이 탭에 마지막 선택 ID만 보관합니다. 보내지 않은 초안은 화면을 떠나면 사라질 수 있습니다. 내려받은 HTML은 접근 제어가 없는 사본이므로 사내 보관 기준을 따릅니다.

## 1. 서버와 저장소

기존 애플리케이션의 데이터베이스와 다른 이름의 빈 PostgreSQL DB를 준비합니다. 운영 키, 서버 URL과 실제 자료는 저장소에 기록하지 않습니다. 아래 환경변수의 예시는 형식 설명용입니다. 사내 비밀 관리 수단에서 값을 주입합니다.

| 변수 | 설정 |
|---|---|
| SCENARIO_DB_DATABASE_URL | 기존 ScenarioDB 연결 주소 |
| SCENARIO_DB_REVIEW_DATABASE_URL | 별도 대화 DB의 SQLAlchemy PostgreSQL 연결 주소 |
| SCENARIO_DB_MUTATION_AUTH_DISABLED | false |
| SCENARIO_DB_API_PRINCIPALS | 개인별 키와 analyst, writer 또는 admin 권한. 예시 `{"architect-a":{"secret":"<개인용 키>","roles":["analyst"]}}` |
| SCENARIO_DB_REVIEW_ACCESS | 허용 과제와 개인 ID별 독립 세션 비밀. 예시 `{"proj-sm-s947b":{"architect-a":"<24자 이상의 별도 난수>"}}` |

서버에서 두 review 설정이 모두 있어야 라우터가 등록됩니다. 로컬 인증 생략이나 직접 입력한 기록자 ID는 대화 권한을 부여하지 않습니다. 이미 운영 중인 인증 설정을 바꾸기 어려우면 별도 파일럿 API 인스턴스에서 설정합니다. 메인 DB의 ETL 및 Alembic을 다시 실행할 필요는 없습니다.

저장소 루트에서 다음 순서로 실행합니다. 첫 번째 명령은 전용 DB에 review_threads와 review_turns를 생성하고, 이후 버전에서 추가된 열(review_turns.attempts)만 보충합니다. 기존 열과 데이터는 수정하지 않으므로 업데이트 후에도 한 번 다시 실행합니다. 프로비저닝 후 대화 DB의 서비스 계정에는 필요한 테이블 읽기와 쓰기만 허용합니다.

```sh
uv run --frozen --group sim python -m scenario_db.api.services.conversation_store
uv run --frozen --group sim uvicorn scenario_db.api.app:app --host 127.0.0.1 --port 18000
```

UI 실행 환경에 `VITE_SCENARIODB_REVIEW_PROJECT=proj-sm-s947b`를 주입한 뒤 ui/에서 `npm run dev`를 실행합니다. 배포 빌드라면 빌드 전에 설정합니다. 브라우저에는 세션 비밀이나 DB 주소를 제공하지 않습니다. 기능을 끄려면 이 변수와 서버 review 설정을 제거하고 서비스를 재시작합니다. 기존 대화 DB의 삭제는 별도 절차입니다.

### 사내 파일럿: 기록자 ID와 운영자 세션

개인 키나 SSO 없이 기록자 ID만 쓰는 환경에서는 다음 두 설정으로 대화를 엽니다. 둘 다 기본값은 꺼져 있습니다.

| 변수 | 설정 |
|---|---|
| SCENARIO_DB_MUTATION_AUTH_DISABLED | true (기존 사내 설정 그대로) |
| SCENARIO_DB_REVIEW_DECLARED_IDS | true. 화면 상단의 기록자 ID로 대화를 구분합니다. 같은 ID를 입력하면 누구나 그 대화를 볼 수 있으므로 접근 제어가 아닙니다. ID가 없으면 대화가 열리지 않습니다. |
| SCENARIO_DB_REVIEW_OPERATOR | 과제별 운영자 세션 비밀. 예시 `{"proj-sm-s947b":"<24자 이상의 별도 난수>"}` |

이 경우 SCENARIO_DB_REVIEW_ACCESS와 개인 키는 필요 없습니다. 운영자 Claude Code 세션 하나가 그 과제의 모든 사용자 질문을 오래된 순서로 처리합니다. Claude 모델 API 키는 쓰지 않으며, 세션은 운영자 PC에 로그인된 Claude Code를 사용합니다.

## 2. 전용 Claude Code 세션

조직에서 허용된 사용자별 세션에서 실행합니다. 세션은 모델과 통신하므로 승인된 데이터만 사용합니다. 공용 구독 계정이나 서로 다른 접근 권한을 가진 사용자의 대화 문맥을 공유하지 않습니다. 운영 담당자가 세션을 관리하면 UI 사용자는 터미널 조작 없이 대화할 수 있습니다.

- 별도 작업 디렉터리의 `.claude/agents/scenario-reviewer.md`에 [전용 subagent](../../examples/whatif-session/scenario-reviewer.md)를, `.claude/commands/review-next.md`에 [작업 명령](../../examples/whatif-session/review-next.md)을 둡니다. [MCP 설정 예제](../../examples/whatif-session/mcp.json)를 해당 디렉터리의 `.mcp.json`으로 사용합니다. 기존 설정이 있으면 서버 항목만 병합합니다.
- 환경에 `REVIEW_BRIDGE_PATH`로 [review_mcp.py](../../scripts/review_mcp.py)의 절대 경로, `REVIEW_ORIGIN`으로 API 서버의 HTTPS origin 또는 로컬 `http://127.0.0.1:18000`, `REVIEW_PROJECT`로 과제 ID, `REVIEW_SUBJECT`로 한 명의 Key ID, `REVIEW_SESSION_SECRET`으로 그 과제와 개인에게만 발급한 세션 비밀을 전달합니다. 운영자 세션이면 `REVIEW_SUBJECT=_operator`, `REVIEW_SESSION_SECRET`에 SCENARIO_DB_REVIEW_OPERATOR의 과제 비밀을 줍니다. 모델용 키나 원본 DB 접속 권한은 도구에 주지 않습니다.
- uv가 MCP 스크립트 전용 의존성을 준비합니다. 격리된 사내망에서는 승인된 패키지 미러 또는 미리 준비한 uv 캐시를 사용합니다. 서버의 기존 Python 의존성은 유지됩니다.
- 세션에서 `/mcp`와 `/agents`로 연결 상태와 전용 분석 에이전트를 확인하고 `/review-next`로 한 건 처리합니다. 세션 권한은 이 MCP 도구와 지정한 에이전트에 한정하고 파일 편집, 셸, 임의 네트워크 도구는 허용하지 않습니다. 설치판과 정책이 지원하는 경우 `/loop 1m /review-next`로 기존 세션에서 반복할 수 있습니다. 만료와 사용량, 도구 승인 대기 여부를 모니터링합니다.
- 운영자 세션은 여러 사용자의 질문을 처리하므로 `/loop`처럼 한 세션에서 계속 돌리지 않습니다. 한 세션에 앞 사용자의 질문과 답이 쌓이기 때문입니다. 질문 한 건마다 새 headless 세션을 실행합니다. 예: `claude -p /review-next --strict-mcp-config --mcp-config .mcp.json --allowedTools "mcp__scenario-review__claim_review,mcp__scenario-review__read_review,mcp__scenario-review__calculate_review,mcp__scenario-review__submit_review,Agent"`. 대기 중인 질문이 있을 때만 이 명령을 실행하는 감시 작업을 두면, 질문이 없는 동안에는 모델 사용량이 들지 않습니다.
- subagent 예제는 `model: haiku`로 실행합니다. 상위 세션도 `--model haiku`로 실행할 수 있습니다. 로컬 시범에서는 둘 다 Haiku로 질문당 약 80초, 약 $0.02가 들었습니다.
- [Claude Code MCP](https://code.claude.com/docs/en/mcp), [subagent](https://code.claude.com/docs/en/sub-agents), [세션 예약 작업](https://code.claude.com/docs/en/scheduled-tasks), [인증과 서비스 제공 조건](https://code.claude.com/docs/en/legal-and-compliance)을 참고합니다.

## 3. 데이터와 표현 범위

한 질문은 현재 variant 한 개를 기준으로 합니다. 같은 대화에서 기준을 바꾸고 이전 seq의 결과를 참조할 수 있습니다. claim_review는 최근 완료된 8개 문답을 요약 길이로 전달합니다. 더 오래된 문답은 read_review의 seq로 확인합니다. 입력은 비신뢰 데이터로 다룹니다.

- 서버가 기존 What-if targets의 기준 및 모델 해시를 검증합니다. 선택한 과제·scenario·variant에 귀속된 근거 중 측정 시각 내림차순, ID 순으로 최대 5개를 읽습니다. 공개된 KPI 필드와 각 근거의 앞 64개 이벤트에서 추출한 이름과 시각만 저장합니다. 원본 trace나 임의 SQL을 에이전트에 제공하지 않습니다. 최신 근거 전체를 조회하는 분석에는 별도 확장이 필요합니다.
- 질문을 등록할 때 기준 조건의 Timing Budget 결과를 근거로 저장합니다. 요약 수치(base), 단계별 여유·HW·SW·예산·사용률(base.stage), IP별 설정·필요 clock, HW 시간, 전력(base.ip), 첫 프레임 타임라인(base.tl)입니다. What-if 진단 화면과 같은 행(stage_rows)에서 읽으므로 엔진이 바뀌어도 화면과 같은 값을 쓰며, 보고서에 없는 항목은 비워 두고 질문은 그대로 처리합니다. 단계 값에는 정의(note)가 붙고 같은 자리에 검산식이 있습니다(review_surface.STAGE_NOTES). 엔진의 계산식이 바뀌어 맞지 않으면 API 로그에 `review notes out of date` 경고가 남으며, 문구와 검산식을 함께 고칩니다.
- read_review는 한 번에 40개 ref를 반환하고, prefix로 한 그룹만 읽습니다. claim_review가 그룹별 개수를 알려 줍니다. calculate_review는 구조화된 변경으로 기존 계산 경로를 호출합니다. 결과에는 변경 조건의 요약 수치, 단계별 여유와 기준 대비 변화(<조건>.delta: 단계 여유, clock·전력·HW 시간이 바뀐 IP)가 바로 담기고, IP 행과 타임라인은 prefix로 읽습니다. 기준 변경 시 409가 발생합니다. 서로 다른 조건 조합은 질문당 최대 8개까지 저장합니다. 세션 도구가 질문 문자열을 기존 모델 API에 넘기지 않습니다.
- submit_review는 [A2UI 1.0 createSurface](https://a2ui.org/concepts/messages/)의 인라인 컴포넌트 형식을 사용합니다. `urn:scenariodb:review:1`에는 Column, Metrics, Table, Bars, Timeline이 있습니다. 서버가 같은 대화의 근거 ID로 그래프 값을 재구성합니다. 출처가 다른 타임라인과 단위가 섞인 막대는 거부합니다. 그래프 제목과 설명 문장은 AI 작성 내용이며 의미의 타당성은 사람이 확인합니다. 외부 카탈로그를 내려받거나 HTML을 실행하지 않습니다.
- 작업 인계는 15분간 유효합니다. 세션이 종료되면 만료 후 다음 claim에서 다시 인계합니다. 같은 질문이 3번 인계된 뒤에도 만료되면 failed로 종료하고, 사용자는 같은 대화에서 새 질문을 보낼 수 있습니다. 취소·삭제·만료 후 늦은 응답은 저장되지 않습니다. 미연결 상태에서는 대기하며 외부 모델 호출로 전환하지 않습니다.
- 배치별 호출률은 fps/B라는 가정값입니다. 실제 점유율과 버퍼 수명, 화질을 판정할 수 있는 별도 배치 엔진은 포함하지 않습니다. LME가 타 단계에 합산된 경우 중복해 더하지 않습니다.

## 4. 검증

- [PostgreSQL 통합 테스트](../../tests/integration/test_review_conversations.py)에서 사용자 격리, 동일 요청 재전송, 취소와 만료, 근거 검증, 기록 관리를 확인합니다.
- [UI 테스트](../../ui/src/components/WhatIfConversation.test.tsx)에서 대화 복원, 새 기준 확인, 기존 메시지 보존, 지원하지 않는 카탈로그 처리를 확인합니다.
- 현장 확인은 사내 세션에서 동일 질문을 전송하고, 위임된 subagent의 실행 기록, 응답 출처와 두 번째 질문의 이전 문맥을 대조합니다. POST 202 이후 대기 상태가 지속되면 프로젝트·사용자 조합과 MCP 승인, 반복 작업 상태를 먼저 점검합니다.
