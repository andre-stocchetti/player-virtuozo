/**
 * SVG → Canvas Rasterizer
 *
 * Converts Verovio SVG pages into canvas elements to reduce DOM complexity.
 * A full orchestral score can have 20,000+ SVG elements; after rasterization,
 * the DOM has only a few <canvas> elements (one per page).
 *
 * The rasterization happens after Verovio has rendered and the player has
 * calculated all timing data (which requires DOM access to SVG elements).
 */

const RASTERIZE_DELAY = 500; // ms after load before rasterizing

/**
 * Rasterize all SVG pages in a player-sheet container into canvas elements.
 * Call this AFTER the player has fully initialized (timing data calculated).
 */
export function rasterizeSheetPages(container: HTMLElement, layout: string = "vertical"): void {
  // Skip rasterization in horizontal mode — the single long SVG needs
  // native scroll behavior which canvas would break.
  if (layout === "horizontal") return;

  // Wait a bit for Verovio to finish all async setup
  setTimeout(() => {
    const pages = container.querySelectorAll('.sheet-page');
    pages.forEach((page) => rasterizePage(page as HTMLElement));
  }, RASTERIZE_DELAY);
}

/**
 * Rasterize a single .sheet-page div: convert its SVG to a canvas.
 */
function rasterizePage(page: HTMLElement): void {
  const svg = page.querySelector('svg');
  if (!svg) return;

  const rect = page.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  // Use devicePixelRatio for sharp rendering on retina displays
  const dpr = window.devicePixelRatio || 1;
  const width = Math.ceil(rect.width);
  const height = Math.ceil(rect.height);

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.classList.add('sheet-canvas');

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(dpr, dpr);

  // Serialize the SVG to a blob and draw it on canvas
  const svgString = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const img = new Image();
  img.onload = () => {
    // Apply dark mode inversion directly on canvas if needed
    const isDark = document.documentElement.classList.contains('dark');
    if (isDark) {
      ctx.filter = 'invert(1) hue-rotate(180deg)';
    }

    ctx.drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(url);

    // Replace SVG with canvas — keep the page div for layout
    page.innerHTML = '';
    page.appendChild(canvas);
    page.classList.add('rasterized');
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    // Keep the SVG as fallback
    console.warn('[CanvasRasterizer] Failed to rasterize page, keeping SVG');
  };
  img.src = url;
}

/**
 * Re-rasterize all pages (e.g., after resize or theme change).
 * This requires the original SVGs, so we can only do this if we stored them.
 */
export function rerasterizeOnThemeChange(container: HTMLElement): void {
  // For now, theme changes require a full reload of the score
  // because we discard the SVG after rasterization.
  // A future improvement could cache the SVG strings.
  console.info('[CanvasRasterizer] Theme changed — score reload needed for re-rasterization');
}
