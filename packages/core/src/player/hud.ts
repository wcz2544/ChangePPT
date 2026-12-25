import type { Locale } from '../authoring/types.js';
import type { Timeline } from './clock.js';
import { resolveLocaleText } from '../authoring/define.js';

export interface HudCallbacks {
  onNext(): void;
  onPrev(): void;
  onHome(): void;
  onEnd(): void;
  onJumpScene(sceneIndex: number): void;
  onToggleAutoplay(): void;
  onToggleMute(): void;
  onToggleFullscreen(): void;
  onToggleNotesDrawer(): void;
  onOpenPresenterWindow(): void;
  onToggleBlackout(): void;
  onToggleLocale(): void;
  onCaptureOverviewThumbnail?(sceneIndex: number): string | null;
}

export interface HudSnapshot {
  sceneIndex: number;
  beatIndex: number;
  sceneId: string;
  beatId: string;
  pageLabel: string;
  progress: number;
  autoplay: boolean;
  muted: boolean;
  blackout: boolean;
  locale: Locale;
  bilingual: boolean;
  theme: 'dark' | 'light';
}

const IDLE_TIMEOUT_MS = 2200;

export class PresenterHUD {
  private readonly barEl: HTMLDivElement;
  private readonly pageEl: HTMLSpanElement;
  private readonly localeBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly progressFill: HTMLDivElement;
  private readonly helpEl: HTMLDivElement;
  private readonly overviewEl: HTMLDivElement;

  private helpOpen = false;
  private overviewOpen = false;
  private idleTimer: number | null = null;
  private readonly thumbCache = new Map<number, string>();
  private lastLocale: Locale = 'zh';

  constructor(
    private readonly uiRoot: HTMLElement,
    private readonly timeline: Timeline,
    private readonly callbacks: HudCallbacks,
    private readonly headless: boolean,
  ) {
    this.barEl = document.createElement('div');
    this.barEl.className = 'cppt-hud-bar';

    this.pageEl = document.createElement('span');
    this.pageEl.className = 'cppt-hud-page';
    this.pageEl.textContent = '1 / 1';

    const sep = document.createElement('span');
    sep.className = 'cppt-hud-sep';
    sep.textContent = '·';

    this.localeBtn = document.createElement('button');
    this.localeBtn.type = 'button';
    this.localeBtn.className = 'cppt-hud-btn';
    this.localeBtn.title = 'Toggle Locale (L)';
    this.localeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleLocale();
    });

    this.autoBtn = document.createElement('button');
    this.autoBtn.type = 'button';
    this.autoBtn.className = 'cppt-hud-btn';
    this.autoBtn.title = 'Toggle Autoplay (A)';
    this.autoBtn.textContent = 'AUTO';
    this.autoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleAutoplay();
    });

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'cppt-hud-btn';
    this.muteBtn.title = 'Toggle Mute (M)';
    this.muteBtn.textContent = 'M';
    this.muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleMute();
    });

    const notesBtn = document.createElement('button');
    notesBtn.type = 'button';
    notesBtn.className = 'cppt-hud-btn';
    notesBtn.title = 'Notes Drawer (N)';
    notesBtn.textContent = 'N';
    notesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleNotesDrawer();
    });

    const presBtn = document.createElement('button');
    presBtn.type = 'button';
    presBtn.className = 'cppt-hud-btn';
    presBtn.title = 'Presenter Window (P)';
    presBtn.textContent = 'P';
    presBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenPresenterWindow();
    });

    const overBtn = document.createElement('button');
    overBtn.type = 'button';
    overBtn.className = 'cppt-hud-btn';
    overBtn.title = 'Overview (O)';
    overBtn.textContent = 'O';
    overBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleOverview();
    });

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'cppt-hud-btn';
    helpBtn.title = 'Shortcuts (H / ?)';
    helpBtn.textContent = '?';
    helpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleHelp();
    });

    this.barEl.append(this.pageEl, sep, this.localeBtn, this.autoBtn, this.muteBtn, notesBtn, presBtn, overBtn, helpBtn);

    const progressTrack = document.createElement('div');
    progressTrack.className = 'cppt-progress-track';
    this.progressFill = document.createElement('div');
    this.progressFill.className = 'cppt-progress-fill';
    progressTrack.appendChild(this.progressFill);

    this.helpEl = this.createHelpOverlay();
    this.overviewEl = this.createOverviewOverlay();

    this.uiRoot.append(progressTrack, this.barEl, this.overviewEl, this.helpEl);

    if (this.headless) {
      this.uiRoot.classList.add('is-headless');
    }

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('pointermove', this.resetIdle, { passive: true });
    window.addEventListener('pointerdown', this.resetIdle, { passive: true });
    this.resetIdle();
  }

  private createHelpOverlay(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'cppt-modal';
    el.setAttribute('aria-hidden', 'true');

    const card = document.createElement('div');
    card.className = 'cppt-modal-card';

    const h = document.createElement('h2');
    h.className = 'cppt-modal-title';
    h.textContent = 'Keyboard Shortcuts';

    const grid = document.createElement('div');
    grid.className = 'cppt-shortcut-grid';

    const shortcuts: Array<[string, string]> = [
      ['→ / ↓ / Space / Enter', 'Next beat / scene'],
      ['← / ↑ / Backspace', 'Previous beat / scene'],
      ['Home / End', 'First / last scene'],
      ['L', 'Toggle bilingual locale (ZH / EN)'],
      ['P', 'Open dual-window Presenter Notes'],
      ['N', 'Toggle on-screen Speaker Notes'],
      ['O', 'Toggle Slide Overview'],
      ['A', 'Toggle Autoplay'],
      ['F', 'Toggle Fullscreen'],
      ['M', 'Toggle Mute'],
      ['. / B', 'Black screen'],
      ['H / ?', 'Toggle this help overlay'],
    ];
    for (const [k, d] of shortcuts) {
      const kEl = document.createElement('span');
      kEl.className = 'cppt-kbd';
      kEl.textContent = k;
      const dEl = document.createElement('span');
      dEl.className = 'cppt-kbd-desc';
      dEl.textContent = d;
      grid.append(kEl, dEl);
    }

    card.append(h, grid);
    el.appendChild(card);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleHelp(false);
    });
    return el;
  }

  private createOverviewOverlay(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'cppt-modal';
    el.setAttribute('aria-hidden', 'true');

    const card = document.createElement('div');
    card.className = 'cppt-modal-card cppt-overview-card';

    const h = document.createElement('h2');
    h.className = 'cppt-modal-title';
    h.textContent = 'Overview';

    const grid = document.createElement('div');
    grid.className = 'cppt-overview-grid';

    for (const sc of this.timeline.scenes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cppt-overview-tile';
      btn.dataset['sceneIndex'] = String(sc.index);

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'cppt-overview-thumb';
      const thumbImg = document.createElement('img');
      thumbImg.alt = sc.id;
      thumbImg.className = 'cppt-overview-img';
      thumbImg.dataset['sceneIndex'] = String(sc.index);
      thumbWrap.appendChild(thumbImg);

      const metaRow = document.createElement('div');
      metaRow.className = 'cppt-overview-meta';

      const num = document.createElement('div');
      num.className = 'cppt-overview-num';
      num.textContent = String(sc.index + 1).padStart(2, '0');

      const trTag = document.createElement('div');
      trTag.className = 'cppt-overview-tr';
      trTag.textContent = sc.exitTransition ? `→ ${sc.exitTransition.id}` : 'END';
      metaRow.append(num, trTag);

      const title = document.createElement('div');
      title.className = 'cppt-overview-title';
      title.dataset['sceneIndex'] = String(sc.index);
      title.textContent = resolveLocaleText(sc.def.title, 'zh');

      const idEl = document.createElement('div');
      idEl.className = 'cppt-overview-id';
      idEl.textContent = `${sc.id} · ${sc.beats.length} beat${sc.beats.length > 1 ? 's' : ''}`;

      btn.append(thumbWrap, metaRow, title, idEl);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onJumpScene(sc.index);
        this.toggleOverview(false);
      });
      grid.appendChild(btn);
    }

    card.append(h, grid);
    el.appendChild(card);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleOverview(false);
    });
    return el;
  }

  isOverviewOpen(): boolean {
    return this.overviewOpen;
  }

  invalidateThumbnails(): void {
    this.thumbCache.clear();
  }

  private populateThumbnails(): void {
    if (!this.callbacks.onCaptureOverviewThumbnail) return;
    const imgs = this.overviewEl.querySelectorAll<HTMLImageElement>('.cppt-overview-img');
    for (const img of imgs) {
      const idx = Number(img.dataset['sceneIndex']);
      let dataUrl = this.thumbCache.get(idx);
      if (!dataUrl) {
        const captured = this.callbacks.onCaptureOverviewThumbnail(idx);
        if (captured) {
          dataUrl = captured;
          this.thumbCache.set(idx, captured);
        }
      }
      if (dataUrl && img.src !== dataUrl) {
        img.src = dataUrl;
        img.classList.add('is-ready');
      }
    }
  }

  toggleHelp(force?: boolean): void {
    this.helpOpen = force ?? !this.helpOpen;
    if (this.helpOpen) this.overviewOpen = false;
    this.helpEl.classList.toggle('is-open', this.helpOpen);
    this.overviewEl.classList.toggle('is-open', this.overviewOpen);
  }

  toggleOverview(force?: boolean): void {
    this.overviewOpen = force ?? !this.overviewOpen;
    if (this.overviewOpen) {
      this.helpOpen = false;
      this.populateThumbnails();
    }
    this.overviewEl.classList.toggle('is-open', this.overviewOpen);
    this.helpEl.classList.toggle('is-open', this.helpOpen);
  }

  private resetIdle = (): void => {
    document.body.classList.remove('idle');
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
    }
    if (!this.headless) {
      this.idleTimer = window.setTimeout(() => {
        document.body.classList.add('idle');
      }, IDLE_TIMEOUT_MS);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    this.resetIdle();
    const key = e.key;
    const lower = key.toLowerCase();

    if (key === 'Escape') {
      this.toggleHelp(false);
      this.toggleOverview(false);
      return;
    }

    const modalOpen = this.helpOpen || this.overviewOpen;
    if (key === 'ArrowRight' || key === 'ArrowDown' || key === ' ' || key === 'PageDown' || key === 'Enter') {
      if (modalOpen) return;
      e.preventDefault();
      this.callbacks.onNext();
    } else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp' || key === 'Backspace') {
      if (modalOpen) return;
      e.preventDefault();
      this.callbacks.onPrev();
    } else if (key === 'Home') {
      if (modalOpen) return;
      e.preventDefault();
      this.callbacks.onHome();
    } else if (key === 'End') {
      if (modalOpen) return;
      e.preventDefault();
      this.callbacks.onEnd();
    } else if (lower === 'f') {
      e.preventDefault();
      this.callbacks.onToggleFullscreen();
    } else if (lower === 'a') {
      e.preventDefault();
      this.callbacks.onToggleAutoplay();
    } else if (lower === 'm') {
      e.preventDefault();
      this.callbacks.onToggleMute();
    } else if (lower === 'n') {
      e.preventDefault();
      this.callbacks.onToggleNotesDrawer();
    } else if (lower === 'p') {
      e.preventDefault();
      this.callbacks.onOpenPresenterWindow();
    } else if (lower === 'o') {
      e.preventDefault();
      this.toggleOverview();
    } else if (lower === 'b' || key === '.') {
      e.preventDefault();
      this.callbacks.onToggleBlackout();
    } else if (lower === 'h' || key === '?') {
      e.preventDefault();
      this.toggleHelp();
    } else if (lower === 'l') {
      e.preventDefault();
      this.callbacks.onToggleLocale();
    }
  };

  update(snap: HudSnapshot): void {
    if (snap.locale !== this.lastLocale) {
      this.lastLocale = snap.locale;
      this.thumbCache.clear();
      const titleEls = this.overviewEl.querySelectorAll<HTMLDivElement>('.cppt-overview-title');
      for (const el of titleEls) {
        const idx = Number(el.dataset['sceneIndex']);
        const sc = this.timeline.scenes[idx];
        if (sc) {
          el.textContent = resolveLocaleText(sc.def.title, snap.locale);
        }
      }
      if (this.overviewOpen) {
        this.populateThumbnails();
      }
    }

    this.pageEl.textContent = `${snap.pageLabel} / ${this.timeline.scenes.length}`;
    this.localeBtn.textContent = snap.locale.toUpperCase();
    this.localeBtn.hidden = !snap.bilingual;
    this.autoBtn.classList.toggle('is-active', snap.autoplay);
    this.muteBtn.classList.toggle('is-active', snap.muted);
    this.muteBtn.textContent = snap.muted ? 'M×' : 'M';
    this.barEl.classList.toggle('is-light', snap.theme === 'light');
    this.progressFill.style.setProperty('width', `${(Math.max(0, Math.min(1, snap.progress)) * 100).toFixed(2)}%`);

    const tiles = this.overviewEl.querySelectorAll<HTMLButtonElement>('.cppt-overview-tile');
    tiles.forEach((tile) => {
      tile.classList.toggle('is-current', Number(tile.dataset['sceneIndex']) === snap.sceneIndex);
    });

    if (!this.headless) {
      const nextHash = `#${snap.sceneId}-${snap.beatId}`;
      if (window.location.hash !== nextHash) {
        try {
          window.history.replaceState(null, '', nextHash);
        } catch {
          // ignore file:// history restrictions if any
        }
      }
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('pointermove', this.resetIdle);
    window.removeEventListener('pointerdown', this.resetIdle);
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
    }
  }
}
