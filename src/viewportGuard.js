// Keeps the bottom nav on the real bottom of the screen in the iPhone Home
// Screen app.
//
// On phones/tablets (<= 1023px) styles.css puts .app in a viewport-locked flex
// column where .app-body scrolls internally and .bottom-nav sits in-flow below
// it (no position: fixed, no transform, no backdrop-filter). That makes it
// structurally impossible for .bottom-nav to float mid-screen over content on
// iOS 26 (WebKit 297779) or during keyboard dismissal races.
//
// This guard handles the remaining iOS quirks:
//   1. While a text field has focus the nav is hidden (html.kb-open) and any
//      field covered by the keypad is scrolled up into view inside .app-body.
//   2. When the keyboard closes, undo any stray document pan to 0 and nudge a
//      1px scroll so iOS restores its full layout height, with follow-up checks.
//   3. Safety net: whenever standalone iOS leaves innerHeight shorter than the
//      physical screen after keyboard close, restore --app-h (and --nav-lift)
//      until iOS recovers.

const TEXT_INPUT_SKIP = /^(checkbox|radio|button|submit|reset|range|color|file|image|hidden)$/i;

export function typesKeyboard(el) {
  if (!el || !el.tagName) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return el.tagName === 'INPUT' && !TEXT_INPUT_SKIP.test(el.type || '');
}

// How far (px) the nav must move DOWN to reach the real bottom of the screen.
// Never negative: the nav is only ever moved toward the bottom edge, so a wrong
// reading can at worst leave it where CSS put it, never lift it higher.
//   layoutHeight: window.innerHeight (what bottom: 0 is measured from)
//   vv: window.visualViewport, or null
//   screenHeight: the physical screen height for the current orientation when
//     running full-screen (standalone), else null
//   typing: a text field has focus, so a shorter screen is expected
export function navLift({ layoutHeight, vv = null, screenHeight = null, typing = false }) {
  if (typing || !(layoutHeight > 0)) return 0;
  let visibleBottom = layoutHeight;
  if (vv && vv.height > 0) visibleBottom = Math.max(visibleBottom, (vv.offsetTop || 0) + vv.height);
  if (screenHeight > 0) visibleBottom = Math.max(visibleBottom, screenHeight);
  const gap = Math.round(visibleBottom - layoutHeight);
  // Ignore sub-pixel noise; cap at 60% of the screen so a bad reading can
  // never push the nav fully off-screen.
  if (gap <= 1) return 0;
  return Math.min(gap, Math.round(visibleBottom * 0.6));
}

function standaloneScreenHeight(win) {
  const standalone = win.navigator && (win.navigator.standalone === true
    || (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches));
  if (!standalone || !win.screen) return null;
  const long = Math.max(win.screen.width, win.screen.height);
  const short = Math.min(win.screen.width, win.screen.height);
  return win.innerWidth > win.innerHeight * 1.2 ? short : long;
}

// The element that scrolls on phones/tablets (styles.css flex app shell), or
// null when the page scrolls normally (desktop, or before the app has rendered).
export function appScroller(win = window, doc = document) {
  const el = doc.querySelector && doc.querySelector('.app-body');
  if (!el || !win.getComputedStyle) return null;
  const oy = win.getComputedStyle(el).overflowY;
  return oy === 'auto' || oy === 'scroll' ? el : null;
}

// Scroll the app back to the top on whichever element actually scrolls.
export function scrollAppToTop(win = window, doc = document) {
  const shell = appScroller(win, doc);
  if (shell) shell.scrollTop = 0;
  win.scrollTo(0, 0);
}

export function installViewportGuard(win = window, doc = document) {
  const root = doc.documentElement;
  let typing = false;
  let frame = 0; // 1 while an update is queued
  let focusInTimer = 0;
  let focusOutTimer = 0;
  let followUpTimers = [];

  const clearTimer = (id) => {
    if (id && win.clearTimeout) win.clearTimeout(id);
  };
  const clearFocusTimers = () => {
    clearTimer(focusInTimer);
    focusInTimer = 0;
    clearTimer(focusOutTimer);
    focusOutTimer = 0;
    while (followUpTimers.length) clearTimer(followUpTimers.pop());
  };

  const clearAppHeight = () => {
    if (root.style.removeProperty) root.style.removeProperty('--app-h');
    else root.style.setProperty('--app-h', '100%');
  };

  const apply = () => {
    frame = 0;
    const shell = appScroller(win, doc);
    if (shell && !typing && (win.scrollY || win.scrollX)) {
      win.scrollTo(0, 0);
    }
    const lift = navLift({
      layoutHeight: win.innerHeight,
      vv: win.visualViewport || null,
      screenHeight: standaloneScreenHeight(win),
      typing,
    });
    root.style.setProperty('--nav-lift', `${lift}px`);

    if (shell && !typing) {
      if (lift > 0) root.style.setProperty('--app-h', `${Math.round(win.innerHeight + lift)}px`);
      else clearAppHeight();
    } else {
      clearAppHeight();
    }
  };
  const schedule = () => {
    if (frame) return;
    frame = 1; // mark before asking, so a frame that runs at once can clear it
    win.requestAnimationFrame(apply);
  };

  const relayout = () => {
    const shell = appScroller(win, doc);
    if (shell) {
      // iOS may have panned the document to show the field; undo that, then
      // nudge the inner scroller 1px and back so iOS redoes the layout.
      if (win.scrollY || win.scrollX) win.scrollTo(0, 0);
      const top = shell.scrollTop;
      const max = Math.max(0, shell.scrollHeight - shell.clientHeight);
      shell.scrollTop = top < max ? top + 1 : Math.max(0, top - 1);
      win.requestAnimationFrame(() => {
        if (typing) return;
        shell.scrollTop = top;
        if (win.scrollY || win.scrollX) win.scrollTo(0, 0);
        schedule();
      });
      return;
    }
    // Scroll 1px and back so iOS recomputes the layout height.
    const y = win.scrollY;
    const maxY = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
    win.scrollTo(0, y < maxY ? y + 1 : Math.max(0, y - 1));
    win.requestAnimationFrame(() => {
      if (typing) return;
      win.scrollTo(0, y);
      schedule();
    });
  };

  doc.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!typesKeyboard(target)) return;
    clearFocusTimers();
    typing = true;
    root.classList.add('kb-open');
    schedule();
    focusInTimer = win.setTimeout(() => {
      focusInTimer = 0;
      if (!typing || doc.activeElement !== target) return;
      const shell = appScroller(win, doc);
      if (!shell || !target.getBoundingClientRect) return;
      // Do not scroll the background app shell when typing inside a fixed Sheet modal.
      if ((shell.contains && !shell.contains(target)) || (target.closest && target.closest('.sheet'))) return;
      const vv = win.visualViewport;
      const vvTop = (vv && vv.offsetTop) || 0;
      const vvH = (vv && vv.height > 0) ? vv.height : win.innerHeight;
      const visibleBottom = vvTop + vvH;
      const rect = target.getBoundingClientRect();
      if (rect.bottom > visibleBottom - 16) {
        shell.scrollTop += Math.round(rect.bottom - (vvTop + vvH * 0.62));
      }
    }, 250);
  });
  doc.addEventListener('focusout', () => {
    clearTimer(focusOutTimer);
    focusOutTimer = win.setTimeout(() => {
      focusOutTimer = 0;
      if (typesKeyboard(doc.activeElement)) return;
      typing = false;
      root.classList.remove('kb-open');
      relayout();
      // iOS finishes the keyboard animation after focusout; check again.
      followUpTimers.push(win.setTimeout(schedule, 350));
      followUpTimers.push(win.setTimeout(schedule, 650));
    }, 120);
  });

  if (win.visualViewport) {
    win.visualViewport.addEventListener('resize', schedule);
    win.visualViewport.addEventListener('scroll', schedule);
  }
  win.addEventListener('resize', schedule);
  win.addEventListener('scroll', schedule, { passive: true });
  win.addEventListener('orientationchange', () => win.setTimeout(schedule, 300));
  win.addEventListener('pageshow', schedule);
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) { relayout(); } });
  apply();
}
