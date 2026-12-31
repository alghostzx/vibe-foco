/* Pure ES5 legacy browser detector (CSP-safe external script, zero eval/ES2020).
 * Redirects incompatible TV/desktop browsers (e.g. Tizen 5.0 / Chrome 63) to /tv-ancient.
 */
(function () {
  try {
    var pathname = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    var isRoot = pathname === '/';
    var isTv = pathname === '/tv';
    var tvMatch = /^\/tv\/([a-zA-Z0-9]{6})$/.exec(pathname);

    if (!isRoot && !isTv && !tvMatch) return;

    var ua = (navigator && navigator.userAgent) || '';
    var isMobilePhone =
      /(?:iPhone|iPad|iPod)/i.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua));
    if (isRoot && isMobilePhone) return;

    var hasModernCss =
      typeof window.CSS !== 'undefined' &&
      typeof window.CSS.supports === 'function' &&
      window.CSS.supports('color', 'oklch(0.5 0.1 0)');
    var hasModernJs =
      typeof Object.fromEntries === 'function' &&
      typeof String.prototype.replaceAll === 'function';

    if (!hasModernCss || !hasModernJs) {
      var target = tvMatch ? '/tv-ancient/' + tvMatch[1].toUpperCase() : '/tv-ancient';
      window.location.replace(target);
    }
  } catch (_e) {
    // Ignore errors in unusual environments
  }
})();
