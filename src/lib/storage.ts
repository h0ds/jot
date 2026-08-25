import { Store } from "@tauri-apps/plugin-store";
import { isTauri } from "./platform";

const MEMORY = new Map<string, unknown>();
let store: Store | null = null;

async function getStore(): Promise<Store | null> {
  if (!isTauri()) return null;
  if (!store) {
    store = await Store.load("settings.json");
  }
  return store;
}

export async function storageGet<T>(key: string): Promise<T | null> {
  const s = await getStore();
  if (!s) {
    const raw = localStorage.getItem(`letter:${key}`);
    if (raw == null) return (MEMORY.get(key) as T | undefined) ?? null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  return (await s.get<T>(key)) ?? null;
}

export async function storageSet(key: string, value: unknown): Promise<void> {
  const s = await getStore();
  if (!s) {
    MEMORY.set(key, value);
    localStorage.setItem(`letter:${key}`, JSON.stringify(value));
    return;
  }
  await s.set(key, value);
  await s.save();
}

export async function storageDelete(key: string): Promise<void> {
  const s = await getStore();
  if (!s) {
    MEMORY.delete(key);
    localStorage.removeItem(`letter:${key}`);
    return;
  }
  await s.delete(key);
  await s.save();
}
