import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Keep component instances and persisted browser state isolated between tests.
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

// Provide missing native dialog methods in jsdom.
// Real modal focus and keyboard behaviour require browser testing.
if (typeof HTMLDialogElement.prototype.showModal !== "function") {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    writable: true,
    value: function (this: HTMLDialogElement): void {
      this.setAttribute("open", "");
    },
  });
}

if (typeof HTMLDialogElement.prototype.close !== "function") {
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    writable: true,
    value: function (this: HTMLDialogElement): void {
      this.removeAttribute("open");
    },
  });
}
