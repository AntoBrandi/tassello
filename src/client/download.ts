// What the page gives the browser to save: an export of a widget, a panel.

// Saves text as a file named name
export function downloadText(name: string, text: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// An export of a robot's, at that time (local): plot_myrobot_20261022_140327.csv
export function exportFileName(prefix: string, hostname: string, extension: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${prefix}_${hostname || 'robot'}_${date}_${time}.${extension}`;
}
