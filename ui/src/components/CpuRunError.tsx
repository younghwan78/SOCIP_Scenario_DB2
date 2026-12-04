// V-17: the CPU page starts at the profile variant's fps, and an fps refusal reads as a fix instead of a raw 422.
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { isFpsMismatch, parseApiError } from '../lib/errorText'
import './StatusViews.css'

interface ProfileRef { id: string; scenario_ref: string | null; variant_ref: string | null }

/** fps of the profile's scenario variant — design_conditions.fps, engine default 30, the value the Timing Budget
 * coupling compares the CPU fps with (services/cpu.py _timing_coupling). `ready` = the profile id it is settled for:
 * the page's first run waits for it, so a 60 fps profile never goes out with the 30 fps default. A profile without
 * a variant, or a failed lookup, settles with fps null and leaves the input as it is. */
export function useProfileFps(profile: ProfileRef | undefined, apply: (fps: number) => void): { ready: string; fps: number | null } {
  const [state, setState] = useState<{ ready: string; fps: number | null }>({ ready: '', fps: null })
  const id = profile?.id ?? '', scenario = profile?.scenario_ref ?? null, variant = profile?.variant_ref ?? null
  useEffect(() => {
    if (!id) return
    let live = true
    const settle = (fps: number | null) => { if (!live) return; if (fps) apply(fps); setState({ ready: id, fps }) }
    if (scenario && variant) api.variant(scenario, variant).then((d) => settle(Number(d.design_conditions?.fps) || 30), () => settle(null))
    else settle(null)
    return () => { live = false }
  }, [id, scenario, variant]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

/** Run error of the CPU page. The fps refusal names both values and offers the two fixes (the server rule is
 * unchanged); its server text stays under "자세히". Any other error is shown as before. */
export function CpuRunError({ error, fps, variantFps, onMatchFps, onNoTiming }: {
  error: string; fps: number; variantFps: number | null; onMatchFps: () => void; onNoTiming: () => void
}) {
  if (!isFpsMismatch(error)) return <div className="err">{error}</div>
  const p = parseApiError(error)
  return <div className="err-box" role="alert">
    <b>fps가 CPU profile의 variant와 다릅니다</b>
    <p>fps 입력은 <b className="mono">{fps}</b>인데, 선택한 profile의 variant는 {variantFps ? <b className="mono">{variantFps} fps</b> : '다른 fps'}로
      측정되었습니다. 이대로는 Timing Budget의 stage 예산을 CPU 배치에 연결할 수 없습니다.</p>
    <div className="err-actions">
      {variantFps !== null && variantFps !== fps && <button className="btn primary" onClick={onMatchFps}>fps를 variant 값({variantFps})으로 맞추기</button>}
      <button className="btn" onClick={onNoTiming}>Timing 연동 없이 계산 (CPU 주기만)</button>
    </div>
    <details><summary>자세히</summary><div className="mono">서버 응답 {p.status ?? '—'}{p.path ? ` · ${p.path}` : ''}{p.detail ? ` · ${p.detail}` : ''}</div></details>
  </div>
}
