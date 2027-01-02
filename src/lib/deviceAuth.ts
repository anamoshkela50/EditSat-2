import type { AccessCodeRecord, AuthSession } from '../types';
import { isNativeCapacitorRuntime } from './apiBridge';
import {
  authenticateWithNativeBiometric,
  enableLocalOwnerBiometric,
  isNativeBiometricAvailable,
  isStandaloneApkMode,
  loginLocalOwnerWithBiometric,
} from './localApkAuth';
import { getOrCreateDeviceId, sha256Hex } from './utils';

const IDB_NAME = 'satnexus_device_auth_v1';
const IDB_STORE = 'kv';
const LS_SESSION_KEY = 'satnexus_session_v1';
const LS_PASSKEY_KEY = 'satnexus_passkey_v1';
const IDB_DEVICE_KEY = 'device_id';
const IDB_SESSION_KEY = 'session';
const IDB_PASSKEY_KEY = 'passkey';

export interface LocalPasskeyMeta {
  credId: string;
  codeHash: string;
  label: string;
  createdAt: string;
}

export interface PhoneIdentity {
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel: string;
}

/* ============================================================================
   IndexedDB Resilience Layer (survives partial cache clears)
============================================================================ */

function openAuthDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openAuthDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openAuthDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openAuthDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

/* ============================================================================
   Persistent Device ID & Cross-Browser Phone Hardware Fingerprint
   (NO IP dependency — identical across Chrome, Samsung Internet, Edge, Firefox)
============================================================================ */

export async function getOrCreatePersistentDeviceId(): Promise<string> {
  try {
    const lsId = localStorage.getItem('satnexus_device_id');
    if (lsId && lsId.length >= 12) {
      idbSet(IDB_DEVICE_KEY, lsId).catch(() => {});
      return lsId;
    }
  } catch {
    // fallback to IDB
  }
  const fromIdb = await idbGet<string>(IDB_DEVICE_KEY);
  if (fromIdb && fromIdb.length >= 12) {
    try {
      localStorage.setItem('satnexus_device_id', fromIdb);
    } catch {
      // ignore
    }
    return fromIdb;
  }
  const fresh = getOrCreateDeviceId();
  idbSet(IDB_DEVICE_KEY, fresh).catch(() => {});
  return fresh;
}

function normalizeGpuFamily(rawRenderer: string): string {
  const s = rawRenderer.toLowerCase().replace(/\s+/g, ' ');
  const m = s.match(/(adreno\s*\(?\s*tm\s*\)?\s*\d+|mali[- ]?[gt]?\d+[a-z0-9]*|apple\s*gpu|powervr\s*[a-z0-9]+|xclipse\s*\d+|immortalis[- ]?[a-z0-9]+|geforce\s*[a-z0-9]+|radeon\s*[a-z0-9]+|intel\s*\(?\s*r\s*\)?\s*[a-z0-9\s]+hd\s*\d*)/i);
  if (m) return m[1].replace(/\(tm\)|\(r\)|\s+/g, '').trim();
  return s.replace(/angle\s*\(|\)|direct3d\w*|opengl|vulkan|metal/gi, '').replace(/[^a-z0-9]+/g, '').slice(0, 32);
}

function getWebglRendererToken(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return String(gl.getParameter(gl.RENDERER) || '');
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return renderer.replace(/ANGLE\s*\(|\)/gi, '').replace(/\s+/g, ' ').trim().slice(0, 64);
  } catch {
    return '';
  }
}

function detectPlatformFamily(): { family: string; model: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const platform = typeof navigator !== 'undefined' ? (navigator.platform || '').toLowerCase() : '';

  if (/android/i.test(ua)) {
    const m = ua.match(/Android\s+[\d.]+;\s*(?:[a-z]{2}(?:-[a-z]{2})?;\s*)?([^;)]+?)(?:\s+Build\/|\))/i);
    const rawModel = m?.[1]?.trim() || '';
    const cleanModel = /^K$/i.test(rawModel) || /mobile/i.test(rawModel) ? '' : rawModel.slice(0, 40);
    return { family: 'Android', model: cleanModel };
  }
  if (/iphone/i.test(ua)) return { family: 'iOS', model: 'iPhone' };
  if (/ipad/i.test(ua)) return { family: 'iPadOS', model: 'iPad' };
  if (/win/i.test(platform) || /windows/i.test(ua)) return { family: 'Windows', model: 'PC' };
  if (/mac/i.test(platform) || /macintosh/i.test(ua)) return { family: 'macOS', model: 'Mac' };
  if (/linux/i.test(platform) || /linux/i.test(ua)) return { family: 'Linux', model: 'Device' };
  return { family: 'Device', model: '' };
}

let cachedPhoneIdentity: { fp: string; label: string } | null = null;

/**
 * Generates a browser-independent hardware/OS fingerprint hash so the same physical phone
 * works consistently across Chrome, Edge, Samsung Internet, Firefox, Opera, and PWA,
 * with ZERO dependency on IP address, zoom/DPR, or browser version strings.
 */
export async function computePhoneIdentity(): Promise<PhoneIdentity> {
  const deviceId = await getOrCreatePersistentDeviceId();
  if (cachedPhoneIdentity) {
    return {
      deviceId,
      deviceFingerprint: cachedPhoneIdentity.fp,
      deviceLabel: cachedPhoneIdentity.label,
    };
  }

  const { family, model: uaModel } = detectPlatformFamily();
  let model = uaModel;

  try {
    const uaData = (navigator as Navigator & {
      userAgentData?: { getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string; platform?: string }> };
    }).userAgentData;
    if (uaData?.getHighEntropyValues) {
      const vals = await uaData.getHighEntropyValues(['model', 'platform']);
      if (vals?.model && vals.model.trim()) {
        model = vals.model.trim().slice(0, 40);
      }
    }
  } catch {
    // non-Chromium browsers fall back to UA + hardware traits
  }

  const scr = typeof window !== 'undefined' ? window.screen : null;
  const minSide = scr ? Math.min(scr.width, scr.height) : 0;
  const maxSide = scr ? Math.max(scr.width, scr.height) : 0;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 0 : 0;
  const touchCapable = typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0 ? 1 : 0;
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();
  const gpuRaw = getWebglRendererToken();
  const gpuKey = normalizeGpuFamily(gpuRaw);

  // Only include traits stable across ALL browsers and zoom levels on the same physical phone
  const fingerprintParts = [
    'v2',
    family.toLowerCase(),
    `${minSide}x${maxSide}`,
    `cpu:${cores}`,
    `touch:${touchCapable}`,
    `tz:${tz.toLowerCase()}`,
    `gpu:${gpuKey}`,
  ];
  const rawSig = fingerprintParts.join('|');
  const hash = await sha256Hex(rawSig);
  const fp = `ph_${hash.slice(0, 40)}`;
  const deviceLabel = [family, model, gpuRaw ? gpuRaw.split(',')[0].trim().slice(0, 28) : '']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 110);

  cachedPhoneIdentity = { fp, label: deviceLabel || family };
  return {
    deviceId,
    deviceFingerprint: cachedPhoneIdentity.fp,
    deviceLabel: cachedPhoneIdentity.label,
  };
}

/* ============================================================================
   Persistent Session Helpers (localStorage + IndexedDB)
============================================================================ */

export function savePersistentSession(session: AuthSession): void {
  try {
    localStorage.setItem(LS_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore quota errors
  }
  idbSet(IDB_SESSION_KEY, session).catch(() => {});
}

export async function restorePersistentSession(): Promise<AuthSession | null> {
  try {
    const raw = localStorage.getItem(LS_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthSession;
      if (parsed?.mode === 'code' || parsed?.mode === 'owner') {
        idbSet(IDB_SESSION_KEY, parsed).catch(() => {});
        return parsed;
      }
    }
  } catch {
    // try IndexedDB
  }
  const fromIdb = await idbGet<AuthSession>(IDB_SESSION_KEY);
  if (fromIdb && (fromIdb.mode === 'code' || fromIdb.mode === 'owner')) {
    try {
      localStorage.setItem(LS_SESSION_KEY, JSON.stringify(fromIdb));
    } catch {
      // ignore
    }
    return fromIdb;
  }
  return null;
}

export function clearPersistentSession(): void {
  try {
    localStorage.removeItem(LS_SESSION_KEY);
  } catch {
    // ignore
  }
  idbDelete(IDB_SESSION_KEY).catch(() => {});
}

/* ============================================================================
   WebAuthn Phone Biometric Login (Fingerprint / Face ID / Screen Lock)
============================================================================ */

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(padded);
  const ab = new ArrayBuffer(bin.length);
  const out = new Uint8Array(ab);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function isBiometricSupported(): Promise<boolean> {
  if (isNativeCapacitorRuntime()) {
    return isNativeBiometricAvailable();
  }
  try {
    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      !('PublicKeyCredential' in window) ||
      typeof navigator.credentials?.create !== 'function'
    ) {
      return false;
    }
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return false;
  }
}

export function loadLocalPasskeyMeta(): LocalPasskeyMeta | null {
  try {
    const raw = localStorage.getItem(LS_PASSKEY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalPasskeyMeta;
    return parsed?.credId && parsed?.codeHash ? parsed : null;
  } catch {
    return null;
  }
}

export async function restoreLocalPasskeyMeta(): Promise<LocalPasskeyMeta | null> {
  const ls = loadLocalPasskeyMeta();
  if (ls) return ls;
  const fromIdb = await idbGet<LocalPasskeyMeta>(IDB_PASSKEY_KEY);
  if (fromIdb?.credId && fromIdb?.codeHash) {
    try {
      localStorage.setItem(LS_PASSKEY_KEY, JSON.stringify(fromIdb));
    } catch {
      // ignore
    }
    return fromIdb;
  }
  return null;
}

export function saveLocalPasskeyMeta(meta: LocalPasskeyMeta): void {
  try {
    localStorage.setItem(LS_PASSKEY_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
  idbSet(IDB_PASSKEY_KEY, meta).catch(() => {});
}

export function clearLocalPasskeyMeta(): void {
  try {
    localStorage.removeItem(LS_PASSKEY_KEY);
  } catch {
    // ignore
  }
  idbDelete(IDB_PASSKEY_KEY).catch(() => {});
}

function mapWebAuthnError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : '';
  if (name === 'SecurityError' || /iframe|permissions policy|not allowed.*frame/i.test(msg)) {
    return 'المتصفح داخل المعاينة يمنع البصمة. افتح رابط التطبيق مباشرة في المتصفح أو ثبّته على هاتفك لتفعيل البصمة.';
  }
  if (name === 'NotAllowedError' || /cancel|abort/i.test(msg)) {
    return 'تم إلغاء عملية التحقق بالبصمة.';
  }
  if (name === 'NotSupportedError') {
    return 'هذا الهاتف أو المتصفح لا يدعم الدخول بالبصمة حالياً.';
  }
  return 'تعذّر إتمام التحقق بالبصمة. جرّب فتح التطبيق مباشرة في Chrome أو Safari.';
}

export async function registerPhoneBiometric(params: {
  codeHash: string;
  userLabel: string;
  appName: string;
}): Promise<{ ok: true; meta: LocalPasskeyMeta } | { ok: false; error: string }> {
  if (isNativeCapacitorRuntime()) {
    const available = await isNativeBiometricAvailable();
    if (!available) {
      return { ok: false, error: 'أضف بصمة أو قفل شاشة في إعدادات الهاتف أولاً.' };
    }
    const authRes = await authenticateWithNativeBiometric(
      'تفعيل الدخول بالبصمة',
      params.userLabel || ''
    );
    if (!authRes.ok) {
      return authRes;
    }
    const idBytes = new Uint8Array(16);
    crypto.getRandomValues(idBytes);
    let hex = '';
    for (let i = 0; i < idBytes.length; i++) {
      hex += idBytes[i].toString(16).padStart(2, '0');
    }
    const meta: LocalPasskeyMeta = {
      credId: `native_bio_${hex}`,
      codeHash: params.codeHash,
      label: 'بصمة الهاتف',
      createdAt: new Date().toISOString(),
    };
    saveLocalPasskeyMeta(meta);
    return { ok: true, meta };
  }

  const supported = await isBiometricSupported();
  if (!supported) {
    return { ok: false, error: 'هاتفك أو المتصفح الحالي لا يدعم مستشعر البصمة أو قفل الشاشة.' };
  }

  try {
    const challengeBuf = new ArrayBuffer(32);
    crypto.getRandomValues(new Uint8Array(challengeBuf));
    const userIdBytes = new TextEncoder().encode(params.codeHash.slice(0, 32));
    const userIdBuf = new ArrayBuffer(userIdBytes.length);
    new Uint8Array(userIdBuf).set(userIdBytes);

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: challengeBuf,
        rp: {
          name: params.appName || 'EditSat',
          id: window.location.hostname,
        },
        user: {
          id: userIdBuf,
          name: params.userLabel || 'user',
          displayName: params.userLabel || 'مستخدم',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      return { ok: false, error: 'لم يتم إنشاء البصمة.' };
    }

    const credId = bytesToBase64Url(new Uint8Array(cred.rawId));
    const meta: LocalPasskeyMeta = {
      credId,
      codeHash: params.codeHash,
      label: 'بصمة الهاتف',
      createdAt: new Date().toISOString(),
    };
    saveLocalPasskeyMeta(meta);
    return { ok: true, meta };
  } catch (err) {
    return { ok: false, error: mapWebAuthnError(err) };
  }
}

export async function authenticateWithPhoneBiometric(
  meta: LocalPasskeyMeta
): Promise<{ ok: true; credId: string } | { ok: false; error: string }> {
  if (isNativeCapacitorRuntime()) {
    const available = await isNativeBiometricAvailable();
    if (!available) {
      return { ok: false, error: 'أضف بصمة أو قفل شاشة في إعدادات الهاتف أولاً.' };
    }
    const authRes = await authenticateWithNativeBiometric('الدخول بالبصمة');
    if (!authRes.ok) {
      return authRes;
    }
    return { ok: true, credId: meta.credId };
  }

  const supported = await isBiometricSupported();
  if (!supported) {
    return { ok: false, error: 'هاتفك أو المتصفح الحالي لا يدعم الدخول بالبصمة.' };
  }

  try {
    const challengeBuf = new ArrayBuffer(32);
    crypto.getRandomValues(new Uint8Array(challengeBuf));

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challengeBuf,
        rpId: window.location.hostname,
        allowCredentials: [
          {
            type: 'public-key',
            id: base64UrlToBytes(meta.credId),
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, error: 'تعذّر التحقق بالبصمة.' };
    }
    return { ok: true, credId: bytesToBase64Url(new Uint8Array(assertion.rawId)) };
  } catch (err) {
    return { ok: false, error: mapWebAuthnError(err) };
  }
}

/* ============================================================================
   Owner WebAuthn Passkey (Fingerprint / Face ID Login with Server Verification)
============================================================================ */

export async function registerOwnerPasskey(
  appName: string,
  ownerToken?: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isStandaloneApkMode()) {
    return enableLocalOwnerBiometric();
  }
  const supported = await isBiometricSupported();
  if (!supported) {
    return { ok: false, error: 'هاتفك أو المتصفح الحالي لا يدعم مستشعر البصمة أو قفل الشاشة.' };
  }

  try {
    const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (ownerToken) authHeaders.Authorization = `Bearer ${ownerToken}`;

    const chResp = await fetch('/api/owner/passkey/register-challenge', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders,
    });
    const chData = (await chResp.json().catch(() => ({}))) as { challenge?: string; error?: string };
    if (!chResp.ok || !chData.challenge) {
      return { ok: false, error: chData.error || 'تعذّر بدء تفعيل بصمة المدير.' };
    }

    const challengeBytes = base64UrlToBytes(chData.challenge);
    const userIdBytes = new TextEncoder().encode('editsat-owner');
    const userIdBuf = new ArrayBuffer(userIdBytes.length);
    new Uint8Array(userIdBuf).set(userIdBytes);

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: challengeBytes,
        rp: {
          name: appName || 'EditSat',
          id: window.location.hostname,
        },
        user: {
          id: userIdBuf,
          name: 'owner',
          displayName: 'المدير',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      return { ok: false, error: 'لم يتم إنشاء بصمة المدير.' };
    }

    const response = cred.response as AuthenticatorAttestationResponse;
    const spkiBuf = typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
    const alg = typeof response.getPublicKeyAlgorithm === 'function' ? response.getPublicKeyAlgorithm() : -7;
    if (!spkiBuf) {
      return { ok: false, error: 'المتصفح لا يدعم حفظ بصمة المدير — استخدم Chrome أو Safari محدث.' };
    }

    const regResp = await fetch('/api/owner/passkey/register', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders,
      body: JSON.stringify({
        challenge: chData.challenge,
        credId: bytesToBase64Url(new Uint8Array(cred.rawId)),
        publicKeySpki: bytesToBase64Url(new Uint8Array(spkiBuf)),
        alg,
      }),
    });
    const regData = (await regResp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!regResp.ok || !regData.ok) {
      return { ok: false, error: regData.error || 'تعذّر حفظ بصمة المدير.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: mapWebAuthnError(err) };
  }
}

export async function loginOwnerWithPasskey(): Promise<
  { ok: true; token: string } | { ok: false; error: string }
> {
  if (isStandaloneApkMode()) {
    return loginLocalOwnerWithBiometric();
  }
  const supported = await isBiometricSupported();
  if (!supported) {
    return { ok: false, error: 'هاتفك أو المتصفح الحالي لا يدعم الدخول بالبصمة.' };
  }

  try {
    const chResp = await fetch('/api/owner/passkey/login-challenge', {
      method: 'POST',
      credentials: 'include',
    });
    const chData = (await chResp.json().catch(() => ({}))) as {
      challenge?: string;
      credId?: string;
      error?: string;
    };
    if (!chResp.ok || !chData.challenge || !chData.credId) {
      return { ok: false, error: chData.error || 'لم يتم تفعيل بصمة المدير بعد.' };
    }

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBytes(chData.challenge),
        rpId: window.location.hostname,
        allowCredentials: [
          {
            type: 'public-key',
            id: base64UrlToBytes(chData.credId),
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, error: 'تعذّر التحقق ببصمة المدير.' };
    }

    const resp = assertion.response as AuthenticatorAssertionResponse;
    const verifyResp = await fetch('/api/owner/passkey/verify', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        credId: bytesToBase64Url(new Uint8Array(assertion.rawId)),
        clientDataJSON: bytesToBase64Url(new Uint8Array(resp.clientDataJSON)),
        authenticatorData: bytesToBase64Url(new Uint8Array(resp.authenticatorData)),
        signature: bytesToBase64Url(new Uint8Array(resp.signature)),
      }),
    });
    const verifyData = (await verifyResp.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      error?: string;
    };
    if (!verifyResp.ok || !verifyData.ok || !verifyData.token) {
      return { ok: false, error: verifyData.error || 'تعذّر تسجيل الدخول ببصمة المدير.' };
    }
    return { ok: true, token: verifyData.token };
  } catch (err) {
    return { ok: false, error: mapWebAuthnError(err) };
  }
}

/* ============================================================================
   Partial Single-Character / Digit Access Code Search Helper
============================================================================ */

export function normalizeSearchDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function matchesCodeSearch(rec: AccessCodeRecord, rawInput: string): boolean {
  const rawQ = normalizeSearchDigits(rawInput).trim().toLowerCase();
  if (!rawQ) return true;

  const compactQ = rawQ.replace(/[\s\-_•*]/g, '');
  const plain = normalizeSearchDigits(rec.plainCode || '').toLowerCase();
  const mask = normalizeSearchDigits(rec.mask || '').toLowerCase();
  const hay = normalizeSearchDigits(
    `${plain} ${mask} ${rec.label || ''} ${rec.receiverType || ''} ${rec.deviceLabel || ''} ${rec.deviceId || ''} ${rec.deviceFingerprint || ''} ${rec.lastIp || ''} ${rec.boundIp || ''}`
  ).toLowerCase();

  if (hay.includes(rawQ)) return true;
  if (compactQ) {
    if (plain.replace(/[\s\-_•*]/g, '').includes(compactQ)) return true;
    if (mask.replace(/[\s\-_•*]/g, '').includes(compactQ)) return true;
    if (hay.replace(/[\s\-_•*]/g, '').includes(compactQ)) return true;
  }
  return false;
}
