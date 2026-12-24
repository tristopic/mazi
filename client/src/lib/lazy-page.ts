import { lazy, type ComponentType } from 'react';

const RELOADED = 'mazi_page_reloaded';

/**
 * A page that is fetched when it is first opened.
 *
 * After an update of the platform, a tab left open asks for files that are
 * gone. It then loads the new version once; if that does not help, the error
 * is shown like any other.
 */
export function page<C extends ComponentType<any>>(load: () => Promise<{ default: C }>) {
  return lazy(async () => {
    try {
      const loaded = await load();
      try { sessionStorage.removeItem(RELOADED); } catch { /* storage is closed */ }
      return loaded;
    } catch (error) {
      let first = false;
      try { first = !sessionStorage.getItem(RELOADED); sessionStorage.setItem(RELOADED, '1'); } catch { /* storage is closed */ }
      if (!first) throw error;
      window.location.reload();
      return new Promise<never>(() => {});
    }
  });
}
