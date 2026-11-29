(function() {
    'use strict';

    const DEBUG = GM_getValue('debug_mode', false);
    const IS_LOCAL = GM_info.script.version === 'LocalDev';
    const FOLDER_URL = IS_LOCAL ? 'http://localhost:5500/styles/' : 'https://sang765.github.io/HakoMonetTheme/styles/';
    const CSS_FILE = 'userscript/debuglog/hmt-debug-log.css';
    const CSS_MAP_FILE = 'userscript/debuglog/hmt-debug-log.css.map';
    const MAX_LOGS = 1000;
    const LEVELS = ['log', 'info', 'warn', 'error', 'debug'];

    const logs = [];
    let dialog = null;
    let cachedCssBlobUrl = null;
    let activeLevel = 'all';
    let searchTerm = '';
    let renderQueued = false;

    const originals = {
        log: console.log.bind(console),
        info: console.info.bind(console),
        warn: console.warn.bind(console),
        error: console.error.bind(console),
        debug: (console.debug || console.log).bind(console)
    };

    function debugLog(...args) {
        if (DEBUG) originals.log('[DebugLog]', ...args);
    }

    function safeString(value) {
        if (typeof value === 'string') return value;
        if (value instanceof Error) return value.stack || value.message;
        if (value === undefined) return 'undefined';
        if (value === null) return 'null';
        try {
            return JSON.stringify(value);
        } catch (error) {
            return String(value);
        }
    }

    function formatArgs(args) {
        return args.map(safeString).join(' ');
    }

    function isUserscriptLog(args) {
        const first = typeof args[0] === 'string' ? args[0] : '';
        return /^\[[^\]]+\]/.test(first) || /HakoMonetTheme|HMT/i.test(first);
    }

    function record(level, args) {
        const first = typeof args[0] === 'string' ? args[0] : '';
        const sourceMatch = first.match(/^\[([^\]]{1,32})\]/);
        logs.push({
            time: Date.now(),
            level: LEVELS.indexOf(level) >= 0 ? level : 'log',
            source: sourceMatch ? sourceMatch[1] : '',
            message: formatArgs(args)
        });
        if (logs.length > MAX_LOGS) logs.splice(0, logs.length - MAX_LOGS);
        if (dialog) scheduleRender();
    }

    // Tap the console but keep original behaviour intact. Only userscript-style
    // prefixed lines are recorded, so unrelated page noise does not flood the view.
    LEVELS.forEach(level => {
        console[level] = function(...args) {
            try {
                originals[level](...args);
            } catch (error) {
                /* original console failed — ignore */
            }
            try {
                if (isUserscriptLog(args)) record(level, args);
            } catch (error) {
                /* never break the page because of logging */
            }
        };
    });

    function timeLabel(timestamp) {
        try {
            return new Date(timestamp).toLocaleTimeString('vi-VN', { hour12: false });
        } catch (error) {
            return new Date(timestamp).toLocaleTimeString();
        }
    }

    function visibleLogs() {
        return logs.filter(entry => {
            const levelOk = activeLevel === 'all' || entry.level === activeLevel;
            const term = searchTerm.trim().toLowerCase();
            const textOk = !term || (entry.message + ' ' + entry.source).toLowerCase().indexOf(term) !== -1;
            return levelOk && textOk;
        });
    }

    function addStylesheet() {
        if (!cachedCssBlobUrl) return;
        if (document.head.querySelector(`link[href="${cachedCssBlobUrl}"]`)) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = cachedCssBlobUrl;
        document.head.appendChild(link);
    }

    function loadStyles() {
        addStylesheet();
        if (cachedCssBlobUrl) return;

        Promise.all([
            fetch(FOLDER_URL + CSS_FILE).then(response => response.text()),
            fetch(FOLDER_URL + CSS_MAP_FILE).then(response => response.text()).catch(() => '')
        ])
            .then(([css, mapContent]) => {
                if (mapContent) {
                    css += '\n/*# sourceMappingURL=data:application/json;base64,' +
                        btoa(unescape(encodeURIComponent(mapContent))) + ' */';
                }
                cachedCssBlobUrl = URL.createObjectURL(new Blob([css], { type: 'text/css' }));
                addStylesheet();
            })
            .catch(error => debugLog('Không tải được CSS debug log:', error));
    }

    function scheduleRender() {
        if (renderQueued || !dialog) return;
        renderQueued = true;
        requestAnimationFrame(() => {
            renderQueued = false;
            if (dialog) render();
        });
    }

    function render() {
        if (!dialog) return;
        const list = dialog.querySelector('.hmt-debug-list');
        const empty = dialog.querySelector('.hmt-debug-empty');
        const count = dialog.querySelector('.hmt-debug-count');
        if (!list) return;

        const visible = visibleLogs();
        if (count) count.textContent = `${visible.length}/${logs.length} dòng`;
        if (empty) empty.style.display = visible.length ? 'none' : 'flex';

        const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
        const fragment = document.createDocumentFragment();

        visible.forEach(entry => {
            const row = document.createElement('div');
            row.className = 'hmt-debug-row hmt-debug-row--' + entry.level;

            const badge = document.createElement('span');
            badge.className = 'hmt-debug-level';
            badge.textContent = entry.level.toUpperCase();

            const time = document.createElement('span');
            time.className = 'hmt-debug-time';
            time.textContent = timeLabel(entry.time);

            const source = document.createElement('span');
            source.className = 'hmt-debug-source';
            source.textContent = entry.source;

            const message = document.createElement('span');
            message.className = 'hmt-debug-message';
            message.textContent = entry.message;

            row.appendChild(badge);
            row.appendChild(time);
            if (entry.source) row.appendChild(source);
            row.appendChild(message);
            fragment.appendChild(row);
        });

        list.textContent = '';
        list.appendChild(fragment);
        if (atBottom) list.scrollTop = list.scrollHeight;
    }

    function showToast(message) {
        if (!dialog) return;
        const toast = dialog.querySelector('.hmt-debug-toast');
        if (!toast) return;
        toast.textContent = message;
        toast.classList.add('is-visible');
        setTimeout(() => toast.classList.remove('is-visible'), 2200);
    }

    function copyVisibleLogs() {
        const text = visibleLogs().map(entry => {
            const prefix = entry.source ? '[' + entry.source + ']' : '';
            const message = prefix && entry.message.indexOf(prefix) === 0
                ? entry.message.slice(prefix.length).trim()
                : entry.message;
            return `[${timeLabel(entry.time)}] [${entry.level.toUpperCase()}]` +
                (prefix ? ` ${prefix}` : '') + ` ${message}`;
        }).join('\n');

        if (!text) {
            showToast('Không có log để copy');
            return;
        }

        const fallback = () => {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            (window.top || window).document.body.appendChild(area);
            area.select();
            let ok = false;
            try {
                ok = document.execCommand('copy');
            } catch (error) {
                ok = false;
            }
            area.remove();
            showToast(ok ? `Đã copy ${visibleLogs().length} dòng` : 'Copy thất bại');
        };

        if (typeof GM_setClipboard === 'function') {
            GM_setClipboard(text, 'text');
            showToast(`Đã copy ${visibleLogs().length} dòng`);
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
                .then(() => showToast(`Đã copy ${visibleLogs().length} dòng`))
                .catch(fallback);
        } else {
            fallback();
        }
    }

    function createDialog() {
        const wrapper = document.createElement('div');
        wrapper.className = 'hmt-debug-dialog';
        wrapper.innerHTML = `
            <div class="hmt-debug-overlay">
                <div class="hmt-debug-content">
                    <div class="hmt-debug-header">
                        <div class="hmt-debug-title-group">
                            <h3>Debug Log</h3>
                            <span class="hmt-debug-subtitle">Console của HakoMonetTheme</span>
                        </div>
                        <button class="hmt-debug-close" aria-label="Đóng">&times;</button>
                    </div>
                    <div class="hmt-debug-toolbar">
                        <input type="search" class="hmt-debug-search" placeholder="Tìm trong log..." aria-label="Tìm kiếm log">
                        <div class="hmt-debug-filters" role="group" aria-label="Lọc level">
                            ${['all'].concat(LEVELS).map(level =>
                                `<button type="button" class="hmt-debug-filter${level === 'all' ? ' is-active' : ''}" data-level="${level}">${level.toUpperCase()}</button>`
                            ).join('')}
                        </div>
                        <div class="hmt-debug-actions">
                            <span class="hmt-debug-count">0/${logs.length} dòng</span>
                            <button type="button" class="hmt-debug-copy">Copy</button>
                            <button type="button" class="hmt-debug-clear">Xoá</button>
                        </div>
                    </div>
                    <div class="hmt-debug-list" role="log" aria-live="polite"></div>
                    <div class="hmt-debug-empty">Chưa có log. Bật Debug Mode rồi tải lại trang để ghi log chi tiết.</div>
                    <div class="hmt-debug-toast" role="status"></div>
                </div>
            </div>
        `;
        return wrapper;
    }

    function setupListeners(currentDialog) {
        const close = () => closeDialog();
        const closeBtn = currentDialog.querySelector('.hmt-debug-close');
        const overlay = currentDialog.querySelector('.hmt-debug-overlay');
        const search = currentDialog.querySelector('.hmt-debug-search');
        const copyBtn = currentDialog.querySelector('.hmt-debug-copy');
        const clearBtn = currentDialog.querySelector('.hmt-debug-clear');
        const filters = currentDialog.querySelectorAll('.hmt-debug-filter');

        if (closeBtn) closeBtn.addEventListener('click', close);
        if (overlay) overlay.addEventListener('click', event => {
            if (event.target === overlay) close();
        });

        if (search) {
            search.addEventListener('input', () => {
                searchTerm = search.value || '';
                render();
            });
        }

        filters.forEach(button => {
            button.addEventListener('click', () => {
                activeLevel = button.getAttribute('data-level') || 'all';
                filters.forEach(item => item.classList.toggle('is-active', item === button));
                render();
            });
        });

        if (copyBtn) copyBtn.addEventListener('click', copyVisibleLogs);
        if (clearBtn) clearBtn.addEventListener('click', () => {
            logs.length = 0;
            render();
            showToast('Đã xoá log');
        });

        const escHandler = event => {
            if (event.key === 'Escape') {
                closeDialog();
                document.removeEventListener('keydown', escHandler);
            }
        };
        document.addEventListener('keydown', escHandler);
        currentDialog._escHandler = escHandler;
    }

    function closeDialog() {
        if (!dialog) return;
        if (dialog._escHandler) document.removeEventListener('keydown', dialog._escHandler);
        dialog.remove();
        document.head.querySelectorAll(`link[href="${cachedCssBlobUrl}"]`).forEach(link => link.remove());
        dialog = null;
    }

    function openDialog() {
        if (dialog) {
            dialog.remove();
            dialog = null;
        }

        loadStyles();

        dialog = createDialog();
        if (window.HMTDesignTokens && typeof window.HMTDesignTokens.apply === 'function') {
            window.HMTDesignTokens.apply(dialog);
        }

        const target = document.documentElement;
        target.insertBefore(dialog, target.firstChild);
        setupListeners(dialog);
        render();
        debugLog('Debug log dialog opened');
    }

    window.HMTDebugLog = {
        open: openDialog,
        close: closeDialog,
        clear: () => { logs.length = 0; if (dialog) render(); },
        getLogs: () => logs.slice(),
        getVisibleLogs: () => visibleLogs(),
        setFilter: (level, term) => {
            activeLevel = LEVELS.indexOf(level) >= 0 || level === 'all' ? level : 'all';
            searchTerm = term || '';
            if (dialog) render();
        },
        record: (level, ...args) => record(level, args),
        levels: LEVELS.slice()
    };

    debugLog('Debug log module loaded');
})();
