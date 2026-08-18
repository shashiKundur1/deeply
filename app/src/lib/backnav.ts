/**
 * Android hardware-back navigation. Screens push a handler while open (LIFO);
 * hardware back triggers the topmost handler, or the app-level fallback.
 */
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

const stack: (() => void)[] = [];

export function pushBack(handler: () => void): () => void {
  stack.push(handler);
  return () => {
    const i = stack.lastIndexOf(handler);
    if (i >= 0) stack.splice(i, 1);
  };
}

export function initBackNav(fallback: () => void) {
  if (!Capacitor.isNativePlatform()) return;
  void App.addListener('backButton', () => {
    const top = stack[stack.length - 1];
    if (top) top();
    else fallback();
  });
}

export function minimize() {
  if (Capacitor.isNativePlatform()) void App.minimizeApp();
}
