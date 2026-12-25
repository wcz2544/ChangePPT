import type { DeckFontManifest, FontVoice, Locale } from '../authoring/types.js';

export interface PresenterStateSnapshot {
  deckTitle: string;
  sceneIndex: number;
  sceneCount: number;
  sceneId: string;
  sceneTitle: string;
  beatIndex: number;
  beatCount: number;
  beatId: string;
  pageLabel: string;
  notes: string;
  nextHint: string;
  locale: Locale;
  elapsedSec: number;
}

export class PresenterNotesController {
  private popup: Window | null = null;
  private drawerEl: HTMLDivElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private toastTimer: number | null = null;
  private drawerOpen = false;
  private lastState: PresenterStateSnapshot | null = null;
  private fontManifest?: DeckFontManifest;

  constructor(private readonly uiRoot: HTMLElement) {
    this.createDrawer();
    this.createToast();
    window.addEventListener('beforeunload', this.handleUnload);
  }

  setFontManifest(manifest?: DeckFontManifest): void {
    this.fontManifest = manifest;
  }

  private registerFontsInPopup(win: Window): void {
    if (!this.fontManifest) return;
    const popupGlobal = win as unknown as { FontFace?: typeof FontFace; document: Document };
    const FaceCtor = popupGlobal.FontFace ?? FontFace;
    const voices: FontVoice[] = ['display', 'body', 'mono'];
    for (const voice of voices) {
      const payload = this.fontManifest.fonts[voice];
      if (!payload?.base64) continue;
      try {
        const binary = atob(payload.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const face = new FaceCtor(payload.family, bytes.buffer as ArrayBuffer, {
          style: 'normal',
          weight: voice === 'mono' ? '400' : '100 900',
          display: 'block',
        });
        face
          .load()
          .then((loaded) => {
            win.document.fonts.add(loaded);
          })
          .catch(() => {
            // Keep popup usable even if a browser restricts popup FontFace loading
          });
      } catch {
        // ignore decode failure in popup
      }
    }
  }

  private handleUnload = (): void => {
    this.closePopup();
  };

  private createDrawer(): void {
    const el = document.createElement('div');
    el.id = 'cppt-notes-drawer';
    el.className = 'cppt-drawer';
    el.setAttribute('aria-live', 'polite');

    const header = document.createElement('div');
    header.className = 'cppt-drawer-header';

    const title = document.createElement('span');
    title.className = 'cppt-drawer-title';
    title.textContent = 'SPEAKER NOTES';

    const meta = document.createElement('span');
    meta.className = 'cppt-drawer-meta';
    meta.dataset['role'] = 'meta';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cppt-drawer-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setDrawerOpen(false);
    });

    header.append(title, meta, closeBtn);

    const body = document.createElement('div');
    body.className = 'cppt-drawer-body';
    body.dataset['role'] = 'body';

    el.append(header, body);
    this.uiRoot.appendChild(el);
    this.drawerEl = el;
  }

  private createToast(): void {
    const el = document.createElement('div');
    el.id = 'cppt-toast';
    el.className = 'cppt-toast';
    el.setAttribute('role', 'status');
    this.uiRoot.appendChild(el);
    this.toastEl = el;
  }

  showToast(message: string, durationMs = 3200): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.classList.add('is-visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl?.classList.remove('is-visible');
      this.toastTimer = null;
    }, durationMs);
  }

  isPopupOpen(): boolean {
    return Boolean(this.popup && !this.popup.closed);
  }

  isDrawerOpen(): boolean {
    return this.drawerOpen;
  }

  toggleDrawer(): boolean {
    this.setDrawerOpen(!this.drawerOpen);
    return this.drawerOpen;
  }

  setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    if (this.drawerEl) {
      this.drawerEl.classList.toggle('is-open', open);
    }
    if (open && this.lastState) {
      this.renderDrawer(this.lastState);
    }
  }

  /**
   * Synchronously opens `about:blank` inside the user key gesture and hydrates DOM directly
   * via opener window reference (works reliably under file:// with zero cross-origin faults).
   * Falls back automatically to on-screen N drawer + toast if popup is blocked.
   */
  openPresenterWindow(): boolean {
    if (this.isPopupOpen()) {
      try {
        this.popup!.focus();
      } catch {
        // ignore focus error
      }
      if (this.lastState) this.renderPopup(this.lastState);
      return true;
    }

    let win: Window | null = null;
    try {
      win = window.open('about:blank', 'changeppt-presenter-notes', 'width=760,height=540,resizable=yes,scrollbars=yes');
    } catch {
      win = null;
    }

    if (!win) {
      this.setDrawerOpen(true);
      this.showToast('Popup blocked — opened on-screen notes drawer (N).');
      return false;
    }

    this.popup = win;
    this.hydratePopupDOM(win);
    if (this.lastState) {
      this.renderPopup(this.lastState);
    }
    return true;
  }

  private hydratePopupDOM(win: Window): void {
    const doc = win.document;
    doc.title = 'ChangePPT — Presenter Notes';
    // Clear existing body safely without unsafe inline scripts
    while (doc.head.firstChild) doc.head.removeChild(doc.head.firstChild);
    while (doc.body.firstChild) doc.body.removeChild(doc.body.firstChild);
    this.registerFontsInPopup(win);

    // Apply styles via CSSOM properties directly on elements (CSP-safe)
    doc.body.style.setProperty('margin', '0');
    doc.body.style.setProperty('padding', '28px 32px');
    doc.body.style.setProperty('background', '#0b0e14');
    doc.body.style.setProperty('color', '#e9eef8');
    const bodyFamily = this.fontManifest?.fonts.body?.family ?? 'ChangePPT-Body';
    const monoFamily = this.fontManifest?.fonts.mono?.family ?? 'ChangePPT-Mono';
    const displayFamily = this.fontManifest?.fonts.display?.family ?? 'ChangePPT-Display';
    doc.body.style.setProperty('font-family', `"${bodyFamily}", "Segoe UI", sans-serif`);
    doc.body.style.setProperty('display', 'flex');
    doc.body.style.setProperty('flex-direction', 'column');
    doc.body.style.setProperty('gap', '18px');
    doc.body.style.setProperty('min-height', '100vh');
    doc.body.style.setProperty('box-sizing', 'border-box');

    const top = doc.createElement('div');
    top.id = 'cppt-p-top';
    top.style.setProperty('display', 'flex');
    top.style.setProperty('justify-content', 'space-between');
    top.style.setProperty('align-items', 'baseline');
    top.style.setProperty('border-bottom', '1px solid rgba(255,255,255,0.12)');
    top.style.setProperty('padding-bottom', '12px');

    const deckTitle = doc.createElement('div');
    deckTitle.id = 'cppt-p-deck';
    deckTitle.style.setProperty('font-size', '14px');
    deckTitle.style.setProperty('letter-spacing', '0.08em');
    deckTitle.style.setProperty('color', '#8fa5cf');
    deckTitle.style.setProperty('text-transform', 'uppercase');

    const counter = doc.createElement('div');
    counter.id = 'cppt-p-counter';
    counter.style.setProperty('font-family', `"${monoFamily}", Consolas, monospace`);
    counter.style.setProperty('font-size', '15px');
    counter.style.setProperty('color', '#9ec5ff');

    top.append(deckTitle, counter);

    const sceneHeading = doc.createElement('h1');
    sceneHeading.id = 'cppt-p-scene';
    sceneHeading.style.setProperty('margin', '0');
    sceneHeading.style.setProperty('font-family', `"${displayFamily}", "${bodyFamily}", sans-serif`);
    sceneHeading.style.setProperty('font-size', '26px');
    sceneHeading.style.setProperty('font-weight', '600');
    sceneHeading.style.setProperty('color', '#ffffff');

    const notesBox = doc.createElement('div');
    notesBox.id = 'cppt-p-notes';
    notesBox.style.setProperty('flex', '1');
    notesBox.style.setProperty('font-size', '20px');
    notesBox.style.setProperty('line-height', '1.65');
    notesBox.style.setProperty('white-space', 'pre-wrap');
    notesBox.style.setProperty('background', 'rgba(255,255,255,0.035)');
    notesBox.style.setProperty('border', '1px solid rgba(255,255,255,0.08)');
    notesBox.style.setProperty('border-radius', '12px');
    notesBox.style.setProperty('padding', '20px 22px');
    notesBox.style.setProperty('color', '#e2e8f5');

    const footer = doc.createElement('div');
    footer.id = 'cppt-p-next';
    footer.style.setProperty('font-size', '13px');
    footer.style.setProperty('color', '#7d8fa8');
    footer.style.setProperty('display', 'flex');
    footer.style.setProperty('justify-content', 'space-between');

    doc.body.append(top, sceneHeading, notesBox, footer);

    win.addEventListener('beforeunload', () => {
      if (this.popup === win) {
        this.popup = null;
      }
    });
  }

  update(state: PresenterStateSnapshot): void {
    this.lastState = state;
    if (this.drawerOpen) {
      this.renderDrawer(state);
    }
    if (this.isPopupOpen()) {
      this.renderPopup(state);
    }
  }

  private renderDrawer(state: PresenterStateSnapshot): void {
    if (!this.drawerEl) return;
    const meta = this.drawerEl.querySelector<HTMLElement>('[data-role="meta"]');
    const body = this.drawerEl.querySelector<HTMLElement>('[data-role="body"]');
    if (meta) {
      meta.textContent = `${state.sceneIndex + 1}/${state.sceneCount} · ${state.sceneId} · ${state.beatId}`;
    }
    if (body) {
      body.textContent = state.notes || '(No speaker notes for this beat.)';
    }
  }

  private renderPopup(state: PresenterStateSnapshot): void {
    if (!this.popup || this.popup.closed) return;
    const doc = this.popup.document;
    const deckEl = doc.getElementById('cppt-p-deck');
    const counterEl = doc.getElementById('cppt-p-counter');
    const sceneEl = doc.getElementById('cppt-p-scene');
    const notesEl = doc.getElementById('cppt-p-notes');
    const nextEl = doc.getElementById('cppt-p-next');

    if (deckEl) deckEl.textContent = `${state.deckTitle} [${state.locale.toUpperCase()}]`;
    if (counterEl) {
      counterEl.textContent = `Scene ${state.sceneIndex + 1}/${state.sceneCount} · Beat ${state.beatIndex + 1}/${state.beatCount} · Page ${state.pageLabel}`;
    }
    if (sceneEl) sceneEl.textContent = state.sceneTitle;
    if (notesEl) notesEl.textContent = state.notes || '(No speaker notes for this beat.)';
    if (nextEl) {
      const mins = Math.floor(state.elapsedSec / 60);
      const secs = Math.floor(state.elapsedSec % 60);
      nextEl.textContent = `Next: ${state.nextHint}   |   Elapsed: ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
  }

  closePopup(): void {
    if (this.popup && !this.popup.closed) {
      try {
        this.popup.close();
      } catch {
        // ignore
      }
    }
    this.popup = null;
  }

  dispose(): void {
    window.removeEventListener('beforeunload', this.handleUnload);
    this.closePopup();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.drawerEl?.remove();
    this.toastEl?.remove();
  }
}
