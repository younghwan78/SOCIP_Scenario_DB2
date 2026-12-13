# What-if 검토 대화 사내 운영 키트

| 항목 | 내용 |
| --- | --- |
| 대상 | 인증 없이(기록자 ID) 쓰는 사내 ScenarioDB에서 What-if **검토 대화**를 켜는 운영 담당자 |
| 방식 | Claude 모델 API 없이, 운영자 PC에 로그인된 Claude Code 세션이 질문을 처리 |
| 작성 | 2026-12-13, 로컬 시범 검증 후 |
| 설정 의미의 정본 | [docs/guides/whatif-conversations.md](../../../docs/guides/whatif-conversations.md) |

이 폴더의 스크립트를 운영자 작업 폴더로 복사해 그대로 실행합니다. 사내 URL, DB 계정, 비밀값은 이 저장소에 적지 않고 작업 폴더의 `operator.env`에만 둡니다.

> **주의 — 사내 엔진과 값 정의 문구.** AI 답변의 단계 여유·사용률·예산 값에는 정의 문구(`review_surface.py`의 `STAGE_NOTES`)가 붙습니다. 이 문구는 이 저장소 엔진의 계산식 기준입니다. 사내에서 엔진을 수정했다면 문구가 틀릴 수 있고, 그러면 AI가 틀린 정의로 그럴듯한 오답을 냅니다. 처음 적용할 때와 엔진·저장소를 갱신할 때마다 **7절의 `check-notes.ps1`로 불일치 0개를 확인**합니다.

## 1. 동작 구조

```mermaid
flowchart LR
  U[사용자 브라우저<br/>상단 기록자 ID] -->|질문 POST · X-ScenarioDB-User| API[ScenarioDB API<br/>REVIEW_DECLARED_IDS<br/>REVIEW_OPERATOR]
  API -->|queued 저장| RDB[(대화 DB<br/>scenario_review)]
  W[watch-queue.ps1<br/>운영자 PC] -->|peek_queue.py<br/>대기 건수만 조회| RDB
  W -->|대기 있을 때만| C[claude -p /review-next<br/>질문 1건마다 새 세션]
  C -->|scenario-review MCP<br/>_operator + 과제 비밀| API
  C -->|Agent| S[scenario-reviewer<br/>subagent · Haiku]
  S -->|read / calculate| API
  C -->|submit_review<br/>A2UI 답변| API
  API -->|폴링으로 답변 표시| U
```

- 과제(project) 하나에 운영자 세션 하나가 그 과제 모든 사용자의 질문을 오래된 순서로 처리합니다.
- 질문 한 건마다 새 `claude -p` 세션을 띄웁니다. 세션이 넘겨받는 이전 맥락은 그 대화의 기록뿐이라 사용자끼리 내용이 섞이지 않습니다. 한 세션을 `/loop`로 계속 돌리면 앞 사용자의 질문이 쌓이므로 쓰지 않습니다.
- 대기 질문이 없을 때는 DB 건수만 조회하므로 모델 사용량이 들지 않습니다.
- 세션에는 검토용 MCP 도구 4개(claim, read, calculate, submit)와 subagent 호출만 허용합니다. 셸, 파일, 웹 도구는 막혀 있습니다.

## 2. 파일 구성

| 파일 | 역할 |
| --- | --- |
| `setup-workdir.ps1` | 작업 폴더를 만들고 아래 파일과 `examples/whatif-session`의 세션 파일을 복사합니다. `operator.env`가 없으면 예시에서 만들고 운영자 비밀을 생성합니다. |
| `operator.env.example` | 설정 예시입니다. 실제 값은 작업 폴더의 `operator.env`에 넣습니다. |
| `operator-env.ps1` | 스크립트들이 공통으로 쓰는 `operator.env` 로더(필수 값, 비밀 길이 검사)입니다. |
| `start-api.ps1` | 이 PC에서 API를 띄울 때만 씁니다. 대화 DB 테이블을 준비한 뒤 사내 모드로 uvicorn을 실행합니다. |
| `run-review-next.ps1` | 대기 질문 한 건을 새 headless Claude Code 세션으로 처리합니다. 수동 점검에도 씁니다. |
| `watch-queue.ps1` | 대기열을 감시하다가 질문이 있으면 `run-review-next.ps1`을 실행합니다. 과제당 한 개만 실행됩니다. |
| `peek_queue.py` | 과제의 대기 건수(대기 + 인계 만료)만 출력합니다. 질문 내용은 읽지 않습니다. |
| `check-notes.ps1`, `check_value_notes.py` | 값 정의 문구가 현재 엔진 계산과 맞는지 과제의 모든 variant에서 검산합니다(7절). |

작업 폴더가 만들어지면 다음과 같이 구성됩니다.

```text
D:\scenario-review-operator\
  operator.env                       # 비밀 포함, 운영자 계정만 읽기
  .mcp.json                          # scenario-review MCP 서버 (examples/whatif-session/mcp.json)
  .claude\agents\scenario-reviewer.md   # model: haiku
  .claude\commands\review-next.md
  start-api.ps1  run-review-next.ps1  watch-queue.ps1  peek_queue.py  operator-env.ps1
  check-notes.ps1  check_value_notes.py
  logs\                              # 세션 실행 기록 (질문·답변 포함, 기본 14일 보관)
```

## 3. 준비물

- 운영자 PC
  - ScenarioDB 저장소 체크아웃: `implementation/.venv` 준비, `scripts/review_mcp.py` 포함
  - `uv`: MCP 브리지 의존성 설치용. 격리망이면 승인된 미러나 미리 준비한 캐시를 씁니다.
  - Claude Code CLI: 운영자 계정으로 로그인한 상태여야 합니다. `claude` 실행 후 `/status`로 확인합니다.
- PowerShell 7(`pwsh`)을 권장합니다. Windows PowerShell 5.1에서도 동작하도록 작성했습니다.
- 대화 DB: 메인 ScenarioDB DB와 다른 이름의 빈 PostgreSQL DB입니다(예: `scenario_review`). 테이블은 `start-api.ps1` 또는 provisioning 명령이 만듭니다.
- 운영자 PC에서 대화 DB에 접속할 수 있어야 대기열을 조회합니다. 접속할 수 없으면 6절의 `-NoPeek`을 씁니다.

## 4. 설치

1. 작업 폴더를 만듭니다. 저장소 밖 경로를 권장합니다.

   ```powershell
   & D:\ScenarioDB\implementation\internal_docs\operations\review-operator\setup-workdir.ps1 -Dir D:\scenario-review-operator
   ```

2. `D:\scenario-review-operator\operator.env`를 채웁니다. `REPO`와 `OPERATOR_SECRET`은 자동으로 채워집니다.

   | 키 | 값 |
   | --- | --- |
   | `REPO` | 저장소의 `implementation` 폴더 |
   | `PROJECT` | 운영할 과제 ID. 예: `proj-sm-s947b` |
   | `OPERATOR_SECRET` | 24자 이상의 난수. API의 `SCENARIO_DB_REVIEW_OPERATOR`와 같은 값이어야 합니다. |
   | `REVIEW_ORIGIN` | 운영자 세션이 접속할 API 주소. 예: `http://127.0.0.1:18000` 또는 사내 HTTPS 주소 |
   | `REVIEW_DATABASE_URL` | 대화 DB SQLAlchemy 주소. 대기열 조회와 `start-api.ps1`에서 씁니다. |
   | `DATABASE_URL` | 메인 ScenarioDB DB 주소. `start-api.ps1`과 `check-notes.ps1`에서 씁니다(읽기 전용 계정으로 충분, `check-notes.ps1`만 쓰는 경우). |
   | `API_HOST`, `API_PORT` | `start-api.ps1`을 쓸 때만 필요합니다. |
   | `MODEL` | 상위 세션 모델. 기본값은 `haiku`입니다. subagent는 항상 Haiku로 실행됩니다. |

3. `operator.env`는 운영자 계정만 읽을 수 있게 권한을 줄입니다. 비밀을 바꾸면 API 설정도 함께 바꾸고 API를 다시 시작합니다.
4. 값 정의 문구를 검산합니다(7절). 마지막 줄이 `문구 불일치 0개`여야 운영을 시작합니다.

   ```powershell
   D:\scenario-review-operator\check-notes.ps1
   ```

## 5. API와 UI 설정

### API를 이 PC에서 띄울 때

```powershell
D:\scenario-review-operator\start-api.ps1
```

이 스크립트는 다음 순서로 동작합니다.
1. 대화 DB 테이블을 만들거나 새 열을 보충합니다. 기존 데이터는 바꾸지 않습니다.
2. 아래 환경변수로 API를 실행합니다.

`API_HOST=127.0.0.1`이면 이 PC에서만 접속할 수 있습니다. 다른 PC에서 접속하게 하려면 사내 정책에 맞게 바꿉니다. 인증이 꺼진 서버라는 점에 유의합니다.

### API가 이미 다른 서버에 배포돼 있을 때

그 서버에 아래 변수를 추가하고 재시작합니다. 업데이트 후에는 provisioning 명령을 한 번 실행합니다: 저장소 루트에서 `python -m scenario_db.api.services.conversation_store`.

| 변수 | 값 |
| --- | --- |
| `SCENARIO_DB_MUTATION_AUTH_DISABLED` | `true` (기존 사내 설정 그대로) |
| `SCENARIO_DB_REVIEW_DATABASE_URL` | 대화 DB 주소 |
| `SCENARIO_DB_REVIEW_DECLARED_IDS` | `true` |
| `SCENARIO_DB_REVIEW_OPERATOR` | `{"<과제 ID>":"<OPERATOR_SECRET>"}`. 여러 과제를 운영하면 과제마다 항목과 작업 폴더를 하나씩 둡니다. |

### UI

빌드(또는 `npm run dev`) 전에 `VITE_SCENARIODB_REVIEW_PROJECT=<과제 ID>`를 넣어야 What-if 화면에 **검토 대화**가 나타납니다. 사이드바에 환경 이름을 표시하려면 `VITE_ENV_LABEL`을 함께 넣습니다(예: `사내 · SM-S947B`). 두 값 모두 빌드 시점에 들어가므로 바꾼 뒤에는 다시 빌드하거나 dev 서버를 재시작합니다. 브라우저에는 비밀값이나 DB 주소가 전달되지 않습니다.

## 6. 운영자 세션 실행

### 첫 점검 (수동 1건)

1. 브라우저에서 상단에 기록자 ID를 입력합니다.
2. What-if에서 scenario와 variant를 고른 뒤 **검토 대화**에서 질문을 보냅니다.
3. 운영자 PC에서 한 건을 처리합니다.

   ```powershell
   D:\scenario-review-operator\run-review-next.ps1 -Out D:\scenario-review-operator\logs\manual.jsonl
   ```

4. 1분 안팎으로 브라우저에 답변이 표시되면 정상입니다. 로그 끝의 `result` 줄에서 소요 시간과 사용량을 확인할 수 있습니다.

### 자동 처리

```powershell
D:\scenario-review-operator\watch-queue.ps1                         # 10초마다 대기열 조회
D:\scenario-review-operator\watch-queue.ps1 -NoPeek -IntervalSec 120 # DB 접속 불가: 2분마다 세션 실행
```

- `-NoPeek`은 질문이 없어도 매번 짧은 세션 한 번만큼 사용량이 듭니다. 가능하면 대화 DB 조회 방식을 씁니다.
- PC 시작 시 자동 실행하려면 작업 스케줄러에 등록합니다. Claude Code 로그인 정보가 운영자 프로필에 있으므로 "사용자가 로그온할 때만 실행"으로 등록합니다.

  ```powershell
  $a = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '-NoProfile -File D:\scenario-review-operator\watch-queue.ps1' -WorkingDirectory D:\scenario-review-operator
  Register-ScheduledTask -TaskName 'ScenarioDB review operator' -Action $a -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME)
  ```

### 업데이트

저장소를 갱신한 뒤에는 같은 명령으로 `setup-workdir.ps1 -Dir <작업 폴더>`를 다시 실행합니다. subagent 지침과 스크립트만 새로 복사하고 `operator.env`는 그대로 둡니다. API는 provisioning 후 재시작합니다(5절).

엔진(`sim/`)을 사내에서 수정한 경우, 검토 대화는 What-if 서비스의 진단 행(`stage_rows`)과 보고서의 `ips`, `timeline` 행을 그대로 읽습니다. What-if 화면이 맞게 나오면 검토 대화도 같은 값을 씁니다. 형식이 달라 읽지 못한 항목은 근거에서 빠지고 API 로그에 `review detail` 경고가 남습니다. 갱신한 뒤에는 반드시 7절의 값 정의 검산을 다시 실행합니다.

## 7. 값 정의 문구 확인 (사내 엔진 수정 시 필수)

### 왜 확인해야 하나

AI가 인용하는 단계 값에는 정의(note)가 붙습니다. 예를 들어 "여유 = 주기 − 가장 긴 SW 작업"입니다. AI는 값을 다시 계산하지 않고 이 정의대로 해석하도록 지시받습니다. 따라서 정의가 엔진과 다르면 AI는 값을 틀리게 설명하면서도 그럴듯한 답을 냅니다. 로컬 시범에서 정의가 없을 때는 Haiku가 사용률을 HW ÷ 예산으로 짐작해 "값이 모순"이라고 답했습니다.

정의 문구와 그 검산식은 `src/scenario_db/api/services/review_surface.py`의 `STAGE_NOTES`에 함께 있습니다. 현재(이 저장소 엔진 기준) 정의는 다음과 같습니다.

| 값 | RT·Output (`frame`) | NRT·Post 파이프라인 (`pipelined`) | NRT·Post 단계 모델 (`stage`) |
| --- | --- | --- | --- |
| 여유 `slack_ms` | 예산 − HW | 주기 − 가장 긴 SW 작업 | 주기 − (SW + HW) |
| 사용률 `fill_pct` | HW ÷ 주기 (SW 제외) | (SW + HW) ÷ 주기, 100% 초과 가능 | (SW + HW) ÷ 주기 |
| 예산 `budget_ms` | 주기 × (1 − 단계 SW margin) | 주기 × (1 − RT SW margin), 참고값 | 주기 − 단계 SW 합 |

IP 값의 정의(`IP_NOTES`)는 다음과 같습니다. 설정 clock은 DVFS 레벨로 올림하고 공유 domain 최대값을 따릅니다. OTF로 묶인 IP의 HW 시간은 묶음 전체 시간이고, 단독 HW 시간을 따로 줍니다. 엔진의 IP 행 의미를 바꿨다면 이 문구도 같이 확인합니다(자동 검산 대상은 아님).

### 언제 확인하나

- 사내에 처음 적용할 때
- 엔진(`src/scenario_db/sim/timing_budget.py`의 단계 예산, 여유(`_stage_slack`), 사용률(`fill_pct`))을 수정했을 때
- 저장소를 갱신했을 때

### 어떻게 확인하나

```powershell
D:\scenario-review-operator\check-notes.ps1                                # 과제의 모든 variant
D:\scenario-review-operator\check-notes.ps1 uc-cam-recording-e2600/cam-rec-r1-uhd120   # 특정 variant
```

각 variant의 What-if 기준 조건을 계산한 뒤, 단계 값을 정의 문구의 식으로 다시 계산해 비교합니다. 출력 예는 다음과 같습니다.

```text
OK uc-cam-recording-e2600/cam-rec-r1-uhd120 (rt=frame, output=frame, nrt=pipelined, post=pipelined)
NG uc-vid-youtube-e2600/yt-4k60-av1-hdr10 (...)
     rt.fill_pct: 값 81.3 ≠ 문구 기준 69.252 (사용률 = HW ÷ 프레임 주기 (SW 제외))

209개 확인, 문구 불일치 1개, 계산 불가 3개
```

- `OK`: 모든 정의가 맞습니다.
- `NG`: 그 값의 정의가 엔진과 다릅니다. 종료 코드는 1입니다.
- 계산 불가: What-if 자체가 계산하지 못하는 variant입니다(예: voice call의 DAG 제약). 정의 문제가 아니므로 불일치로 세지 않습니다.

로컬(E2600, 2026-12-13) 결과는 209개 확인, 불일치 0개, 계산 불가 3개입니다.

### 불일치가 나오면

1. 사내 엔진에서 그 값을 어떻게 계산하는지 확인합니다.
2. `STAGE_NOTES`에서 해당 값·단계 종류의 문구와 검산식을 **함께** 고칩니다. 문구만 고치면 검산이 계속 실패하고, 검산식만 고치면 AI에 틀린 문구가 전달됩니다.
3. `check-notes.ps1`을 다시 실행해 불일치 0개를 확인하고 API를 재시작합니다.

### 운영 중 감시

API는 질문을 받을 때마다 기준 조건에서 같은 검산을 실행합니다. 맞지 않으면 로그에 `review notes out of date (scenario … / …): rt.fill_pct: …` 경고를 남깁니다. 이 경고가 보이면 위 절차로 고칩니다. 경고가 있어도 질문은 처리되므로, 고치기 전까지의 답변은 해당 값의 해석을 사람이 확인합니다.

## 8. 점검과 장애 대응

| 증상 | 확인 |
| --- | --- |
| 대화창에 "기록자 ID를 입력하면…" 표시 | 상단 기록자 ID가 비어 있습니다. 정상 동작입니다. |
| 검토 대화 버튼이 없음 | UI 빌드에 `VITE_SCENARIODB_REVIEW_PROJECT`가 없거나 API에 review 설정이 없습니다(라우터 미등록, 404). |
| 질문이 계속 "대기 중" | 감시 작업이 실행 중인지, `logs\`에 새 파일이 생기는지 확인합니다. 파일이 없으면 `peek_queue.py`가 DB에 접속하는지 확인합니다. |
| 로그에 401/403 | `operator.env`의 `PROJECT`·`OPERATOR_SECRET`이 API의 `SCENARIO_DB_REVIEW_OPERATOR`와 같은지 확인합니다. |
| 로그에 MCP 연결 실패 | `uv`가 브리지 의존성을 받을 수 있는지(미러, 캐시) 확인하고 `REPO\scripts\review_mcp.py` 경로를 확인합니다. |
| 로그가 로그인 오류로 끝남 | 운영자 계정에서 `claude`를 실행해 다시 로그인합니다. |
| 답변이 값끼리 "모순", "재현되지 않음"이라고 함 | 값 정의 문구가 엔진과 다를 수 있습니다. API 로그의 `review notes out of date` 경고를 확인하고 `check-notes.ps1`을 실행합니다(7절). |
| 답변이 "실패"로 표시 | 같은 질문이 인계 3번 동안 처리되지 않았습니다(인계 1번 15분). 세션 상태를 고친 뒤 사용자가 같은 대화에서 다시 질문하면 됩니다. |
| 감시 작업이 두 번 실행됨 | 과제마다 한 개만 실행되도록 막혀 있습니다. 두 번째 실행은 바로 끝납니다. |

## 9. 보안과 데이터 주의

- 기록자 ID는 본인 확인이 아닙니다. 같은 ID를 입력하면 누구나 그 대화를 볼 수 있으므로 민감한 내용은 적지 않도록 안내합니다. UI 대화창 아래에도 같은 안내가 표시됩니다.
- 질문과 근거는 Claude Code 세션을 통해 모델로 전달됩니다. 사내에서 승인된 계정과 데이터 범위 안에서만 운영합니다.
- `logs\`에는 질문과 답변이 남습니다. 기본 14일이 지나면 감시 작업이 시작할 때 지웁니다(`-KeepLogDays`로 조정). 사내 보관 기준에 맞춥니다.
- 운영자 세션에는 원본 DB 권한을 주지 않습니다. 세션은 API의 검토 도구로만 데이터를 읽습니다. `REVIEW_DATABASE_URL`은 감시 스크립트의 건수 조회에만 쓰므로 읽기 전용 계정이면 충분합니다. `start-api.ps1`을 같이 쓰는 경우는 예외로, 이때는 읽기·쓰기 권한이 필요합니다.

## 10. 로컬 시범 결과 (2026-12-13)

| 항목 | 결과 |
| --- | --- |
| 모델 | 상위 세션과 subagent 모두 Haiku. Claude 모델 API 키 없이 로그인된 Claude Code 세션으로 처리 |
| 질문 1건 | 약 50~80초, 약 $0.01~0.02 |
| 분리 | 다른 기록자 ID로는 남의 대화가 404. ID 없이 요청하면 403 |
| 근거 범위 | 기준과 바꾼 조건 모두 단계별 여유, IP별 clock·HW 시간·전력, 첫 프레임 타임라인, 기준 대비 변화까지 근거로 씁니다. E2600 기준 질문당 근거 약 12KB, 조건 하나당 약 24KB입니다. |
| 주의 | 정의가 다른 대역폭 값을 비교하는 경우가 있어 답변의 근거 표를 사람이 확인해야 합니다. |

## 11. 끄기

1. 감시 작업과 스케줄러 등록을 중지합니다.
2. API에서 `SCENARIO_DB_REVIEW_*` 변수를 지우고 재시작합니다. 라우터가 등록되지 않습니다.
3. UI 빌드에서 `VITE_SCENARIODB_REVIEW_PROJECT`를 지우고 다시 빌드합니다.

대화 DB의 데이터 삭제는 별도 절차로 진행합니다.
