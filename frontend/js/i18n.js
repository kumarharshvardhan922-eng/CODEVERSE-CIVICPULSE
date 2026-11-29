(function () {
  const LANG_STORAGE_KEY = 'civicpulse_lang';
  let currentLang = localStorage.getItem(LANG_STORAGE_KEY) === 'hi' ? 'hi' : 'en';
  let dictionary = {};

  function getBasePrefix() {
    return window.location.pathname.includes('/pages/') ? '..' : '.';
  }

  function lookup(key) {
    const parts = key.split('.');
    let cur = dictionary;
    for (const p of parts) {
      if (cur && typeof cur === 'object' && p in cur) {
        cur = cur[p];
      } else {
        return key;
      }
    }
    return typeof cur === 'string' ? cur : key;
  }

  function applyTranslations() {
    document.documentElement.lang = currentLang;
    document.querySelectorAll('[data-i18n]').forEach((node) => {
      const key = node.getAttribute('data-i18n');
      const val = lookup(key);
      if (val !== key) {
        node.textContent = val;
      }
    });
  }

  async function loadLanguage(lang) {
    currentLang = lang === 'hi' ? 'hi' : 'en';
    localStorage.setItem(LANG_STORAGE_KEY, currentLang);
    try {
      const res = await fetch(`${getBasePrefix()}/i18n/${currentLang}.json`);
      if (res.ok) {
        dictionary = await res.json();
      }
    } catch (_err) {
      // Keep existing dictionary on transient failure
    }
    applyTranslations();
    return currentLang;
  }

  window.CivicI18n = {
    t: lookup,
    getLang: () => currentLang,
    loadLanguage,
    applyTranslations,
  };
})();
