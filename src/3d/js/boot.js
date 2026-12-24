// Запуск вынесен из страницы: внутри Glow встроенные скрипты запрещены.
import('./main.js').then(m => m.start()).catch(e => { console.error(e); document.querySelector('#boot b').textContent = 'Сцена не запустилась. Обнови страницу, а если не поможет, пришли этот текст: ' + e.message; });
