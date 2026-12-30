/**
 * Downloads a file in the browser. Replaces the file-saver package.
 *
 * @param data A Blob, a File, or a web address.
 * @param fileName Name for the download. Without it, a File keeps its own name.
 */
export function saveAs(data: Blob | string, fileName?: string | null): void {
  if (typeof data !== 'string') {
    const name = fileName || (data instanceof File && data.name) || 'download';
    const url = URL.createObjectURL(data);
    clickLink(url, name);
    // Give the browser time to start the download before the link is released.
    setTimeout(() => URL.revokeObjectURL(url), 40000);
    return;
  }

  const name = fileName || 'download';
  if (new URL(data, document.baseURI).origin === window.location.origin) {
    clickLink(data, name);
    return;
  }

  // Browsers ignore the file name for other sites, so fetch the file first.
  // If that site does not allow it, open the address in a new tab.
  fetch(data)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Download failed: ${response.status}`);
      }
      return response.blob();
    })
    .then((blob) => saveAs(blob, name))
    .catch(() => clickLink(data, name, true));
}

function clickLink(url: string, fileName: string, newTab = false): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  if (newTab) {
    link.target = '_blank';
  }
  document.body.appendChild(link);
  link.click();
  link.remove();
}
