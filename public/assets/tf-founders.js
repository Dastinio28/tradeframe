/* Tradeframe — founder accounts (single client-side source of truth).
 *
 * A founder is an account allowed to read the private /stats dashboard. The
 * real gate is server side: firestore.rules > tfStatsOwner() (verified e-mail
 * matching the pattern below). This file mirrors that rule for the UI only
 * (Founder badge and Stats shortcut in app.html, early "no access" state in
 * /stats). Changing who is a founder means changing tfStatsOwner() AND this
 * pattern together. Nothing here grants data access by itself.
 */
(function () {
  var FOUNDER_EMAIL = /^dastan[.]ozsvathpourmirza([+][^@]*)?@(gmail[.]com|outlook[.]com)$/;
  window.tfIsFounder = function (user) {
    if (!user || user.emailVerified !== true) return false;
    return FOUNDER_EMAIL.test(String(user.email || '').toLowerCase());
  };
})();
