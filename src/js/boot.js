// Загрузчик Glow: настройки, медиатека-метаданные, плейлисты, свои стили хранятся в файлах
// %APPDATA%\Glow\*.json (их не трогает установщик при обновлении).
// Перед запуском интерфейса файлы копируются в localStorage, а каждое изменение
// localStorage с ключом glow.* сразу записывается обратно в файл.
// Данные (meta: оценки, история, плейлисты) в localStorage не кладём (2.2.1): у него предел около 5 млн знаков
// на всё, и на большой медиатеке запись срывалась. Их отдаём интерфейсу напрямую, а правки пишет store.js.

const T = window.__TAURI__;
const KEYS = ['settings', 'meta', 'resume', 'customStyles', 'styleDraft', 'styleAssets', 'hearing'];
const chains = {};

function persist(key, value) {
  // После восстановления из копии прежние данные из памяти на диск не пишем.
  if (!T || window.__glowStop) return Promise.resolve();
  // Записи одного ключа идут строго по очереди, чтобы старые данные не перезаписали новые.
  const prev = chains[key] || Promise.resolve();
  const next = prev.then(() => (value === null
    ? T.core.invoke('store_delete', { key })
    : T.core.invoke('store_write', { key, content: value }))).catch((e) => console.warn('store', key, e));
  chains[key] = next;
  return next;
}

/** Команда ядра для данных: в той же очереди, но с ответом и ошибкой. */
window.__glowSend = (cmd, args) => {
  const run = (chains.meta || Promise.resolve()).then(() => T.core.invoke(cmd, args));
  chains.meta = run.catch(() => {});
  return run;
};

/** Дождаться, пока все изменения записаны на диск (перед закрытием окна). */
window.__glowFlush = () => Promise.all(Object.values(chains));

async function boot() {
  if (T) {
    try {
      const files = (await T.core.invoke('store_read_all').catch(() => T.core.invoke('store_read_all'))) || {};
      window.__glowJournal = !!files._journal;
      for (const k of KEYS) {
        const lsKey = 'glow.' + k;
        if (k === 'meta') {
          // Копия из внутреннего хранилища нужна, только если файла нет (переход с очень старой версии).
          window.__glowMeta = files.meta !== undefined ? files.meta : localStorage.getItem(lsKey);
          window.__glowMetaSaved = files.meta !== undefined;
          if (files.meta !== undefined) localStorage.removeItem(lsKey);
        } else if (files[k] !== undefined) {
          try { localStorage.setItem(lsKey, files[k]); } catch (e) { console.warn('store', k, e); }
        } else {
          // Первый запуск новой версии: переносим то, что было во внутреннем хранилище.
          const cur = localStorage.getItem(lsKey);
          if (cur) persist(k, cur);
        }
      }
    } catch (e) {
      console.warn('Не удалось прочитать данные Glow из файлов', e);
      window.__glowReadFailed = true; // не принять это за новую установку (1.40)
    }
    const setItem = Storage.prototype.setItem;
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (k, v) {
      const key = this === localStorage && typeof k === 'string' && k.startsWith('glow.') ? k.slice(5) : '';
      if (!KEYS.includes(key)) { setItem.call(this, k, v); return; }
      // Внутреннее хранилище переполнено — файл всё равно пишем: главный он.
      try { setItem.call(this, k, v); } catch (e) { console.warn('store', key, e); }
      persist(key, String(v));
    };
    Storage.prototype.removeItem = function (k) {
      removeItem.call(this, k);
      if (this === localStorage && typeof k === 'string' && k.startsWith('glow.')) {
        const key = k.slice(5);
        if (KEYS.includes(key)) persist(key, null);
      }
    };
  }
  await import('./main.js');
}

boot();
