export async function injectCamera(tabId: number, token: string) {
  await chrome.scripting.executeScript({
    target: { tabId },
    args: [token],
    func: (previewToken) => {
      (globalThis as typeof globalThis & { loolitePreviewToken?: string }).loolitePreviewToken = previewToken;
    },
  });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["camera.js"] });
}

export async function removeCamera(tabId: number) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => document.querySelector("[data-loolite-camera]")?.remove(),
  });
}
