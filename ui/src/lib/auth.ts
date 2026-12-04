import { useSyncExternalStore } from 'react'

// Credentials live only in this JavaScript session; never write them to browser storage.
export interface ApiCredential { keyId: string; secret: string }
let credential: ApiCredential | null = null
let version = 0
const listeners = new Set<() => void>()
export function setApiCredential(value: ApiCredential | null): void {
  credential = value ? { keyId: value.keyId.trim(), secret: value.secret } : null
  version++
  listeners.forEach((listener) => listener())
}
export const authVersion = () => version
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const credentialKeyId = () => credential?.keyId ?? ''
export function useCredentialKeyId(): string {
  return useSyncExternalStore(subscribe, credentialKeyId, credentialKeyId)
}

// Recorder ID (until in-house SSO): a self-declared ID the server writes into created_by / actor fields when
// authentication is off. It is not a secret, so it persists in localStorage (outside the sdb.* screen prefs that
// Settings can reset). The server ignores it when an API key is connected (the key ID is the verified identity).
export const RECORDER_HEADER = 'X-ScenarioDB-User'
const RECORDER_STORAGE = 'scenariodb.recorder.v1'
/** Same rule as the server (auth.py RECORDER_ID_PATTERN): ASCII, 1-64 chars, letters / digits / . _ @ - . */
const RECORDER_ID = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,63}$/
export function recorderIdProblem(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  if (v === 'local-auth-disabled') return '예약된 이름입니다'
  if (v.length > 64) return '64자 이하로 입력하세요'
  if (!RECORDER_ID.test(v)) return '영문 · 숫자 · . _ @ - 만 쓸 수 있고, 영문이나 숫자로 시작해야 합니다'
  return null
}
function loadRecorder(): string {
  try { const v = (localStorage.getItem(RECORDER_STORAGE) ?? '').trim(); return v && !recorderIdProblem(v) ? v : '' } catch { return '' }
}
let recorder = loadRecorder()
/** Set (or clear with '' / null) the recorder ID. Invalid values are refused, returning the reason. */
export function setRecorderId(value: string | null): string | null {
  const v = (value ?? '').trim()
  const problem = recorderIdProblem(v)
  if (problem) return problem
  if (v === recorder) return null
  recorder = v
  try { if (v) localStorage.setItem(RECORDER_STORAGE, v); else localStorage.removeItem(RECORDER_STORAGE) } catch { /* storage blocked: this tab only */ }
  version++
  listeners.forEach((listener) => listener())
  return null
}
export const recorderId = () => recorder
export function useRecorderId(): string {
  return useSyncExternalStore(subscribe, recorderId, recorderId)
}
/** Who the server records for this tab, as the server decides it: API key ID first, then the recorder ID. */
export const actorIdentity = () => credential ? `key:${credential.keyId}` : recorder ? `user:${recorder}` : ''
export function useActorIdentity(): string {
  return useSyncExternalStore(subscribe, actorIdentity, actorIdentity)
}

export function credentialHeaders(existing?: HeadersInit): Headers {
  const headers = new Headers(existing)
  if (credential) {
    headers.set('X-ScenarioDB-Key-Id', credential.keyId)
    headers.set('X-ScenarioDB-API-Key', credential.secret)
  }
  if (recorder) headers.set(RECORDER_HEADER, recorder)
  return headers
}
