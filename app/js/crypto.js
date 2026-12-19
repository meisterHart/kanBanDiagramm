'use strict';

/* =========================================================
   Verschlüsselung der Sicherungen (Web Crypto API).
   - Schlüssel: PBKDF2 mit SHA-256, 600.000 Iterationen, 16 Byte Salt
   - Verschlüsselung: AES-256-GCM, 12 Byte zufälliger IV je Datei
   Jede Datei enthält Salt, Iterationen und IV, sodass sie allein mit
   dem Passwort wieder entschlüsselt werden kann.
   ========================================================= */

const ENC_FORMAT = 'kanban-backup-encrypted';
const ENC_VERSION = 1;
const PBKDF2_ITERATIONS = 600000;
const ENC_AAD = new TextEncoder().encode(`${ENC_FORMAT}/${ENC_VERSION}`);
const KEY_CHECK_TEXT = 'kanban-key-check';

const cryptoAvailable = !!(window.crypto && crypto.subtle);

function bytesToB64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i += 0x8000) bin += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

async function deriveKey(password, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false, // nicht exportierbar
    ['encrypt', 'decrypt'],
  );
}

async function aesEncrypt(key, text) {
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: ENC_AAD }, key, new TextEncoder().encode(text));
  return { iv: bytesToB64(iv), data: bytesToB64(data) };
}

async function aesDecrypt(key, { iv, data }) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(iv), additionalData: ENC_AAD }, key, b64ToBytes(data));
  return new TextDecoder().decode(plain);
}

/** Verschlüsselt Text zu einer JSON-Hülle (das Format-Feld steht bewusst ganz vorne). */
async function encryptToEnvelope(key, saltB64, iterations, text) {
  const { iv, data } = await aesEncrypt(key, text);
  return JSON.stringify({
    format: ENC_FORMAT,
    version: ENC_VERSION,
    created: new Date().toISOString(),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: saltB64 },
    cipher: { name: 'AES-GCM', iv },
    data,
  }, null, 2);
}

const isEncryptedEnvelope = (obj) => !!obj && obj.format === ENC_FORMAT;

/** Wirft einen Fehler, wenn der Schlüssel (also das Passwort) nicht passt. */
function decryptEnvelope(key, env) {
  return aesDecrypt(key, { iv: env.cipher.iv, data: env.data });
}

async function createKeyCheck(key) {
  return aesEncrypt(key, KEY_CHECK_TEXT);
}

async function verifyKeyCheck(key, check) {
  try {
    return (await aesDecrypt(key, check)) === KEY_CHECK_TEXT;
  } catch {
    return false;
  }
}

/* ---------- IndexedDB: Schlüssel auf diesem PC merken ---------- */
/* CryptoKey-Objekte lassen sich speichern, bleiben aber nicht exportierbar. */

function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kanban-app', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const req = db.transaction('kv').objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    if (value === undefined) tx.objectStore('kv').delete(key);
    else tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
