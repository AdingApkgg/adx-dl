// sRGB equivalents of the neutral --background tokens. Once CSS arrives the
// live token takes over, including when the visitor switches themes.
export const canvasColors = { light: "#fafafa", dark: "#121212" };

export const initialCanvasScript = `(function(){var e=document.documentElement;e.style.backgroundColor='var(--background,'+(e.classList.contains('dark')?'${canvasColors.dark}':'${canvasColors.light}')+')';})();`;
