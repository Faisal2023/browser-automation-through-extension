export interface Settings {
  apiKey: string;
  model: string;
  strict: boolean;
  speak: boolean;
}

export const defaultSettings: Settings = {
  apiKey: '',
  model: 'gemini-flash-latest',
  strict: false,
  speak: false,
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = await browser.storage.local.get('settings');
  return { ...defaultSettings, ...(settings as Partial<Settings> | undefined) };
}

export const saveSettings = (settings: Settings) => browser.storage.local.set({ settings });
