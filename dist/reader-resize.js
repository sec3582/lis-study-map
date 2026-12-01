const storageKey = "lis-study-map.reader-width";
const dividerWidth = 24;
const minimumMapWidth = 640;
const minimumReaderWidth = 310;
const defaultReaderWidth = 420;
const keyStep = 24;

function storedWidth() {
  try {
    const value = Number(window.localStorage.getItem(storageKey));
    return Number.isFinite(value) && value > 0 ? value : defaultReaderWidth;
  } catch {
    return defaultReaderWidth;
  }
}

function installReaderResize() {
  const workspace = document.querySelector(".workspace");
  const reader = document.querySelector("#reading");
  const divider = document.querySelector("#reader-resize");
  if (!workspace || !reader || !divider || typeof window.matchMedia !== "function" ||
      typeof window.MutationObserver !== "function") return;

  const desktop = window.matchMedia("(min-width: 1121px)");
  let preferredWidth = storedWidth();
  let currentWidth = defaultReaderWidth;
  let maximumWidth = 0;
  let drag;
  workspace.style.setProperty("--reader-divider-width", `${dividerWidth}px`);

  function renderWidth(width) {
    currentWidth = Math.round(Math.max(minimumReaderWidth, Math.min(maximumWidth, width)));
    workspace.style.setProperty("--reader-pane-width", `${currentWidth}px`);
    divider.setAttribute("aria-valuemin", minimumReaderWidth);
    divider.setAttribute("aria-valuemax", maximumWidth);
    divider.setAttribute("aria-valuenow", currentWidth);
    divider.setAttribute("aria-valuetext", `${currentWidth} 像素`);
  }

  function rememberWidth() {
    preferredWidth = currentWidth;
    try {
      window.localStorage.setItem(storageKey, String(preferredWidth));
    } catch {
      // Keep the current width when browser storage is unavailable.
    }
  }

  function stopDrag(event) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const { id, width } = drag;
    drag = undefined;
    document.documentElement.classList.remove("reader-resizing");
    if (divider.hasPointerCapture?.(id)) divider.releasePointerCapture(id);
    if (currentWidth !== width) rememberWidth();
  }

  function syncLayout() {
    maximumWidth = workspace.clientWidth - minimumMapWidth - dividerWidth;
    const active = desktop.matches && !reader.hidden && maximumWidth > minimumReaderWidth;
    if (active) renderWidth(drag ? currentWidth : preferredWidth);
    else stopDrag();
    divider.hidden = !active;
    workspace.classList.toggle("has-reader-resizer", active);
  }

  divider.addEventListener("keydown", event => {
    if (divider.hidden || drag || event.altKey || event.ctrlKey || event.metaKey) return;
    const choices = {
      ArrowLeft: currentWidth + keyStep,
      ArrowRight: currentWidth - keyStep,
      Home: minimumReaderWidth,
      End: maximumWidth,
    };
    if (!Object.hasOwn(choices, event.key)) return;
    event.preventDefault();
    renderWidth(choices[event.key]);
    rememberWidth();
  });

  divider.addEventListener("pointerdown", event => {
    if (divider.hidden || drag || event.isPrimary === false || event.button !== 0) return;
    event.preventDefault();
    divider.focus({ preventScroll: true });
    drag = { id: event.pointerId, x: event.clientX, width: currentWidth };
    divider.setPointerCapture?.(event.pointerId);
    document.documentElement.classList.add("reader-resizing");
  });
  window.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    renderWidth(drag.width + drag.x - event.clientX);
  });
  window.addEventListener("pointerup", stopDrag);
  window.addEventListener("pointercancel", stopDrag);
  divider.addEventListener("lostpointercapture", stopDrag);
  window.addEventListener("resize", syncLayout);
  new window.MutationObserver(syncLayout).observe(reader, { attributes: true, attributeFilter: ["hidden"] });
  syncLayout();
}

installReaderResize();
