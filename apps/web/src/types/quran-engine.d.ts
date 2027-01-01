declare module '@quran.ws/engine' {
  export type QvpView = {
    scale: number;
    offsetX: number;
    offsetY: number;
  };

  export type QvpWord = {
    surah: number;
    ayah: number;
    word: number;
    text: string;
    textStandard?: string;
  };

  export type QvpZoom = { mode?: 'stepped' | 'continuous' | 'magnify'; step?: number; zoom?: number };

  export type QvpHit = {
    word: number;
    path: number;
    decoration: number;
    line: number;
    distance: number;
    isExact: boolean;
    wordKey: string;
    ayahKey: string;
  };

  export class QvpPage {
    readonly words: QvpWord[];
    readonly currentLayout: {
      fitScale: number;
      fitX: number;
      fitY: number;
      contentW: number;
      contentH: number;
    };
    viewToLayout(view: QvpView, x: number, y: number): { x: number; y: number };
    hitTestView(x: number, y: number, options?: { maxDistance?: number }): QvpHit | null;
    select(wordIndex: number): void;
    sidewaysDrag(zoom: QvpZoom, view: QvpView, fitScale?: number): 'pan' | 'turnPage';
    wordTextStandard(wordIndex: number): string;
    layout(spec: { viewportW: number; viewportH: number; fillHeight?: boolean }): unknown;
    dress(set: QvpOrnaments, spec: { labels?: string[]; atBinding?: boolean }): unknown;
    free(): void;
  }

  export class QvpOrnaments {}

  export class QvpEngineInstance {
    loadPage(bytes: Uint8Array): QvpPage;
    loadOrnaments(bytes: Uint8Array): QvpOrnaments;
    viewZoomAbout(view: QvpView, focalX: number, focalY: number, factor: number): QvpView;
    viewPan(view: QvpView, deltaX: number, deltaY: number): QvpView;
    zoomIsZoomed(zoom: QvpZoom, view: QvpView, fitScale?: number): boolean;
    swipePages(deltaX: number, deltaY: number, velocityX?: number, velocityY?: number): number;
    viewClamp(
      view: QvpView,
      contentW: number,
      contentH: number,
      viewportW: number,
      viewportH: number
    ): QvpView;
    free(): void;
  }

  export class QvpEngine {
    static init(wasmBytes: Uint8Array): Promise<QvpEngineInstance>;
  }

  export class CanvasRenderer {
    constructor(canvas: HTMLCanvasElement);
    draw(page: QvpPage, view?: QvpView, dpr?: number): void;
  }

  export const wasmUrl: string;
}
