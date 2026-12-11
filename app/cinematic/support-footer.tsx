'use client';

import { type DetailedHTMLProps, type HTMLAttributes, useEffect, useRef } from 'react';
import { supportPalette } from './support-palette';
import './support-footer.css';

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- React's custom element types extend JSX.
  namespace JSX {
    interface IntrinsicElements {
      'megapolis-support': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;
    }
  }
}

// Layout/theme adapter for the shared widget; form, history and recovery stay on the platform.
const footerLayout = `
  :host { --green: var(--footer-support-accent); }
  .launcher, .primary, .chat-head { color: var(--footer-support-text); }
  .text-action { color: var(--footer-support-ink); }
  :focus-visible { outline-color: var(--footer-support-ink); }
  @supports (color: color-mix(in srgb, black, white)) {
    .message.visitor, .recovery {
      background: color-mix(in srgb, var(--green) 16%, white);
      border-color: color-mix(in srgb, var(--green) 40%, white);
    }
  }
  .widget { display: block; position: static; width: auto; }
  .chat-panel {
    position: fixed; z-index: 1000;
    inset-inline-end: max(24px, env(safe-area-inset-right));
    bottom: max(24px, env(safe-area-inset-bottom));
    width: min(404px, calc(100% - 48px));
    max-height: calc(100dvh - 48px);
  }
  @media (max-width: 600px) {
    .chat-panel {
      inset-inline-end: max(10px, env(safe-area-inset-right));
      bottom: max(12px, env(safe-area-inset-bottom));
      width: calc(100% - max(10px, env(safe-area-inset-right)) - max(10px, env(safe-area-inset-left)));
      max-height: calc(100dvh - 24px);
    }
  }
  @media (max-height: 420px) { .widget:has(.chat-panel--thread) .launcher { display: inline-flex; } }
`;

export function FooterSupport() {
  const widget = useRef<HTMLElement>(null);
  useEffect(() => {
    let active = true;
    let sheet: CSSStyleSheet | undefined;
    const element = widget.current;
    void customElements.whenDefined('megapolis-support').then(() => {
      if (!active || !element?.shadowRoot) return;
      const palette = supportPalette(getComputedStyle(document.documentElement).getPropertyValue('--green').trim());
      element.style.setProperty('--footer-support-accent', palette.accent);
      element.style.setProperty('--footer-support-text', palette.text);
      element.style.setProperty('--footer-support-ink', palette.ink);
      element.setAttribute('header-color', palette.accent);
      sheet = new CSSStyleSheet();
      sheet.replaceSync(footerLayout);
      element.shadowRoot.adoptedStyleSheets = [...element.shadowRoot.adoptedStyleSheets, sheet];
      element.hidden = false;
    });
    return () => {
      active = false;
      if (element) element.hidden = true;
      if (sheet && element?.shadowRoot) element.shadowRoot.adoptedStyleSheets = element.shadowRoot.adoptedStyleSheets.filter(item => item !== sheet);
    };
  }, []);
  return <megapolis-support ref={widget} hidden id="footer-support" />;
}
