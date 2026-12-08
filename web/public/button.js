/* Renew "Subscribe" button. Usage:
 *   <script src="https://renew.iamalikex.tech/button.js" data-plan="1" async></script>
 * Optional: data-label="Subscribe with Renew", data-return="https://your.site/thanks"
 */
(function () {
  var s = document.currentScript;
  if (!s) return;
  var origin = new URL(s.src).origin;
  var plan = s.getAttribute("data-plan");
  if (!plan) return console.warn("[renew] data-plan is required");
  var a = document.createElement("a");
  a.href = origin + "/pay/" + encodeURIComponent(plan) + (s.getAttribute("data-return") ? "?return=" + encodeURIComponent(s.getAttribute("data-return")) : "");
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = s.getAttribute("data-label") || "Subscribe with Renew";
  a.setAttribute(
    "style",
    "display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px;border-radius:12px;background:#0b57ff;color:#fff;font:600 15px/1 system-ui,-apple-system,sans-serif;text-decoration:none;box-shadow:0 6px 18px -8px rgba(11,87,255,.6)"
  );
  var dot = document.createElement("span");
  dot.setAttribute("style", "width:10px;height:10px;border-radius:50%;background:#fff;display:inline-block");
  a.prepend(dot);
  s.parentNode.insertBefore(a, s.nextSibling);
})();
