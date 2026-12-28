export type LastReadPosition = {
  surah: number;
  ayah: number | null;
  page: number;
  view: 'reading';
  nameAr: string;
  nameEn: string;
  updatedAt: string;
};

const LAST_READ_KEY = 'qke_last_read';

export function saveLastRead(pos: Omit<LastReadPosition, 'updatedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: LastReadPosition = {
      ...pos,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem(LAST_READ_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function loadLastRead(): LastReadPosition | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_READ_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastReadPosition>;
    if (
      typeof parsed.surah !== 'number' ||
      !Number.isInteger(parsed.surah) ||
      parsed.surah < 1 ||
      parsed.surah > 114 ||
      typeof parsed.page !== 'number' ||
      !Number.isInteger(parsed.page) ||
      parsed.page < 1 ||
      parsed.page > 604
    ) {
      return null;
    }
    return {
      surah: parsed.surah,
      ayah: typeof parsed.ayah === 'number' && parsed.ayah >= 1 ? parsed.ayah : null,
      page: parsed.page,
      view: 'reading',
      nameAr: typeof parsed.nameAr === 'string' ? parsed.nameAr : '',
      nameEn: typeof parsed.nameEn === 'string' ? parsed.nameEn : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : ''
    };
  } catch {
    return null;
  }
}
