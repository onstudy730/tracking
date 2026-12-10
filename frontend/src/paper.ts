type Lucide = {
  icons: Record<string, unknown>;
  createElement(icon: unknown): SVGElement;
};

type Motion = {
  animate(element: HTMLElement, keyframes: Record<string, number[]>, options: {
    duration: number;
    delay: number;
    ease: [number, number, number, number];
  }): unknown;
};

const libraries = window as Window & { lucide?: Lucide; Motion?: Motion };

function svg(name: string): SVGElement | undefined {
  const library = libraries.lucide;
  const definition = library?.icons[name];
  if (!library || !definition) return;
  const element = library.createElement(definition);
  element.classList.add("paper-icon");
  element.setAttribute("aria-hidden", "true");
  element.setAttribute("focusable", "false");
  return element;
}

export function icon(name: string): string {
  return svg(name)?.outerHTML ?? "";
}

export function renderPaperIcons(): void {
  document.querySelectorAll<HTMLElement>("[data-icon]").forEach((marker) => {
    const element = svg(marker.dataset.icon ?? "");
    if (element) marker.replaceWith(element);
  });
}

export function enterPaper(root: ParentNode): void {
  const motion = libraries.Motion;
  if (!motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.querySelectorAll<HTMLElement>(".paper-reveal").forEach((element, index) => {
    const stamp = element.classList.contains("paper-stamp");
    motion.animate(element, stamp
      ? { opacity: [0, 1], scale: [1.12, 1], rotate: [-4, 0] }
      : { opacity: [0, 1], y: [9, 0] },
    { duration: 0.38, delay: Math.min(index * 0.045, 0.18), ease: [0.2, 0.8, 0.2, 1] });
  });
}
