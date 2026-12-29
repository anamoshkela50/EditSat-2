import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  DeviceEncyclopediaEntry,
  EncryptionGuideEntry,
  SatelliteEncyclopediaEntry,
  SortingTemplate,
} from '../types';
import { normalizeModelName } from './channelOps';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `item_${Date.now().toString(36)}`;
}

export async function loadRemoteSatellites(): Promise<SatelliteEncyclopediaEntry[]> {
  const snap = await getDocs(collection(db, 'satelliteEntries'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      name: String(data.name || ''),
      arabicName: data.arabicName ? String(data.arabicName) : undefined,
      orbitalPosition: String(data.orbitalPosition || ''),
      coverage: String(data.coverage || ''),
      transponders: Array.isArray(data.transponders) ? data.transponders : [],
      updatedDate: String(data.updatedDate || ''),
      isGlobal: true,
    };
  });
}

export async function saveRemoteSatellite(entry: SatelliteEncyclopediaEntry, uid: string): Promise<void> {
  const id = sanitizeId(entry.id);
  await setDoc(doc(db, 'satelliteEntries', id), {
    id,
    name: entry.name.slice(0, 100),
    arabicName: (entry.arabicName || '').slice(0, 100),
    orbitalPosition: entry.orbitalPosition.slice(0, 32),
    coverage: (entry.coverage || '').slice(0, 120),
    transponders: entry.transponders.slice(0, 200),
    updatedDate: entry.updatedDate || new Date().toISOString().slice(0, 10),
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

export async function deleteRemoteSatellite(id: string): Promise<void> {
  await deleteDoc(doc(db, 'satelliteEntries', sanitizeId(id)));
}

export async function loadRemoteDevices(): Promise<DeviceEncyclopediaEntry[]> {
  const snap = await getDocs(collection(db, 'deviceEntries'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      brand: String(data.brand || ''),
      model: String(data.model || ''),
      normalizedModel: data.normalizedModel ? String(data.normalizedModel) : normalizeModelName(`${data.brand} ${data.model}`),
      category: (data.category || 'رسيفر ساتلايت') as DeviceEncyclopediaEntry['category'],
      era: (data.era || 'HD') as DeviceEncyclopediaEntry['era'],
      chipset: String(data.chipset || ''),
      system: String(data.system || ''),
      supportedFormats: Array.isArray(data.supportedFormats) ? data.supportedFormats.map(String) : [],
      latestFirmware: data.latestFirmware ? String(data.latestFirmware) : undefined,
      releaseDate: data.releaseDate ? String(data.releaseDate) : undefined,
      changelog: data.changelog ? String(data.changelog) : undefined,
      updateInstructions: data.updateInstructions ? String(data.updateInstructions) : undefined,
      secretMenuCode: data.secretMenuCode ? String(data.secretMenuCode) : undefined,
      sourceUrl: data.sourceUrl ? String(data.sourceUrl) : undefined,
      notes: String(data.notes || ''),
      isGlobal: true,
    };
  });
}

export async function saveRemoteDevice(entry: DeviceEncyclopediaEntry, uid: string): Promise<void> {
  const id = sanitizeId(entry.id);
  await setDoc(doc(db, 'deviceEntries', id), {
    id,
    brand: entry.brand.slice(0, 80),
    model: entry.model.slice(0, 120),
    normalizedModel: normalizeModelName(`${entry.brand} ${entry.model}`).slice(0, 120),
    category: entry.category,
    era: entry.era,
    chipset: (entry.chipset || '').slice(0, 100),
    system: (entry.system || '').slice(0, 80),
    supportedFormats: (entry.supportedFormats || []).slice(0, 20),
    latestFirmware: (entry.latestFirmware || '').slice(0, 80),
    releaseDate: (entry.releaseDate || '').slice(0, 40),
    changelog: (entry.changelog || '').slice(0, 600),
    updateInstructions: (entry.updateInstructions || '').slice(0, 800),
    secretMenuCode: (entry.secretMenuCode || '').slice(0, 120),
    sourceUrl: (entry.sourceUrl || '').slice(0, 500),
    notes: (entry.notes || '').slice(0, 600),
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

export async function deleteRemoteDevice(id: string): Promise<void> {
  await deleteDoc(doc(db, 'deviceEntries', sanitizeId(id)));
}

export async function loadRemoteEncryptionGuides(): Promise<EncryptionGuideEntry[]> {
  const snap = await getDocs(collection(db, 'encryptionGuides'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: String(data.title || ''),
      system: String(data.system || ''),
      receiverBrand: String(data.receiverBrand || ''),
      remoteCombo: String(data.remoteCombo || ''),
      steps: String(data.steps || ''),
      notes: data.notes ? String(data.notes) : undefined,
      updatedDate: String(data.updatedDate || ''),
      isGlobal: true,
    };
  });
}

export async function saveRemoteEncryptionGuide(entry: EncryptionGuideEntry, uid: string): Promise<void> {
  const id = sanitizeId(entry.id);
  await setDoc(doc(db, 'encryptionGuides', id), {
    id,
    title: entry.title.slice(0, 120),
    system: entry.system.slice(0, 60),
    receiverBrand: (entry.receiverBrand || '').slice(0, 100),
    remoteCombo: (entry.remoteCombo || '').slice(0, 160),
    steps: (entry.steps || '').slice(0, 1000),
    notes: (entry.notes || '').slice(0, 500),
    updatedDate: entry.updatedDate || new Date().toISOString().slice(0, 10),
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

export async function deleteRemoteEncryptionGuide(id: string): Promise<void> {
  await deleteDoc(doc(db, 'encryptionGuides', sanitizeId(id)));
}

export async function loadRemoteSortingTemplates(): Promise<SortingTemplate[]> {
  const snap = await getDocs(collection(db, 'sortingTemplates'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      name: String(data.name || ''),
      description: String(data.description || ''),
      targetPlatform: (data.targetPlatform || 'all') as SortingTemplate['targetPlatform'],
      categoriesOrder: Array.isArray(data.categoriesOrder) ? data.categoriesOrder : [],
      updatedDate: String(data.updatedDate || ''),
      isGlobal: true,
    };
  });
}

export async function saveRemoteSortingTemplate(tpl: SortingTemplate, uid: string): Promise<void> {
  const id = sanitizeId(tpl.id);
  await setDoc(doc(db, 'sortingTemplates', id), {
    id,
    name: tpl.name.slice(0, 100),
    description: (tpl.description || '').slice(0, 300),
    targetPlatform: tpl.targetPlatform || 'all',
    categoriesOrder: tpl.categoriesOrder.slice(0, 30),
    updatedDate: tpl.updatedDate || new Date().toISOString().slice(0, 10),
    createdBy: uid,
    createdAt: serverTimestamp(),
  });
}

export async function deleteRemoteSortingTemplate(id: string): Promise<void> {
  await deleteDoc(doc(db, 'sortingTemplates', sanitizeId(id)));
}
