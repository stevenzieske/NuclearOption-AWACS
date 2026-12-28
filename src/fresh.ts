// A tab left open keeps running the page it loaded, and the start script uses it again: it looks for a newer build itself.
export const outdated = (own: string, built: unknown, tried: string | null): built is string => typeof built === 'string' && built !== own && built !== tried;

/** Loads build.js, the only way a page on disk can read a file, and reloads for a newer build. Returns how to stop. */
export function keepFresh(own: string) {
  const look = () => {
    // The query only keeps the browser from answering out of its cache.
    const script = Object.assign(document.createElement('script'), { src: `build.js?${Date.now()}` });
    script.onload = () => {
      script.remove();
      const built = (window as { AWACS_BUILD?: unknown }).AWACS_BUILD;
      if (!outdated(own, built, sessionStorage.getItem('awacs.reloaded'))) return;
      sessionStorage.setItem('awacs.reloaded', built);
      location.reload();
    };
    script.onerror = () => script.remove();
    document.head.append(script);
  };
  const timer = setInterval(look, 3000);
  return () => clearInterval(timer);
}
