// D-3: dev-only catalog of the shared primitives and tokens (#/design, `npm run dev` only — the route and this chunk
// are left out of a build). New screens pick a primitive from here instead of copying markup from another page.
import { useEffect, useState } from 'react'
import { Card } from '../components/ui/Card'
import { Badge, TONES } from '../components/ui/Badge'
import { Kpi, KpiRow } from '../components/ui/Kpi'
import { Segmented } from '../components/ui/Segmented'
import { CopyButton } from '../components/ui/CopyButton'
import { Dialog } from '../components/ui/Dialog'
import { UiCalcBadge } from '../components/ui/UiCalcBadge'
import { Hint } from '../components/Hint'
import { Busy, EmptyState, Skeleton } from '../components/StatusViews'
import { MISSING, num, pct, pctOf, qty, signedNum } from '../lib/format'

const TYPE = ['--fs-mini', '--fs-caption', '--fs-body', '--fs-lead', '--fs-title', '--fs-kpi']
const SPACE = ['--sp-1', '--sp-2', '--sp-3', '--sp-4', '--sp-5']
const STATUS = ['good', 'bad', 'warn', 'info'].flatMap((m) => [`--${m}-text`, `--${m}-soft`])
const CHART = ['--chart-total', '--chart-cpu', '--chart-cpu-bw', '--chart-ip', '--chart-ip-bw', '--iq-neutral', '--iq-eval', '--iq-trade',
  '--cat-camera', '--cat-video', '--cat-display', '--cat-audio', '--cat-voice-call', '--cat-game', '--cat-other']

/** token → value as the browser resolved it (tokens.css / theme.css), so the catalog never repeats a literal */
function useTokenValues(names: string[]): Record<string, string> {
  const [values, setValues] = useState<Record<string, string>>({})
  useEffect(() => {
    const cs = getComputedStyle(document.documentElement)
    setValues(Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()])))
  }, [names])
  return values
}

const ALL_TOKENS = [...TYPE, ...SPACE, ...STATUS, ...CHART]

export function DesignPage() {
  const v = useTokenValues(ALL_TOKENS)
  const [seg, setSeg] = useState<'a' | 'b' | 'c'>('a')
  const [open, setOpen] = useState(false)
  return <div className="page">
    <p className="faint">개발 서버 전용 화면입니다. 새 화면은 여기의 부품과 token을 쓰고, 다른 페이지의 markup을 복사하지 않습니다. 부품 위치: <span className="mono">src/components/ui/</span> · 숫자 표기: <span className="mono">src/lib/format.ts</span></p>
    <p className="t-body">탐색 영역은 224px, 접으면 64px입니다. 헤더는 56px 한 줄을 유지합니다. 주요 동작은 영역마다 하나만 두고 단위와 차이 방향을 함께 표기합니다. 차트 내부에는 공통 버튼·글자·여백 규칙을 적용하지 않습니다.</p>
    <div className="tb-grid">
      <Card id="ds-type" title="글자 크기 (type scale)" note="본문 13 · 보조 12 · mini 11은 badge · 축 눈금 · count 전용">
        <div className="stack">{TYPE.map((t) => <div key={t} className="row"><span className="mono faint t-caption">{t} = {v[t] || '…'}</span>
          <span style={{ fontSize: `var(${t})` }}>4K30 녹화 · ISP 1,234.5 mW</span></div>)}</div>
      </Card>
      <Card id="ds-space" title="간격 (4 px grid)" note=".stack · .row · .stack-3 등 layout utility가 사용">
        <div className="stack">{SPACE.map((t) => <div key={t} className="row"><span className="mono faint t-caption">{t} = {v[t] || '…'}</span>
          <span className="ds-bar" style={{ width: `var(${t})` }} /></div>)}</div>
      </Card>
      <Card id="ds-colour" title="색 token (상태 · chart · category)" note="theme.css가 같은 이름을 재정의 — 화면 코드는 token 이름만 사용" defaultWide>
        <div className="ds-swatches">{[...STATUS, ...CHART].map((t) => <div key={t} className="ds-swatch">
          <span className="ds-chip" style={{ background: `var(${t})` }} /><span className="mono t-caption">{t}</span><span className="faint t-caption mono">{v[t] || '…'}</span></div>)}</div>
      </Card>
      <Card id="ds-badge" title="Badge" note="tone = 의미 (good · bad · warn · info · neutral) · 이유는 hint">
        <div className="row">{TONES.map((t) => <Badge key={t} tone={t}>{t}</Badge>)}
          <Badge tone="warn" hint="가정값: 실측 전 offsite fixture 값입니다.">가정값</Badge>
          <UiCalcBadge rule="batteryMa" /></div>
      </Card>
      <Card id="ds-kpi" title="KPI" note="값은 lib/format.ts로 만든 문자열 · bad는 색만 바꿈">
        <KpiRow label="KPI 예시">
          <Kpi label="Power" value={num(1234.56, 0)} unit="mW" note="CPU 410 · HW 620 · BW 204" />
          <Kpi label="Slack" value={signedNum(-0.42, 2)} unit="ms" note="RT stage 초과" bad badges={<> <UiCalcBadge rule="stageSlack" /></>} />
          <Kpi label="간격" value={`${num(33.33, 2)} / ${num(16.67, 2)}`} unit="ms" note="목표 ±1.0% ✓" small />
        </KpiRow>
      </Card>
      <Card id="ds-format" title="숫자 표기 (lib/format.ts)" note="toFixed와 같은 결과 · 값 없음 = —">
        <table className="grid"><tbody>
          {([['num(12.345, 2)', num(12.345, 2)], ['signedNum(3.2)', signedNum(3.2)], ['pct(12.5)', pct(12.5)], ['pctOf(0.125)', pctOf(0.125)],
            ["qty(812, 'mW')", qty(812, 'mW')], ['num(null)', num(null)], ['MISSING', MISSING]] as const).map(([k, out]) =>
            <tr key={k}><td className="mono">{k}</td><td className="mono">{out}</td></tr>)}
        </tbody></table>
      </Card>
      <Card id="ds-controls" title="Segmented · Copy · Dialog · Hint">
        <div className="stack-3">
          <div className="row"><Segmented label="예시 선택" value={seg} onChange={setSeg} options={[{ value: 'a', label: '상세' }, { value: 'b', label: '요약' }, { value: 'c', label: '끄기', disabled: true }]} />
            <span className="faint t-caption">선택: {seg}</span></div>
          <div className="row"><CopyButton text="uc-cam-recording-e2600" label="scenario id 복사">id 복사</CopyButton>
            <Hint text="Hint는 hover · focus · click · touch 모두로 열립니다. title= 대신 사용합니다.">Hint 예시</Hint></div>
          <div><button type="button" className="btn" onClick={() => setOpen(true)}>Dialog 열기</button></div>
        </div>
        <Dialog open={open} onClose={() => setOpen(false)} title="Dialog 예시" size="sm" footer={<><span className="grow" /><button type="button" className="btn primary" onClick={() => setOpen(false)}>확인</button></>}>
          <p>Tab은 dialog 안에서만 돌고, Escape · 바깥 클릭으로 닫히며, 닫히면 연 버튼으로 focus가 돌아갑니다.</p>
          <label className="stack-1">입력 예시<input className="input" aria-label="입력 예시" /></label>
        </Dialog>
      </Card>
      <Card id="ds-status" title="상태 표시 (StatusViews)" note="불러오는 중 · 빈 결과 · 오류 — 화면마다 같은 모양" defaultWide>
        <div className="stack-3">
          <Busy label="불러오는 중" subject="uc-cam-recording-e2600" skeleton="lines" rows={2} />
          <EmptyState title="조건에 맞는 variant가 없습니다" reason="filter를 줄이거나 다른 scenario를 고르세요." action={<button type="button" className="btn sm">filter 초기화</button>} />
          <div className="err">API 오류 예시: 503 Service Unavailable</div>
          <Skeleton kind="table" rows={3} />
        </div>
      </Card>
    </div>
  </div>
}
