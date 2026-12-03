export const THEME_KEY = "steward.theme";

/** Runs before paint so a saved light preference does not flash dark first. ?theme=light also works, for shared links. */
export const THEME_SCRIPT = `try{if(/[?&]theme=light/.test(location.search)||localStorage.getItem("${THEME_KEY}")==="light")document.documentElement.dataset.theme="light"}catch(e){}`;
