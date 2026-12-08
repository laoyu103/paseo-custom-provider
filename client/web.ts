import { Platform } from "react-native";

// This plugin typechecks without the DOM library. Declare only what this module uses, and reach the
// globals through `globalThis` so nothing here runs on iOS or Android.
interface DomFile {
  readonly name: string;
  readonly size: number;
  text(): Promise<string>;
}
interface DomElement {
  style: { display: string };
  click(): void;
  remove(): void;
}
interface DomAnchor extends DomElement {
  href: string;
  download: string;
}
interface DomInput extends DomElement {
  type: string;
  accept: string;
  readonly files: { readonly length: number; item(index: number): DomFile | null } | null;
  onchange: (() => void) | null;
  addEventListener(type: "cancel", listener: () => void): void;
}
interface Dom {
  document: {
    body: { appendChild(element: DomElement): void };
    createElement(tag: "a"): DomAnchor;
    createElement(tag: "input"): DomInput;
  };
  Blob: new (parts: string[], options: { type: string }) => object;
  URL: { createObjectURL(blob: object): string; revokeObjectURL(url: string): void };
  setTimeout(callback: () => void, ms: number): unknown;
}

const dom = globalThis as unknown as Dom;

/** Saving and choosing files needs the browser APIs of the web and desktop apps. */
export const filesSupported = Platform.OS === "web";

/** Hands `text` to the browser as a download named `filename`. */
export function downloadTextFile(filename: string, text: string, type = "application/json"): void {
  if (!filesSupported) throw new Error("File download is not available on this platform");
  const url = dom.URL.createObjectURL(new dom.Blob([text], { type }));
  const anchor = dom.document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  dom.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoking right away can cancel the download in some browsers.
  dom.setTimeout(() => dom.URL.revokeObjectURL(url), 10_000);
}

export class FileTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }
}

/**
 * Opens the system file picker and reads the chosen file as text. Resolves `null` when the user
 * cancels; browsers without the `cancel` event leave the promise pending, so callers must not tie a
 * busy state to it.
 */
export function pickTextFile(accept: string, maxBytes: number): Promise<{ name: string; text: string } | null> {
  if (!filesSupported) return Promise.reject(new Error("File picking is not available on this platform"));
  return new Promise((resolve, reject) => {
    const input = dom.document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    const cleanup = () => input.remove();
    input.onchange = () => {
      const file = input.files && input.files.length > 0 ? input.files.item(0) : null;
      cleanup();
      if (!file) return resolve(null);
      if (file.size > maxBytes) return reject(new FileTooLargeError(maxBytes));
      file.text().then((text) => resolve({ name: file.name, text }), reject);
    };
    input.addEventListener("cancel", () => {
      cleanup();
      resolve(null);
    });
    dom.document.body.appendChild(input);
    input.click();
  });
}
