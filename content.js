/**
 * JioHotstar Ad Skipper
 *
 * Strategy:
 * 1. Poll the DOM for known "ad is playing" indicators (ad label, ad countdown,
 *    ad progress bar, "Skip Ad" button, player container classes containing "ad").
 * 2. When an ad is detected:
 *    - Mute the <video> element immediately.
 *    - Click any visible "Skip Ad" / "Skip" button.
 *    - If the ad is a separate short video element, jump its currentTime to
 *      near its duration to force it to end quickly.
 * 3. When the ad indicators disappear, restore the video's previous volume/mute state.
 *
 * NOTE: If Hotstar uses server-side ad insertion (ads stitched into the same
 * video stream as the show), we cannot remove the ad segment itself — we can
 * only mute audio and try to detect a skip button if one is offered. Selectors
 * below are best-effort and may need updating if Hotstar changes their markup
 * (inspect via DevTools > Elements while an ad is playing, and update the
 * SELECTORS object below).
 */

const SELECTORS = {
  // Confirmed live on hotstar.com/jiohotstar.com (inspected 2026-08-28):
  // the ad overlay wraps in #ad-video-container, which toggles
  // aria-hidden="false" while an ad is playing. data-testid="ad-details"
  // / "ad-head" / "ad-info" hold the ad's own UI (logo, CTA, seekbar).
  adContainer: '#ad-video-container',
  adIndicators: [
    '#ad-video-container[aria-hidden="false"]',
    '[data-testid="ad-details"]',
    '[data-testid="ad-head"]',
    '[data-testid="ad-info"]',
    '.SEEKBAR_TRACK_ADS'
  ],
  skipButtons: [
    'button[class*="skip" i]',
    '[class*="skip-ad" i]',
    '[data-testid*="skip" i]'
  ],
  video: 'video'
};

let previousVolume = 1;
let previousMuted = false;
let adCurrentlyActive = false;
let unmuteTimeout = null;

function isAdActive() {
  // Primary, most reliable signal: the ad container's own aria-hidden state.
  const container = document.querySelector(SELECTORS.adContainer);
  if (container) {
    const hidden = container.getAttribute('aria-hidden');
    if (hidden === 'false') return true;
    if (hidden === 'true') return false;
    // No aria-hidden attr at all — fall through to secondary checks below.
  }

  for (const sel of SELECTORS.adIndicators) {
    try {
      const el = document.querySelector(sel);
      if (el && isVisible(el)) return true;
    } catch (e) {
      // Invalid selector in this browser, skip
    }
  }
  return false;
}

function findSkipButton() {
  for (const sel of SELECTORS.skipButtons) {
    try {
      const el = document.querySelector(sel);
      if (el && isVisible(el)) return el;
    } catch (e) {}
  }
  // Fallback: any button/div with visible text "Skip" or "Skip Ad"
  const candidates = document.querySelectorAll('button, div[role="button"]');
  for (const el of candidates) {
    const txt = (el.textContent || '').trim();
    if (isVisible(el) && /skip/i.test(txt) && txt.length < 30) {
      return el;
    }
  }
  return null;
}

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.display !== 'none' &&
    style.visibility !== 'hidden'
  );
}

function getVideoEl() {
  return document.querySelector(SELECTORS.video);
}

function muteForAd() {
  const video = getVideoEl();
  if (!video) return;
  if (!adCurrentlyActive) {
    previousVolume = video.volume;
    previousMuted = video.muted;
    console.log('[JioHotstar Ad Skipper] Ad detected — muting.');
  }
  video.muted = true;
  adCurrentlyActive = true;
}

function restoreAfterAd() {
  const video = getVideoEl();
  if (video && adCurrentlyActive) {
    video.muted = previousMuted;
    video.volume = previousVolume;
    console.log('[JioHotstar Ad Skipper] Ad ended — audio restored.');
  }
  adCurrentlyActive = false;
}

function tryClickSkip() {
  const btn = findSkipButton();
  if (btn) {
    btn.click();
  }
}

function tryFastForwardAdVideo() {
  // If the ad plays in the same <video> tag and duration is short (typical
  // ad length, e.g. under 45s) and we're clearly in an ad state, nudge
  // currentTime close to the end to make it finish faster.
  const video = getVideoEl();
  if (!video || !adCurrentlyActive) return;
  if (video.duration && video.duration > 0 && video.duration < 60) {
    if (video.currentTime < video.duration - 0.5) {
      try {
        video.currentTime = Math.max(0, video.duration - 0.25);
      } catch (e) {
        // Some players block seeking during ads; ignore.
      }
    }
  }
}

function scan() {
  if (isAdActive()) {
    muteForAd();
    tryClickSkip();
    tryFastForwardAdVideo();
  } else if (adCurrentlyActive) {
    restoreAfterAd();
  }
}

// Poll frequently — ad overlays can appear/disappear within a second or two
const POLL_INTERVAL_MS = 400;
setInterval(scan, POLL_INTERVAL_MS);

// Also react to DOM mutations for faster response than polling alone
const observer = new MutationObserver(() => scan());
observer.observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['class', 'style']
});

console.log('[JioHotstar Ad Skipper] content script active');
