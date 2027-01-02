import { registerPlugin } from '@capacitor/core';
import type { AccessCodeRecord, AppConfig } from '../types';
import { isNativeApiConfigured, isNativeCapacitorRuntime } from './apiBridge';

const LS_LOCAL_OWNER_CRED_KEY = 'editsat_local_owner_cred_v1';
const LS_LOCAL_OWNER_BIO_KEY = 'editsat_local_owner_bio_v1';
const LS_LOCAL_CODES_KEY = 'editsat_local_codes_v1';
const LS_LOCAL_CONFIG_KEY = 'editsat_local_app_config_v1';
const IDB_LOCAL_VAULT_NAME = 'editsat_local_vault_idb_v1';
const IDB_LOCAL_VAULT_STORE = 'kv';
const PBKDF2_ITERATIONS = 120_000;
const LOCAL_TOKEN_PREFIX = 'local_apk_';

function openLocalVaultIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_LOCAL_VAULT_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_LOCAL_VAULT_STORE)) {
          db.createObjectStore(IDB_LOCAL_VAULT_STORE);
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

async function vaultIdbGet<T>(key: string): Promise<T | null> {
  const db = await openLocalVaultIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_LOCAL_VAULT_STORE, 'readonly');
      const req = tx.objectStore(IDB_LOCAL_VAULT_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

async function vaultIdbSet(key: string, value: unknown): Promise<void> {
  const db = await openLocalVaultIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_LOCAL_VAULT_STORE, 'readwrite');
      tx.objectStore(IDB_LOCAL_VAULT_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

async function vaultIdbDelete(key: string): Promise<void> {
  const db = await openLocalVaultIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_LOCAL_VAULT_STORE, 'readwrite');
      tx.objectStore(IDB_LOCAL_VAULT_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

export async function hydrateLocalOwnerAuth(): Promise<{
  hasPassword: boolean;
  bioEnabled: boolean;
}> {
  let hasPassword = hasLocalOwnerPassword();
  if (!hasPassword) {
    const idbCred = await vaultIdbGet<LocalOwnerCred>(LS_LOCAL_OWNER_CRED_KEY);
    if (idbCred && typeof idbCred.hashHex === 'string' && idbCred.hashHex.length === 64) {
      try {
        localStorage.setItem(LS_LOCAL_OWNER_CRED_KEY, JSON.stringify(idbCred));
        hasPassword = true;
      } catch {
        // ignore
      }
    }
  } else {
    const current = readLocalOwnerCred();
    if (current) vaultIdbSet(LS_LOCAL_OWNER_CRED_KEY, current).catch(() => {});
  }

  let bioEnabled = isLocalOwnerBiometricEnabled();
  if (!bioEnabled) {
    const idbBio = await vaultIdbGet<{ enabled?: boolean; createdAt?: string }>(LS_LOCAL_OWNER_BIO_KEY);
    if (idbBio?.enabled === true) {
      try {
        localStorage.setItem(LS_LOCAL_OWNER_BIO_KEY, JSON.stringify(idbBio));
        bioEnabled = true;
      } catch {
        // ignore
      }
    }
  }

  return { hasPassword, bioEnabled };
}

interface NativeBiometricPluginInterface {
  isAvailable(): Promise<{ available: boolean; code?: number }>;
  authenticate(options: {
    title?: string;
    subtitle?: string;
  }): Promise<{ verified: boolean; code?: number; message?: string }>;
}

const NativeBiometric = registerPlugin<NativeBiometricPluginInterface>('NativeBiometric');

interface LocalOwnerCred {
  saltHex: string;
  hashHex: string;
  iterations: number;
  createdAt: string;
}

/**
 * True only inside the installed Capacitor Android APK when no external HTTPS
 * backend server URL (VITE_API_BASE_URL or owner-saved URL) has been configured.
 * Web browsers and server-connected APKs always continue using server.ts.
 */
export function isStandaloneApkMode(): boolean {
  return isNativeCapacitorRuntime() && !isNativeApiConfigured();
}

export function isLocalApkToken(token: string | null | undefined): boolean {
  return typeof token === 'string' && token.startsWith(LOCAL_TOKEN_PREFIX) && token.length > 24;
}

let activeLocalToken: string | null = null;

function createInMemoryLocalToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const tok = `${LOCAL_TOKEN_PREFIX}${bytesToHex(bytes)}`;
  activeLocalToken = tok;
  return tok;
}

export function hasActiveLocalSessionToken(token: string | null | undefined): boolean {
  return Boolean(activeLocalToken && token && token === activeLocalToken);
}

export function clearLocalOwnerSession(): void {
  activeLocalToken = null;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const ab = new ArrayBuffer(Math.floor(clean.length / 2));
  const out = new Uint8Array(ab);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePasswordHashHex(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function readLocalOwnerCred(): LocalOwnerCred | null {
  try {
    const raw = localStorage.getItem(LS_LOCAL_OWNER_CRED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalOwnerCred>;
    if (
      typeof parsed.saltHex === 'string' &&
      parsed.saltHex.length >= 16 &&
      typeof parsed.hashHex === 'string' &&
      parsed.hashHex.length === 64 &&
      typeof parsed.iterations === 'number' &&
      parsed.iterations >= 10_000
    ) {
      return parsed as LocalOwnerCred;
    }
    return null;
  } catch {
    return null;
  }
}

export function hasLocalOwnerPassword(): boolean {
  return Boolean(readLocalOwnerCred());
}

export async function setupLocalOwnerPassword(
  password: string
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const pw = password.trim();
  if (pw.length < 4 || pw.length > 64) {
    return { ok: false, error: 'يجب أن يكون الباسورد بين 4 و64 حرفاً أو رقماً.' };
  }
  if (hasLocalOwnerPassword()) {
    return { ok: false, error: 'تم إعداد باسورد المالك على هذا الهاتف بالفعل.' };
  }
  try {
    const saltAb = new ArrayBuffer(16);
    const salt = new Uint8Array(saltAb);
    crypto.getRandomValues(salt);
    const hashHex = await derivePasswordHashHex(pw, salt, PBKDF2_ITERATIONS);
    const cred: LocalOwnerCred = {
      saltHex: bytesToHex(salt),
      hashHex,
      iterations: PBKDF2_ITERATIONS,
      createdAt: new Date().toISOString(),
    };
    localStorage.setItem(LS_LOCAL_OWNER_CRED_KEY, JSON.stringify(cred));
    vaultIdbSet(LS_LOCAL_OWNER_CRED_KEY, cred).catch(() => {});
    return { ok: true, token: createInMemoryLocalToken() };
  } catch {
    return { ok: false, error: 'تعذّر حفظ باسورد المالك على هذا الهاتف.' };
  }
}

export async function verifyLocalOwnerPassword(
  password: string
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const pw = password.trim();
  if (!pw) {
    return { ok: false, error: 'أدخل باسورد المالك.' };
  }
  const cred = readLocalOwnerCred();
  if (!cred) {
    return { ok: false, error: 'لم يتم تعيين باسورد المالك على هذا الهاتف بعد.' };
  }
  try {
    const computed = await derivePasswordHashHex(pw, hexToBytes(cred.saltHex), cred.iterations);
    if (!timingSafeEqualHex(computed, cred.hashHex)) {
      return { ok: false, error: 'باسورد المالك غير صحيح.' };
    }
    return { ok: true, token: createInMemoryLocalToken() };
  } catch {
    return { ok: false, error: 'تعذّر التحقق من باسورد المالك الآن.' };
  }
}

export async function changeLocalOwnerPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const curCheck = await verifyLocalOwnerPassword(currentPassword);
  if (!curCheck.ok) return curCheck;
  const nxt = newPassword.trim();
  if (nxt.length < 4 || nxt.length > 64) {
    return { ok: false, error: 'يجب أن يكون الباسورد الجديد بين 4 و64 حرفاً أو رقماً.' };
  }
  try {
    const saltAb = new ArrayBuffer(16);
    const salt = new Uint8Array(saltAb);
    crypto.getRandomValues(salt);
    const hashHex = await derivePasswordHashHex(nxt, salt, PBKDF2_ITERATIONS);
    const cred: LocalOwnerCred = {
      saltHex: bytesToHex(salt),
      hashHex,
      iterations: PBKDF2_ITERATIONS,
      createdAt: new Date().toISOString(),
    };
    localStorage.setItem(LS_LOCAL_OWNER_CRED_KEY, JSON.stringify(cred));
    vaultIdbSet(LS_LOCAL_OWNER_CRED_KEY, cred).catch(() => {});
    return { ok: true, token: createInMemoryLocalToken() };
  } catch {
    return { ok: false, error: 'تعذّر تحديث باسورد المالك على هذا الهاتف.' };
  }
}

/* ============================================================================
   Local Owner Fingerprint / Biometric Auth (Native Android BiometricPrompt)
   Zero external server required — works on Android 6.0 through Android 15+
============================================================================ */

export function isLocalOwnerBiometricEnabled(): boolean {
  try {
    const raw = localStorage.getItem(LS_LOCAL_OWNER_BIO_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { enabled?: boolean };
    return parsed?.enabled === true;
  } catch {
    return false;
  }
}

export async function isNativeBiometricAvailable(): Promise<boolean> {
  if (!isNativeCapacitorRuntime()) return false;
  try {
    const res = await NativeBiometric.isAvailable();
    return Boolean(res?.available);
  } catch {
    return false;
  }
}

export async function authenticateWithNativeBiometric(
  title: string,
  subtitle = ''
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await NativeBiometric.authenticate({ title, subtitle });
    if (res?.verified) return { ok: true };
    if (res?.code === 10 || res?.code === 13) {
      return { ok: false, error: 'تم إلغاء البصمة.' };
    }
    return { ok: false, error: res?.message || 'تعذّر التحقق بالبصمة.' };
  } catch {
    return { ok: false, error: 'تعذّر تشغيل مستشعر البصمة على هذا الجهاز.' };
  }
}

export async function enableLocalOwnerBiometric(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  if (isNativeCapacitorRuntime()) {
    const available = await isNativeBiometricAvailable();
    if (!available) {
      return { ok: false, error: 'أضف بصمة أو قفل شاشة في إعدادات الهاتف أولاً.' };
    }
    const authRes = await authenticateWithNativeBiometric('تفعيل بصمة المدير');
    if (!authRes.ok) return authRes;
    try {
      const bioRecord = { enabled: true, createdAt: new Date().toISOString() };
      localStorage.setItem(LS_LOCAL_OWNER_BIO_KEY, JSON.stringify(bioRecord));
      vaultIdbSet(LS_LOCAL_OWNER_BIO_KEY, bioRecord).catch(() => {});
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذّر حفظ إعداد البصمة.' };
    }
  }

  return { ok: false, error: 'البصمة المحلية متاحة داخل نسخة الأندرويد.' };
}

export function disableLocalOwnerBiometric(): void {
  try {
    localStorage.removeItem(LS_LOCAL_OWNER_BIO_KEY);
  } catch {
    // ignore
  }
  vaultIdbDelete(LS_LOCAL_OWNER_BIO_KEY).catch(() => {});
}

export async function loginLocalOwnerWithBiometric(): Promise<
  { ok: true; token: string } | { ok: false; error: string }
> {
  if (!isLocalOwnerBiometricEnabled()) {
    return { ok: false, error: 'فعّل بصمة المدير من لوحة المالك أولاً.' };
  }
  const authRes = await authenticateWithNativeBiometric('دخول المدير بالبصمة');
  if (!authRes.ok) return authRes;
  return { ok: true, token: createInMemoryLocalToken() };
}

/* ============================================================================
   Local APK AppConfig Overrides (persisted directly on the device)
============================================================================ */

export function loadLocalApkConfigOverride(): Partial<AppConfig> | null {
  try {
    const raw = localStorage.getItem(LS_LOCAL_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Partial<AppConfig>) : null;
  } catch {
    return null;
  }
}

export function saveLocalApkConfigOverride(config: AppConfig): void {
  try {
    localStorage.setItem(LS_LOCAL_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

/* ============================================================================
   Local APK Access Codes Vault (no external server required)
============================================================================ */

export function listLocalCodes(): AccessCodeRecord[] {
  try {
    const raw = localStorage.getItem(LS_LOCAL_CODES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AccessCodeRecord =>
        Boolean(item && typeof item === 'object' && typeof (item as AccessCodeRecord).codeHash === 'string')
    );
  } catch {
    return [];
  }
}

function writeLocalCodes(codes: AccessCodeRecord[]): void {
  try {
    localStorage.setItem(LS_LOCAL_CODES_KEY, JSON.stringify(codes));
  } catch {
    // ignore storage quota errors
  }
}

export function addLocalCodes(items: AccessCodeRecord[]): void {
  const current = listLocalCodes();
  const byHash = new Map<string, AccessCodeRecord>();
  for (const c of current) byHash.set(c.codeHash, c);
  for (const item of items) byHash.set(item.codeHash, item);
  writeLocalCodes(Array.from(byHash.values()));
}

export function updateLocalCode(
  codeHash: string,
  patch: Partial<AccessCodeRecord>
): AccessCodeRecord | null {
  const current = listLocalCodes();
  let updated: AccessCodeRecord | null = null;
  const next = current.map((rec) => {
    if (rec.codeHash !== codeHash) return rec;
    updated = { ...rec, ...patch, updatedAt: new Date().toISOString() };
    return updated;
  });
  if (updated) writeLocalCodes(next);
  return updated;
}

export function deleteLocalCode(codeHash: string): void {
  writeLocalCodes(listLocalCodes().filter((c) => c.codeHash !== codeHash));
}

export function bulkDeleteLocalCodes(codeHashes: string[]): void {
  const drop = new Set(codeHashes);
  writeLocalCodes(listLocalCodes().filter((c) => !drop.has(c.codeHash)));
}

export function bulkExtendLocalCodes(daysToAdd: number, scope: 'active' | 'all'): void {
  const nowMs = Date.now();
  const addMs = Math.floor(daysToAdd) * 86_400_000;
  const nowIso = new Date().toISOString();
  const next = listLocalCodes().map((rec) => {
    if (scope === 'active' && !rec.active) return rec;
    const baseMs = rec.expiresAt && new Date(rec.expiresAt).getTime() > nowMs ? new Date(rec.expiresAt).getTime() : nowMs;
    return {
      ...rec,
      expiresAt: new Date(baseMs + addMs).toISOString(),
      active: true,
      durationDays: Math.floor(daysToAdd),
      renewCount: (rec.renewCount || 0) + 1,
      lastRenewedAt: nowIso,
      updatedAt: nowIso,
    };
  });
  writeLocalCodes(next);
}

export function unlinkAllLocalCodes(): void {
  const nowIso = new Date().toISOString();
  writeLocalCodes(
    listLocalCodes().map((rec) => ({
      ...rec,
      deviceId: '',
      deviceFingerprint: '',
      deviceLabel: '',
      passkeyCredId: '',
      passkeyLabel: '',
      boundIp: '',
      updatedAt: nowIso,
    }))
  );
}

export function verifyLocalCode(params: {
  codeHash: string;
  deviceId: string;
  deviceFingerprint: string;
  deviceLabel: string;
  verifiedPasskeyCredId?: string;
}): { found: false } | { found: true; ok: false; error: string } | { found: true; ok: true; record: AccessCodeRecord } {
  const rec = listLocalCodes().find((c) => c.codeHash === params.codeHash);
  if (!rec) return { found: false };
  if (!rec.active) return { found: true, ok: false, error: 'تم إيقاف هذا الكود من الإدارة.' };
  if (rec.expiresAt && new Date(rec.expiresAt).getTime() < Date.now()) {
    return { found: true, ok: false, error: 'انتهت صلاحية الكود.' };
  }
  const storedFp = (rec.deviceFingerprint || '').trim();
  const storedDeviceId = (rec.deviceId || '').trim();
  if (storedFp && storedFp !== params.deviceFingerprint) {
    return { found: true, ok: false, error: 'هذا الكود مرتبط بهاتف آخر ولا يمكن استخدامه على هذا الجهاز.' };
  }
  if (!storedFp && storedDeviceId && storedDeviceId !== params.deviceId) {
    return { found: true, ok: false, error: 'هذا الكود مرتبط بهاتف آخر.' };
  }
  if (params.verifiedPasskeyCredId && rec.passkeyCredId && rec.passkeyCredId !== params.verifiedPasskeyCredId) {
    return { found: true, ok: false, error: 'بصمة الهاتف غير مطابقة لهذا الكود. ادخل بالكود ثم أعد تفعيل البصمة.' };
  }
  const updated = updateLocalCode(rec.codeHash, {
    deviceId: params.deviceId,
    deviceFingerprint: storedFp || params.deviceFingerprint,
    deviceLabel: params.deviceLabel,
    lastUsedAt: new Date().toISOString(),
  });
  return { found: true, ok: true, record: updated || rec };
}
