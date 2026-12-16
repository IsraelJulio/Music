import { Preferences } from '@capacitor/preferences';

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const { value } = await Preferences.get({ key });
    return value === null ? fallback : JSON.parse(value) as T;
  } catch { return fallback; }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await Preferences.set({ key, value: JSON.stringify(value) });
}
