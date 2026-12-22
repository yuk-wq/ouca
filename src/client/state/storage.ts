// 端末の保存（お気に入り、前回の名前、端末ID）の抽象。メニューは保存しない（設計書 §4.2、§4.6）。

export interface ClientStorage {
  getFavorites(): string[];
  setFavorites(ids: string[]): void;
  getLastName(): string;
  setLastName(name: string): void;
  getDeviceId(): string;
  setDeviceId(id: string): void;
}

const KEYS = {
  favorites: 'ouca:favorites',
  lastName: 'ouca:lastName',
  deviceId: 'ouca:deviceId',
} as const;

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 端末の保存が使えない環境でも画面を動かす
  }
}

/** ブラウザの localStorage を使う保存。プロパティ取得も含めて try/catch で囲む。 */
export function createBrowserClientStorage(): ClientStorage {
  return {
    getFavorites() {
      const raw = readKey(KEYS.favorites);
      if (!raw) return [];
      try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.every((v) => typeof v === 'string') ? parsed : [];
      } catch {
        return [];
      }
    },
    setFavorites(ids) {
      writeKey(KEYS.favorites, JSON.stringify(ids));
    },
    getLastName() {
      return readKey(KEYS.lastName) ?? '';
    },
    setLastName(name) {
      writeKey(KEYS.lastName, name);
    },
    getDeviceId() {
      return readKey(KEYS.deviceId) ?? '';
    },
    setDeviceId(id) {
      writeKey(KEYS.deviceId, id);
    },
  };
}

/** 公開前のプレビュー用。ブラウザの保存を読み書きせず、その画面の間だけメモリに持つ。 */
export function createMemoryClientStorage(): ClientStorage {
  let favorites: string[] = [];
  let lastName = '';
  let deviceId = '';
  return {
    getFavorites: () => [...favorites],
    setFavorites: (ids) => {
      favorites = [...ids];
    },
    getLastName: () => lastName,
    setLastName: (name) => {
      lastName = name;
    },
    getDeviceId: () => deviceId,
    setDeviceId: (id) => {
      deviceId = id;
    },
  };
}
