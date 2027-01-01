/** Opens the iPhone share sheet. Must be called straight from a tap. */
export async function shareFiles(files: File[]): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!navigator.canShare?.({ files })) return 'unsupported';
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    throw e;
  }
}
