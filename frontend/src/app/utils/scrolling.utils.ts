export namespace ScrollingUtils {
  export function scrollIntoElement(element: HTMLElement, scrollToCenter = true) {
    const alignment = scrollToCenter ? 'center' : 'nearest';
    // Make sure element is properly positioned before scrolling.
    window.requestAnimationFrame(() => {
      element.scrollIntoView({block: alignment, inline: alignment, behavior: 'instant'});
    });
  }
}
