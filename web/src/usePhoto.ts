import { useEffect, useState } from 'react';
import { API } from './state';

/** The student's photo as a `blob:` address, or null: still loading, none in the portal, or not logged in. */
export function usePhoto(token: string): string | null {
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const request = new AbortController();
    let address: string | null = null;
    fetch(`${API}/eu/foto`, { cache: 'no-store', signal: request.signal })
      .then((res) => (res.ok ? res.blob() : null))
      .then(async (blob) => {
        if (!blob || request.signal.aborted) return;
        address = URL.createObjectURL(blob);
        const image = new Image();
        image.src = address;
        await image.decode();
        if (!request.signal.aborted) setPhoto(address);
      })
      // Without a photo that opens, the initials stay.
      .catch(() => {});
    return () => {
      request.abort();
      if (address) URL.revokeObjectURL(address);
      setPhoto(null);
    };
  }, [token]);

  return photo;
}
