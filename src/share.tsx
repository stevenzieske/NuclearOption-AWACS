// "Share with phones": the voice service serves the scope to the home network, and the QR code saves typing.
import { useEffect, useState } from 'preact/hooks';
import type { Point } from './scope.ts';

const PORT = 42681;
type Shared = { url?: string; qr?: string; error?: string };

export function Share({ token, eyes }: { token: string; eyes: Record<string, Point> }) {
  const [shared, setShared] = useState<Shared>({});
  // null only asks: the service keeps sharing over a reload of this page, and ends it with the game.
  const ask = async (share: boolean | null) => {
    try {
      const reply = await fetch(`http://127.0.0.1:${PORT}/${token}`, { method: 'POST', body: JSON.stringify({ share, eyes }) });
      if (!reply.ok) throw new Error(String(reply.status));
      setShared((await reply.json()) as Shared);
      // Switched on to be scanned: show the code straight away.
      if (share) document.getElementById('share-code')?.showPopover();
    } catch {
      setShared(share === null ? {} : { error: 'Needs the voice service, which starts with the game.' });
      if (share) document.getElementById('share-code')?.showPopover();
    }
  };
  // Also tells the service where the bullseye is, for the phones, each time it is set.
  useEffect(() => {
    if (token) void ask(null);
  }, [token, eyes]);

  return (
    <>
      <div class="share">
        <label class="checkbox" title="Show the scope on a phone or tablet in your home network, view only.">
          <input type="checkbox" checked={!!shared.url} disabled={!token} onChange={(e) => void ask(e.currentTarget.checked)} /> Share with phones
        </label>
        <button class="btn btn-sm btn-outline" popovertarget="share-code" disabled={!shared.url && !shared.error} onClick={() => void ask(null)}>
          QR code
        </button>
      </div>
      <div id="share-code" class="modal" popover="auto" role="dialog" aria-labelledby="share-title">
        <div class="modal-header">
          <h2 id="share-title" class="modal-title">
            Scope on a phone or tablet
          </h2>
        </div>
        <div class="modal-body">
          {shared.url ? (
            <>
              <img class="qr" src={shared.qr} alt="QR code with the address below" />
              <p class="share-url">{shared.url}</p>
              <p class="field-hint">Scan it on a device in the same network. Anyone there who listens in can read the address: use it at home only.</p>
            </>
          ) : (
            <p class="note note-danger">{shared.error ?? 'Sharing is off.'}</p>
          )}
        </div>
        <div class="modal-footer">
          <button class="btn btn-sm btn-primary" popovertarget="share-code" popovertargetaction="hide">
            Close
          </button>
        </div>
      </div>
    </>
  );
}
