export function isMobileBrowser(): boolean {
  return (window as any).ponyIsMobile || false;
}

export function isPhoneBrowser(userAgent = navigator.userAgent): boolean {
  if (/\b(iPad|Tablet|iPod)\b/i.test(userAgent)) {
    return false;
  }
  return /\biPhone\b/i.test(userAgent) || (/\bAndroid\b/i.test(userAgent) && /\bMobile\b/i.test(userAgent));
}
