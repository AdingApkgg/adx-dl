export const IMPORT_IDENTITY_KEY = "adxc-import-identity";

/** Listen for identity changes before the full queue connects. */
export function watchImportIdentity(revalidate: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === IMPORT_IDENTITY_KEY) revalidate(); };
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(IMPORT_IDENTITY_KEY) : null;
  if (channel) channel.onmessage = event => { if (event.data?.kind === "identity") revalidate(); };
  window.addEventListener("storage", onStorage);
  return () => {
    channel?.close();
    window.removeEventListener("storage", onStorage);
  };
}
