(function() {
    'use strict';

    const DEBUG = GM_getValue('debug_mode', false);
    const TARGET_DOMAINS = ['docln', 'hako', 'i2.hako.vip', 'docln.sbs', 'docln.net', 'ln.hako.vn'];

    function debugLog(...args) {
        if (DEBUG && typeof window.Logger !== 'undefined') {
            window.Logger.log('colorsLoader', ...args);
        } else if (DEBUG) {
            console.log('[ColorsLoader]', ...args);
        }
    }

    function isTargetDomain(url) {
        if (!url) return false;
        return TARGET_DOMAINS.some(domain => url.includes(domain));
    }

    // Page type detection
    function detectPageType() {
        // Check for info page (story details)
        if (document.querySelector('div.col-4.col-md.feature-item.width-auto-xl')) {
            return 'info-truyen';
        }

        // Check for profile page
        if (document.querySelector('main.profile-page')) {
            return 'profile';
        }

        // Default to general pages
        return 'general';
    }

    // Hako's reading toolbar is not always ".rd-basic_icon.row" (mobile/newer
    // layouts differ). Fall back to the /truyen/<id> URL when the info-page
    // marker is absent.
    function isReadingPage() {
        if (document.querySelector('.rd-basic_icon, .rd_sd-button_item, .set-input.clear.justify-center')) {
            return true;
        }
        const path = window.location.pathname || '';
        if (!/\/truyen\/[^/]+/i.test(path)) return false;
        return !document.querySelector('div.col-4.col-md.feature-item.width-auto-xl');
    }

    function findCoverElement(root) {
        const scope = root || document;
        return scope.querySelector('.series-cover .img-in-ratio') ||
            scope.querySelector('.series-cover img') ||
            scope.querySelector('meta[property="og:image"]');
    }

    // Theme detection — reuse the single source of truth when available.
    // The fallback mirrors theme-detector.js: explicit "light" always wins.
    function detectTheme() {
        if (window.ThemeDetector && typeof window.ThemeDetector.getCurrentTheme === 'function') {
            const detected = window.ThemeDetector.getCurrentTheme();
            return detected === 'dark' ? 'dark' : 'light';
        }

        const parse = (value) => {
            if (value === null || value === undefined) return null;
            const normalized = String(value).trim().toLowerCase();
            if (['true', '1', 'dark', 'on'].includes(normalized)) return 'dark';
            if (['false', '0', 'light', 'off'].includes(normalized)) return 'light';
            return null;
        };

        let stored = null;
        try {
            stored = parse(localStorage.getItem('night_mode'));
        } catch (e) {
            stored = null;
        }

        let cookie = null;
        const cookies = document.cookie ? document.cookie.split(';') : [];
        for (const entry of cookies) {
            const separator = entry.indexOf('=');
            if (separator === -1) continue;
            if (entry.slice(0, separator).trim() !== 'night_mode') continue;
            cookie = parse(entry.slice(separator + 1).trim());
        }

        return stored || cookie || 'light';
    }

    // The CSS templates below were authored for dark mode (high tone = surface).
    // For light mode the tones are inverted: palette[900] (near black) becomes
    // palette[100] (near white), palette[800] -> palette[200], etc.
    function getThemePalette(palette, theme) {
        if (!palette || theme !== 'light') return palette;
        const themed = {};
        Object.keys(palette).forEach(key => {
            const tone = Number(key);
            if (Number.isInteger(tone)) themed[key] = palette[1000 - tone] || palette[tone];
        });
        return themed;
    }

    // Check if reading page and disable colors setting
    function shouldDisableColorsOnReadingPage() {
        return isReadingPage() &&
               window.HMTConfig &&
               window.HMTConfig.getDisableColorsOnReadingPage &&
               window.HMTConfig.getDisableColorsOnReadingPage();
    }

    // Main initialization function
    function initColorsLoader() {
        debugLog('Initializing Colors Loader...');

        // Check if colors should be disabled on reading page
        if (shouldDisableColorsOnReadingPage()) {
            debugLog('Colors disabled on reading page, skipping color application');
            return;
        }

        const pageType = detectPageType();
        const theme = detectTheme();

        debugLog(`Detected page type: ${pageType}, theme: ${theme}`);

        // Setup CORS handling for images
        setupImageCorsHandling();

        // Apply colors based on page type and theme
        applyColorsForPage(pageType, theme);

        // Setup event listeners for real-time updates
        setupEventListeners(pageType);
    }

    // Apply colors based on page type and theme
    function applyColorsForPage(pageType, theme) {
        debugLog(`Applying colors for ${pageType} page in ${theme} theme`);

        switch (pageType) {
            case 'general':
                applyGeneralPageColors(theme);
                break;
            case 'info-truyen':
                applyInfoTruyenPageColors(theme);
                break;
            case 'profile':
                applyProfilePageColors(theme);
                break;
            default:
                debugLog('Unknown page type, applying general colors');
                applyGeneralPageColors(theme);
        }
    }

    // Apply colors for general pages
    function applyGeneralPageColors(theme) {
        debugLog(`Applying general page colors for ${theme} theme`);

        // Check if we're on a story info page (should not apply general colors)
        if (document.querySelector('div.col-4.col-md.feature-item.width-auto-xl')) {
            debugLog('On info page, skipping general colors');
            return;
        }

        // Reading pages have no .series-cover element, so "Thumbnail" needs to
        // look the cover up on the story's info page instead.
        const colorMode = window.HMTConfig && window.HMTConfig.getColorMode ?
            window.HMTConfig.getColorMode() : 'default';
        const reading = isReadingPage();
        const extractFromAvatar = window.HMTConfig && window.HMTConfig.getExtractColorFromAvatar ?
            window.HMTConfig.getExtractColorFromAvatar() : false;

        // Reading pages follow "Trang đọc" only. Avatar extraction is for the
        // general UI and must not override the reading-page thumbnail mode.
        if (reading) {
            if (colorMode === 'thumbnail') {
                debugLog('Reading page thumbnail mode enabled');
                applyReadingPageThumbnailColor(theme, 'general');
            } else {
                debugLog('Using config colors for reading page');
                applyConfigColorScheme(theme, 'general');
            }
            return;
        }

        if (extractFromAvatar) {
            debugLog('Avatar extraction enabled, applying avatar colors');
            applyAvatarColorScheme(theme, 'general');
        } else {
            debugLog('Using config colors');
            applyConfigColorScheme(theme, 'general');
        }

        // Setup avatar change detection for general pages
        setupAvatarChangeDetection('general');
    }

    // Apply colors for info truyen pages
    function applyInfoTruyenPageColors(theme) {
        debugLog(`Applying info truyen page colors for ${theme} theme`);

        const infoPageColorMode = window.HMTConfig && window.HMTConfig.getInfoPageColorMode ?
            window.HMTConfig.getInfoPageColorMode() : 'thumbnail';

        debugLog('Info page color mode:', infoPageColorMode);

        if (infoPageColorMode === 'default') {
            applyConfigColorScheme(theme, 'info-truyen');
        } else if (infoPageColorMode === 'thumbnail') {
            applyThumbnailColorScheme(theme, 'info-truyen');
        } else if (infoPageColorMode === 'avatar') {
            applyAvatarColorScheme(theme, 'info-truyen');
        }
    }

    // Apply colors for profile pages
    function applyProfilePageColors(theme) {
        debugLog(`Applying profile page colors for ${theme} theme`);

        const profileColorMode = window.HMTConfig && window.HMTConfig.getProfileColorMode ?
            window.HMTConfig.getProfileColorMode() : 'default';

        debugLog('Profile color mode:', profileColorMode);

        if (profileColorMode === 'default') {
            applyConfigColorScheme(theme, 'profile');
        } else if (profileColorMode === 'avatar') {
            applyAvatarColorScheme(theme, 'profile');
        } else if (profileColorMode === 'banner') {
            applyBannerColorScheme(theme, 'profile');
        }
    }

    // Apply config-based colors
    function applyConfigColorScheme(theme, pageType) {
        const defaultColor = window.HMTConfig && window.HMTConfig.getDefaultColor ?
            window.HMTConfig.getDefaultColor() : (theme === 'dark' ? '#063c30' : '#FCE4EC');

        debugLog(`Applying config color: ${defaultColor} for ${pageType} page`);

        if (!isValidColor(defaultColor)) {
            debugLog('Invalid color, using default scheme');
            applyDefaultColorScheme(theme, pageType);
            return;
        }

        const monetPalette = MonetAPI.generateMonetPalette(defaultColor);
        const isLightColor = MonetAPI.isColorLight(defaultColor);

        applyMonetColorScheme(monetPalette, isLightColor, theme, pageType);
    }

    // Resolve relative cover URLs and optionally route through the configured
    // CORS proxy so canvas analysis does not taint / fail in userscript managers.
    function resolveCoverUrl(url) {
        if (!url) return null;
        if (/^https?:\/\//i.test(url)) return url;
        if (url.indexOf('//') === 0) return window.location.protocol + url;
        return window.location.origin + (url.charAt(0) === '/' ? '' : '/') + url;
    }

    function getProxyUrl(url) {
        const useProxy = window.HMTConfig && window.HMTConfig.getUseProxy ?
            window.HMTConfig.getUseProxy() : true;
        if (!useProxy) return url;

        const preferred = window.HMTConfig && window.HMTConfig.getPreferredProxy ?
            window.HMTConfig.getPreferredProxy() : 'images.weserv.nl';
        const servers = {
            'images.weserv.nl': 'https://images.weserv.nl/?url=',
            'allOrigins.nl': 'https://api.allorigins.win/raw?url=',
            'cors-anywhere.herokuapp.com': 'https://cors-anywhere.herokuapp.com/',
            'corsproxy.io': 'https://corsproxy.io/?key=990f3464&url='
        };
        const base = servers[preferred] || servers['images.weserv.nl'];
        return base + encodeURIComponent(url);
    }

    function extractCoverUrl(element) {
        if (!element) return null;
        if (element.tagName && element.tagName.toLowerCase() === 'meta') {
            return element.getAttribute('content');
        }
        if (element.tagName && element.tagName.toLowerCase() === 'img') {
            return element.src || element.getAttribute('data-src') || element.getAttribute('data-original');
        }
        const style = element.getAttribute('style') || (element.style && element.style.cssText) || '';
        const match = style.match(/background-image\s*:\s*url\(['"]?(.*?)['"]?\)/i);
        if (match && match[1]) return match[1];
        const img = element.querySelector ? element.querySelector('img') : null;
        if (img) return img.src || img.getAttribute('data-src') || img.getAttribute('data-original');
        return null;
    }

    // Reading pages render chapters, not .series-cover. Fetch the info page and
    // read its cover image instead (same approach the legacy color modules used).
    // Reading chapters often embed the scanned cover as a normal <img> with no
    // .series-cover wrapper. Pick the largest meaningful image on the page.
    function findLargestPageImage() {
        const images = Array.prototype.slice.call(document.querySelectorAll('img'));
        let best = null;
        let bestArea = 0;

        images.forEach(img => {
            const rect = img.getBoundingClientRect ? img.getBoundingClientRect() : null;
            const width = img.naturalWidth || parseInt(img.getAttribute('width'), 10) || (rect ? rect.width : 0);
            const height = img.naturalHeight || parseInt(img.getAttribute('height'), 10) || (rect ? rect.height : 0);
            const area = width * height;
            if (width >= 180 && height >= 180 && area > bestArea) {
                best = img;
                bestArea = area;
            }
        });

        if (!best) {
            const coverLike = images.find(img => {
                const src = img.src || img.getAttribute('data-src') || '';
                return src && /cover|thumbnail|minh-hoa|uploads/i.test(src);
            });
            if (coverLike) best = coverLike;
        }

        if (DEBUG && images.length) {
            debugLog('Ảnh trên trang đọc:', images.slice(0, 8).map(img => ({
                src: img.src || img.getAttribute('data-src'),
                w: img.naturalWidth,
                h: img.naturalHeight
            })));
        }
        return best;
    }

    // Chapter images are often lazy-loaded, so their natural size is still 0
    // when the script initialises. Poll briefly before giving up and fetching
    // the info page instead.
    function waitForPageImage(timeout = 3000) {
        return new Promise(resolve => {
            const started = Date.now();
            const check = () => {
                const image = findLargestPageImage();
                const url = image && (image.src || image.getAttribute('data-src'));
                if (url) {
                    resolve(resolveCoverUrl(url));
                    return;
                }
                if (Date.now() - started >= timeout) {
                    resolve(null);
                    return;
                }
                setTimeout(check, 250);
            };
            check();
        });
    }

    function fetchInfoPageCover(storyId) {
        const infoUrl = window.location.origin + '/truyen/' + storyId;
        debugLog('Đang lấy ảnh bìa từ trang truyện:', infoUrl);

        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: infoUrl,
                timeout: 15000,
                onload: function(response) {
                    if (response.status !== 200) {
                        reject('Info page HTTP ' + response.status);
                        return;
                    }
                    try {
                        const doc = new DOMParser().parseFromString(response.responseText, 'text/html');
                        const chapterLink = Array.prototype.slice.call(doc.querySelectorAll('a[href]'))
                            .find(link => /\/(chuong|c\d+-[^/]+)/i.test(link.getAttribute('href') || ''));
                        if (DEBUG && chapterLink) {
                            debugLog('Chương đầu tiên tìm được:', chapterLink.getAttribute('href'));
                            const chapterUrl = resolveCoverUrl(chapterLink.getAttribute('href'));
                            GM_xmlhttpRequest({
                                method: 'GET',
                                url: chapterUrl,
                                timeout: 10000,
                                onload: function(chapterResponse) {
                                    if (chapterResponse.status !== 200) return;
                                    try {
                                        const chapterDoc = new DOMParser().parseFromString(chapterResponse.responseText, 'text/html');
                                        debugLog('DOM trang chương:', {
                                            rdToolbar: !!chapterDoc.querySelector('.rd-basic_icon'),
                                            rdButton: !!chapterDoc.querySelector('.rd_sd-button_item'),
                                            setInput: !!chapterDoc.querySelector('.set-input'),
                                            imgCount: chapterDoc.querySelectorAll('img').length
                                        });
                                    } catch (e) {
                                        debugLog('Không đọc được DOM trang chương:', e);
                                    }
                                }
                            });
                        }

                        const cover = findCoverElement(doc);
                        const url = extractCoverUrl(cover);
                        if (url) resolve(resolveCoverUrl(url));
                        else reject('Không tìm thấy URL ảnh bìa trên trang truyện');
                    } catch (error) {
                        reject('Lỗi parse trang truyện: ' + error);
                    }
                },
                onerror: function(error) {
                    reject('Lỗi mạng khi lấy trang truyện: ' + error);
                },
                ontimeout: function() {
                    reject('Timeout khi lấy trang truyện');
                }
            });
        });
    }

    function getReadingPageCoverUrl() {
        const localCover = extractCoverUrl(findCoverElement(document));
        if (localCover) {
            debugLog('Dùng ảnh bìa có sẵn trên trang:', localCover);
            return Promise.resolve(resolveCoverUrl(localCover));
        }

        const match = window.location.pathname.match(/\/truyen\/([^/]+)/);
        if (!match) {
            return waitForPageImage().then(pageImageUrl => {
                if (!pageImageUrl) throw new Error('Không tìm thấy story ID trong URL và cũng không có ảnh trên trang');
                return pageImageUrl;
            });
        }

        // The chapter itself has no cover — the story info page does. Try that
        // first, and only then fall back to the largest image on this chapter.
        return fetchInfoPageCover(match[1])
            .then(infoUrl => {
                debugLog('Dùng ảnh bìa từ trang thông tin truyện:', infoUrl);
                return infoUrl;
            })
            .catch(infoError => {
                debugLog('Không lấy được bìa từ trang truyện, thử ảnh trên chương:', infoError);
                return waitForPageImage().then(pageImageUrl => {
                    if (!pageImageUrl) throw infoError;
                    debugLog('Dùng ảnh lớn nhất trên chương làm thumbnail:', pageImageUrl);
                    return pageImageUrl;
                });
            });
    }

    function isNearWhite(color) {
        if (!MonetAPI || !MonetAPI.hexToRgb || !isValidColor(color)) return false;
        const rgb = MonetAPI.hexToRgb(color);
        if (!rgb) return false;
        return (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000 > 245;
    }

    // A pale cover (lots of white) yields a near-white accent, and a light
    // palette built from it is indistinguishable from the plain page. Nudge
    // saturation/lightness so the theme is actually visible.
    function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const l = (max + min) / 2;
        let h = 0, s = 0;
        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h /= 6;
        }
        return { h, s, l };
    }

    function hslToRgb(h, s, l) {
        if (s === 0) {
            const v = Math.round(l * 255);
            return { r: v, g: v, b: v };
        }
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const channel = t => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        return {
            r: Math.round(channel(h + 1 / 3) * 255),
            g: Math.round(channel(h) * 255),
            b: Math.round(channel(h - 1 / 3) * 255)
        };
    }

    function boostColorVibrance(color) {
        if (!isValidColor(color) || !MonetAPI || !MonetAPI.hexToRgb) return color;
        const rgb = MonetAPI.hexToRgb(color);
        if (!rgb) return color;
        const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
        const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
        if (brightness > 200 || hsl.s < 0.28) {
            const boosted = hslToRgb(hsl.h, Math.max(hsl.s, 0.32), Math.min(hsl.l, 0.55));
            const hex = MonetAPI.rgbToHex(boosted.r, boosted.g, boosted.b);
            debugLog('Accent quá nhạt, tăng bão hòa:', color, '->', hex);
            return hex;
        }
        return color;
    }

    // Some proxies return a blank/error image that still "loads" successfully.
    // Treat the analyzer's fallback tones as failures and retry the direct URL.
    function analyzeCoverColorWithFallback(coverUrl) {
        const proxied = getProxyUrl(coverUrl);
        return analyzeImageColorTraditionalAccent(proxied)
            .then(color => {
                const suspicious = !isValidColor(color) || isNearWhite(color) ||
                    String(color).toLowerCase() === '#063c30';
                if (!suspicious || proxied === coverUrl) {
                    if (suspicious) throw new Error('Màu thumbnail không đáng tin');
                    return color;
                }
                debugLog('Proxy trả màu rỗng, thử URL gốc:', coverUrl);
                return analyzeImageColorTraditionalAccent(coverUrl);
            });
    }

    function applyReadingPageThumbnailColor(theme, pageType) {
        getReadingPageCoverUrl()
            .then(coverUrl => {
                debugLog('Reading page cover URL:', coverUrl);
                return analyzeCoverColorWithFallback(coverUrl);
            })
            .then(dominantColor => {
                debugLog('Reading page dominant color:', dominantColor);
                if (!isValidColor(dominantColor) || isNearWhite(dominantColor)) {
                    debugLog('Màu thumbnail không hợp lệ/trắng, dùng màu cài đặt');
                    applyConfigColorScheme(theme, pageType);
                    addOverlay();
                    return;
                }
                // Boost only on light reading pages, where an almost-white
                // accent would make the whole theme look blank. Elsewhere keep
                // the exact accent taken from the cover.
                const accent = theme === 'light' ? boostColorVibrance(dominantColor) : dominantColor;
                const palette = MonetAPI.generateMonetPalette(accent);
                applyMonetColorScheme(palette, MonetAPI.isColorLight(accent), theme, pageType);
                addOverlay();
            })
            .catch(error => {
                debugLog('Lỗi lấy màu thumbnail cho trang đọc:', error);
                applyConfigColorScheme(theme, pageType);
                addOverlay();
            });
    }

    // Apply thumbnail-based colors (for info pages)
    function applyThumbnailColorScheme(theme, pageType) {
        const coverUrl = resolveCoverUrl(extractCoverUrl(findCoverElement(document)));
        if (!coverUrl) {
            debugLog('No cover element/URL found, falling back to config colors');
            applyConfigColorScheme(theme, pageType);
            return;
        }

        debugLog('Analyzing thumbnail color from:', coverUrl);

        analyzeCoverColorWithFallback(coverUrl)
            .then(dominantColor => {
                debugLog('Thumbnail dominant color:', dominantColor);

                if (!isValidColor(dominantColor)) {
                    debugLog('Invalid thumbnail color, falling back to config');
                    applyConfigColorScheme(theme, pageType);
                    return;
                }

                // Info pages keep the accent exactly as extracted from the cover.
                const accent = dominantColor;
                const monetPalette = MonetAPI.generateMonetPalette(accent);
                const isLightColor = MonetAPI.isColorLight(accent);

                applyMonetColorScheme(monetPalette, isLightColor, theme, pageType);

                // Add overlay for reading pages
                if (isReadingPage()) {
                    addOverlay();
                }
            })
            .catch(error => {
                debugLog('Error analyzing thumbnail:', error);
                applyConfigColorScheme(theme, pageType);
            });
    }

    // Apply avatar-based colors
    function applyAvatarColorScheme(theme, pageType) {
        debugLog(`Applying avatar colors for ${pageType} page`);

        let avatarSelector;
        if (pageType === 'profile') {
            avatarSelector = '.profile-ava img';
        } else {
            avatarSelector = '.nav-user_avatar img';
        }

        const avatarElement = document.querySelector(avatarSelector);
        if (!avatarElement) {
            debugLog('No avatar element found, falling back to config colors');
            applyConfigColorScheme(theme, pageType);
            return;
        }

        const avatarSrc = avatarElement.src || avatarElement.getAttribute('data-src');
        if (!avatarSrc) {
            debugLog('No avatar src, setting up load listener');
            // Set up listener for when avatar loads
            avatarElement.addEventListener('load', () => {
                const retrySrc = avatarElement.src || avatarElement.getAttribute('data-src');
                if (retrySrc) {
                    analyzeAndApplyAvatarColor(retrySrc, theme, pageType);
                } else {
                    applyConfigColorScheme(theme, pageType);
                }
            });
            // Timeout fallback
            setTimeout(() => {
                if (!avatarSrc) {
                    applyConfigColorScheme(theme, pageType);
                }
            }, 5000);
            return;
        }

        analyzeAndApplyAvatarColor(avatarSrc, theme, pageType);
    }

    // Helper function to analyze and apply avatar color
    function analyzeAndApplyAvatarColor(avatarSrc, theme, pageType) {
        analyzeImageColorTraditionalAccent(avatarSrc)
            .then(dominantColor => {
                debugLog('Avatar dominant color:', dominantColor);

                if (!isValidColor(dominantColor)) {
                    debugLog('Invalid avatar color, falling back to config');
                    applyConfigColorScheme(theme, pageType);
                    return;
                }

                const monetPalette = MonetAPI.generateMonetPalette(dominantColor);
                const isLightColor = MonetAPI.isColorLight(dominantColor);

                applyMonetColorScheme(monetPalette, isLightColor, theme, pageType);
            })
            .catch(error => {
                debugLog('Error analyzing avatar:', error);
                applyConfigColorScheme(theme, pageType);
            });
    }

    // Apply banner-based colors (for profile pages)
    function applyBannerColorScheme(theme, pageType) {
        debugLog('Applying banner colors for profile page');

        const bannerElement = document.querySelector('.profile-cover .content');
        if (!bannerElement) {
            debugLog('No banner element found, falling back to config colors');
            applyConfigColorScheme(theme, pageType);
            return;
        }

        const backgroundImage = bannerElement.style.backgroundImage;
        if (!backgroundImage || !backgroundImage.includes('url(')) {
            debugLog('No banner background image, falling back to config colors');
            applyConfigColorScheme(theme, pageType);
            return;
        }

        const urlMatch = backgroundImage.match(/url\(['"]?(.*?)['"]?\)/i);
        if (!urlMatch) {
            debugLog('Cannot extract banner URL, falling back to config colors');
            applyConfigColorScheme(theme, pageType);
            return;
        }

        const bannerSrc = urlMatch[1];
        debugLog('Analyzing banner color from:', bannerSrc);

        analyzeImageColorTraditionalAccent(bannerSrc)
            .then(dominantColor => {
                debugLog('Banner dominant color:', dominantColor);

                if (!isValidColor(dominantColor)) {
                    debugLog('Invalid banner color, falling back to config');
                    applyConfigColorScheme(theme, pageType);
                    return;
                }

                const monetPalette = MonetAPI.generateMonetPalette(dominantColor);
                const isLightColor = MonetAPI.isColorLight(dominantColor);

                applyMonetColorScheme(monetPalette, isLightColor, theme, pageType);
            })
            .catch(error => {
                debugLog('Error analyzing banner:', error);
                applyConfigColorScheme(theme, pageType);
            });
    }

    // Apply default color scheme when no other colors are available
    function applyDefaultColorScheme(theme, pageType) {
        const defaultColor = theme === 'dark' ? '#063c30' : '#FCE4EC';
        const defaultPalette = MonetAPI.generateMonetPalette(defaultColor);
        const isLightColor = MonetAPI.isColorLight(defaultColor);

        debugLog(`Applying default color scheme: ${defaultColor} for ${pageType} page`);
        applyMonetColorScheme(defaultPalette, isLightColor, theme, pageType);
    }

    // Main function to apply Monet color scheme
    function applyMonetColorScheme(palette, isLight, theme, pageType) {
        if (!palette) {
            debugLog('No palette provided, skipping color application');
            return;
        }

        const textColor = isLight ? '#000' : '#fff';

        // Light theme needs the inverted palette and dark text; dark theme keeps
        // the original behaviour untouched.
        const themedPalette = getThemePalette(palette, theme);
        const effectiveTextColor = theme === 'light' ? '#111827' : textColor;

        // Generate CSS based on theme and page type
        const css = generateColorCSS(themedPalette, effectiveTextColor, isLight, theme, pageType);

        // Avoid stacking !important rules from earlier async color analyses.
        document.querySelectorAll('style[data-hmt-theme-style]').forEach(style => style.remove());

        const style = GM_addStyle(css);
        if (style && typeof style.setAttribute === 'function') {
            style.setAttribute('data-hmt-theme-style', theme);
        }
        debugLog(`Applied Monet theme with color: ${palette[500]} for ${pageType} page (${theme})`);

        // Add overlay for reading pages
        if (isReadingPage()) {
            addOverlay();
        }
    }

    // Generate CSS based on parameters
    function generateColorCSS(palette, textColor, isLight, theme, pageType) {
        const baseCSS = `
            :root {
                --monet-primary: ${palette[500]};
                --monet-primary-light: ${palette[300]};
                --monet-primary-dark: ${palette[700]};
                --monet-surface: ${palette[100]};
                --monet-surface-dark: ${palette[200]};
                --monet-background: ${palette[50]};
                --monet-background-dark: ${palette[100]};
                --monet-elevated: ${palette[0]};
                --monet-elevated-dark: ${palette[100]};
            }

            ${theme === 'light' ? `
            /* Site uses Tailwind text-white utilities all over chapter headers,
               comment lists and the footer. Override them directly. */
            html body .title-item,
            html body .title-item *,
            html body .sect-header,
            html body .comment-count,
            html body .sect-count,
            html body .timeago,
            html body .ln-comment-item,
            html body .ln-comment-content,
            html body .ln-comment-form,
            html body .ln-comment-form *,
            html body .comment_toolkit,
            html body .comment_toolkit *,
            html body .text-white,
            html body .text-gray-200,
            html body .text-slate-100,
            html body .text-slate-200,
            html body .right {
                color: ${textColor} !important;
            }
            ` : ''}

            /* Faster transitions for interactive elements */
            a, button, .navbar-menu, .nav-submenu, .noti-sidebar, .account-sidebar {
                transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease !important;
            }

            a:hover,
            .long-text a:hover {
                color: ${palette[500]} !important;
            }

            .text-slate-500,
            .long-text a {
                color: ${palette[300]} !important;
            }

            .paging_item.paging_prevnext.next,
            .paging_item.paging_prevnext.prev {
                color: ${palette[500]} !important;
                border-color: ${palette[500]} !important;
            }

            .paging_item.paging_prevnext.next:hover,
            .paging_item.paging_prevnext.prev:hover {
                background-color: ${palette[500]} !important;
                color: ${textColor} !important;
            }

            .series-owner.group-mem,
            .ln-comment-form input.button {
                background-color: ${palette[500]} !important;
            }

            .ln-comment-form input.button,
            .series-users .series-owner_name a,
            .series-users .user-role {
                color: ${textColor} !important;
            }

            .navbar-logo-wrapper .navbar-logo {
                background-color: ${palette[500]} !important;
            }

            #navbar,
            .noti-sidebar .noti-more {
                background-color: ${palette[800]} !important;
            }

            .navbar-menu.at-mobile,
            #navbar-user#guest-menu ul.nav-submenu,
            .account-sidebar,
            .list-volume-wrapper,
            .ln-comment-toolkit,
            .ln-list-option,
            .navbar-menu.at-navbar .nav-submenu,
            .noti-sidebar,
            #sidenav-icon.active,
            .navbar-menu {
                background-color: ${palette[800]} !important;
            }

            #navbar-user#guest-menu ul.nav-submenu,
            .account-sidebar,
            .list-volume-wrapper,
            .ln-comment-toolkit,
            .ln-list-option,
            .navbar-menu.at-mobile,
            .navbar-menu.at-navbar .nav-submenu,
            .noti-sidebar {
                box-shadow: 0 0 14px ${palette[900]} !important;
            }

            .navbar-menu {
                border-bottom-color: ${palette[900]} !important;
            }

            #mainpart,
            #mainpart.at-index,
            .a6-ratio {
                background-color: ${theme === 'light' ? palette[800] : palette[1000]} !important;
            }

            .basic-section,
            .board-list,
            .board_categ-list,
            .detail-list,
            .feature-section,
            .index-top_notification,
            .mail-page .mail-detail-list,
            .modal-content,
            .page-breadcrumb,
            .private-tabs,
            .profile-feature,
            .series-users,
            .showcase-item,
            .sub-index-style {
                background-color: ${palette[900]} !important;
                border-color: ${palette[900]} ${palette[1000]} ${palette[1000]} !important;
            }

            #licensed-list header.section-title,
            #tba-list header.section-title,
            .basic-section .sect-header,
            .detail-list header.section-title,
            .modal-header,
            .private-tabs header,
            .comment_toolkit {
                background-color: ${palette[800]} !important;
            }

            ${theme === 'light' ? `
            /* Hako keeps dark comment bubbles even in light mode — force light surfaces.
               Extra specificity is needed to beat the site's .dark\\:bg-* utilities. */
            html body .ln-comment-item,
            html body .ln-comment-item .ln-comment-content,
            html body .ln-comment-content,
            html body .comment-item,
            html body .comment-item-at-index {
                background-color: ${palette[800]} !important;
                color: ${textColor} !important;
            }

            html body .ln-comment-item .ln-comment-content.long-text,
            html body .ln-comment-item .ln-comment-content a,
            html body .ln-comment-item .ln-comment-content .ln-comment-user_name a {
                color: ${textColor} !important;
            }
            ` : ''}

            /* Site alternating rows use bg-gray-100. palette[100] is a LIGHT tone
               in dark mode, which left white text on light strips ("flashy").
               Keep these surfaces on the same side as the rest of the theme. */
            .bg-gray-100 {
                background-color: ${theme === 'light' ? palette[900] : palette[800]} !important;
                color: ${textColor} !important;
            }

            #footer {
                background-color: ${palette[800]} !important;
            }

            :is(.dark .dark\\:\\!bg-zinc-800) {
                background-color: ${palette[800]} !important;
            }

            .noti-item.untouch {
                background-color: ${palette[700]} !important;
            }

            .noti-item {
                background-color: ${theme === 'light' ? palette[900] : palette[800]} !important;
                color: ${textColor} !important;
                border-color: ${palette[700]} !important;
            }

            .noti-item:hover {
                background-color: ${palette[800]} !important;
            }

            #noti-icon.active .icon-wrapper {
                background-color: ${palette[900]} !important;
            }

            :is(.dark .dark\\:hover\\:\\!bg-zinc-700:hover) {
                background-color: ${palette[700]} !important;
            }

            ul.list-chapters li:hover {
                background-color: ${palette[700]} !important;
            }

            ul.list-chapters li:nth-child(2n) {
                background-color: ${palette[800]} !important;
            }

            .navbar-menu.at-mobile li {
                border-bottom-color: ${palette[700]} !important;
            }

            .nav-submenu {
                background-color: ${palette[800]} !important;
                border-bottom-color: ${palette[700]} !important;
            }

            #noti-icon.active,
            .nav-user_icon.active {
                background-color: ${palette[800]} !important;
            }

            .summary-more.more-state:hover,
            .mobile-more:hover,
            .summary-more.less-state .see_more:hover,
            [class="sub-index-style js-tongtien"] [class="select-wrapper"] {
                color: ${palette[500]} !important;
            }

            .licensed-list-page #search-by-month {
                border-left: 4px solid ${palette[500]} !important;
                border-left-color: ${palette[500]};
            }

            [type="checkbox"], [type="radio"] {
                color: ${palette[500]} !important;
            }

            .expand, .mobile-more, .summary-more.more-state {
                background: linear-gradient(180deg, ${theme === 'light' ? 'rgba(255,255,255,0)' : 'rgba(31,31,31,0)'} 1%, ${palette[800]} 75%, ${palette[800]}) !important;
                filter: progid:DXImageTransform.Microsoft.gradient(startColorstr="${theme === 'light' ? '#00ffffff' : '#001f1f1f'}",endColorstr="${palette[900]}",GradientType=0) !important;
            }

            .ln-comment-group:nth-child(odd) .expand {
                background: linear-gradient(180deg, ${theme === 'light' ? 'rgba(248,249,250,0)' : 'rgba(42,42,42,0)'} 1%, ${palette[800]} 75%, ${palette[800]}) !important;
                filter: progid:DXImageTransform.Microsoft.gradient(startColorstr="${theme === 'light' ? '#00f8f9fa' : '#002a2a2a'}",endColorstr="${palette[800]}",GradientType=0) !important;
            }

            .visible-toolkit .visible-toolkit-item.do-like.liked {
                border-bottom-color: ${palette[500]} !important;
                color: ${palette[500]} !important;
                font-weight: 700 !important;
            }
        `;

        // Add page-specific CSS
        let pageSpecificCSS = '';

        if (pageType === 'info-truyen') {
            pageSpecificCSS = `
                .feature-section .series-type:before {
                    border-top-color: ${palette[500]} !important;
                }

                .series-type,
                .series-owner.group-mem,
                .series-users .series-owner.group-admin,
                .series-users .series-owner.group-mod {
                    background-color: ${palette[500]} !important;
                }

                .rd_sidebar-header,
                .rd_sidebar-name small,
                .rd_sidebar-name h5 {
                    background-color: ${palette[900]} !important;
                }

                .rd_sidebar main {
                    background-color: ${palette[800]} !important;
                }

                .black-click {
                    background-color: ${palette[900]} !important;
                }

                .rd_sidebar #chap_list li.current,
                .rd_sidebar #chap_list li a:hover {
                    background-color: ${palette[600]} !important;
                }

                [href*="/the-loai/"]:hover {
                    background-color: ${palette[300]} !important;
                    border: 1px solid ${palette[600]} !important;
                    color: ${palette[800]} !important;
                }

                .section-content [class="filter-type_item"] a:hover {
                    background-color: ${palette[300]} !important;
                    border: 1px solid ${palette[600]} !important;
                    color: ${palette[800]} !important;
                }
            `;
        } else if (pageType === 'profile') {
            pageSpecificCSS = `
                .profile-nav {
                    background-color: ${palette[800]} !important;
                }

                .profile-showcase header span.number {
                    background-color: ${palette[800]} !important;
                    color: ${textColor} !important;
                }

                .profile-showcase header, ol.list-volume li {
                    border-bottom-color: ${palette[800]} !important;
                }
            `;
        } else {
            // General pages CSS
            pageSpecificCSS = `
                .bottom-part.at-index {
                    background-color: ${palette[1000]} !important;
                    border-bottom: 1px solid ${palette[800]} !important;
                    border-top: 1px solid ${palette[800]} !important;
                }

                .navbar-search .search-input {
                    background-color: ${palette[900]} !important;
                }

                table.listext-table tr:nth-child(2n+1) {
                    background-color: ${palette[700]} !important;
                }

                table.listext-table {
                    background-color: ${palette[800]} !important;
                }

                table.broad-table tr th, table.broad-table tr:nth-child(2n+1) {
                    background-color: ${palette[700]} !important;
                }

                table.broad-table tr:hover {
                    background-color: ${palette[600]} !important;
                }

                .ln-list-option li {
                    background-color: ${palette[700]} !important;
                }

                .ln-list-option li:hover {
                    background-color: ${palette[600]} !important;
                }

                .action-link:hover {
                    color: ${palette[500]} !important;
                    text-decoration: underline !important;
                }

                .user-private-tabs li.current {
                    border-left-color: ${palette[500]} !important;
                    color: ${palette[500]} !important;
                }

                table.listext-table .update-status.no-chapters {
                    background-color: ${palette[500]} !important;
                    border-color: ${palette[700]} !important;
                    font-weight: 400 !important;
                }

                .daily-recent_views .top-tab_title.title-active {
                    background-color: ${palette[600]} !important;
                }

                .sts-bold {
                    background-color: ${palette[600]} !important;
                }

                .filters-wrapper {
                    background-color: ${palette[900]} !important;
                }

                [type="date"], [type="email"], [type="number"], [type="password"], [type="tel"], [type="text"], select, select.form-control {
                    background-color: ${palette[700]} !important;
                    border-color: ${palette[600]} !important;
                    color: ${textColor} !important;
                }

                .sub-index-style .section-title {
                    background-color: ${palette[700]} !important;
                    border: none !important;
                    color: ${textColor} !important;
                }

                .browse-alphabet .current {
                    background-color: ${palette[400]} !important;
                    color: ${textColor} !important;
                }

                .hover\\:bg-green-700:hover {
                    background-color: ${palette[600]} !important;
                }

                .pagination_wrap .current {
                    background-color: ${palette[600]} !important;
                    color: ${textColor} !important;
                }

                .paging_item {
                    color: ${palette[400]} !important;
                }

                .button-green {
                    background-color: ${palette[400]} !important;
                    border-color: ${palette[600]} !important;
                    color: ${textColor} !important;
                }

                .button-green:hover {
                    background-color: ${textColor} !important;
                    border-color: ${palette[600]} !important;
                    color: ${palette[400]} !important;
                }

                .button.to-contact.button-green:hover {
                    background-color: ${textColor} !important;
                    color: ${palette[400]} !important;
                    border-color: ${palette[400]} !important;
                }

                .bg-blue-600 {
                    background-color: ${palette[500]} !important;
                }

                :is(.dark .dark\\:bg-gray-700) {
                    background-color: ${palette[700]} !important;
                }

                ul.bookmarks_list li:nth-of-type(2n+1) {
                    background-color: ${palette[700]} !important;
                }

                .page-title .page-name_wrapper .page-name i {
                    color: ${palette[400]} !important;
                }

                .browse-section .pagination-footer, .has-pagination .pagination-footer {
                    background-color: ${palette[1000]} !important;
                }

                body:not(.mce-content-body) {
                    background-color: ${theme === 'light' ? palette[800] : palette[900]} !important;
                    color: ${palette[100]} !important;
                }

                ${theme === 'light' ? `
                /* Hako marks chapter text with Tailwind text-white utilities;
                   inherited body color loses to those, so override directly. */
                html body #chapter-content,
                html body #chapter-content *,
                html body .text-white,
                html body .text-slate-100,
                html body .text-slate-200 {
                    color: ${textColor} !important;
                }
                ` : ''}

                table.listext-table tr th {
                    background-color: ${palette[700]} !important;
                    color: ${palette[300]} !important;
                }

                .user-private-tabs li:hover {
                    background-color: ${palette[700]} !important;
                }

                table.listext-table tr:hover {
                    background-color: ${palette[600]} !important;
                }

                .action-link {
                    color: ${palette[500]} !important;
                }
            `;
        }

        return baseCSS + pageSpecificCSS;
    }

    // Setup event listeners for real-time color changes
    function setupEventListeners(pageType) {
        if (window.__colorsLoaderEventsSetup) return;
        window.__colorsLoaderEventsSetup = true;
        debugLog('Setting up event listeners for color changes');

        // Theme change (site light/dark toggle) — drop styles injected for the
        // previous theme, otherwise the old !important rules keep winning.
        (window.top || window).document.addEventListener('hmtThemeChanged', function(event) {
            const newTheme = event.detail && event.detail.theme ? event.detail.theme : detectTheme();
            debugLog('Received theme change event:', newTheme);

            document.querySelectorAll('style[data-hmt-theme-style]').forEach(style => style.remove());

            if (shouldDisableColorsOnReadingPage()) return;
            setTimeout(() => applyColorsForPage(detectPageType(), newTheme), 50);
        });

        // Color change events
        (window.top || window).document.addEventListener('hmtColorChanged', function(event) {
            debugLog('Received color change event:', event.detail);

            const currentTheme = detectTheme();
            const currentPageType = detectPageType();

            // Check if colors should be disabled
            if (shouldDisableColorsOnReadingPage()) {
                debugLog('Colors disabled on reading page');
                return;
            }

            // Only apply if not a preview and appropriate for current page
            if (!event.detail.isPreview && currentPageType === pageType) {
                setTimeout(() => {
                    applyColorsForPage(currentPageType, currentTheme);
                }, 100);
            } else if (event.detail.isPreview) {
                const previewColor = event.detail.color;
                if (previewColor && isValidColor(previewColor)) {
                    const monetPalette = MonetAPI.generateMonetPalette(previewColor);
                    const isLightColor = MonetAPI.isColorLight(previewColor);
                    applyMonetColorScheme(monetPalette, isLightColor, currentTheme, currentPageType);
                }
            }
        });

        // Info page specific events
        if (pageType === 'info-truyen') {
            (window.top || window).document.addEventListener('hmtInfoPageDefaultColorChanged', function(event) {
                debugLog('Received info page default color change event');
                const currentTheme = detectTheme();
                if (shouldDisableColorsOnReadingPage()) return;

                const infoPageColorMode = window.HMTConfig && window.HMTConfig.getInfoPageColorMode ?
                    window.HMTConfig.getInfoPageColorMode() : 'thumbnail';

                if (infoPageColorMode === 'default') {
                    setTimeout(() => applyInfoTruyenPageColors(currentTheme), 100);
                }
            });

            (window.top || window).document.addEventListener('hmtInfoPageColorModeChanged', function(event) {
                debugLog('Received info page color mode change event:', event.detail);
                const currentTheme = detectTheme();
                if (shouldDisableColorsOnReadingPage()) return;

                setTimeout(() => applyInfoTruyenPageColors(currentTheme), 100);
            });
        }

        // Profile page specific events
        if (pageType === 'profile') {
            (window.top || window).document.addEventListener('hmtProfileColorModeChanged', function(event) {
                debugLog('Received profile color mode change event:', event.detail);
                const currentTheme = detectTheme();

                setTimeout(() => applyProfilePageColors(currentTheme), 100);
            });
        }

        // Avatar extraction change
        (window.top || window).document.addEventListener('hmtExtractAvatarColorChanged', function(event) {
            debugLog('Received avatar extraction change event:', event.detail);
            const currentTheme = detectTheme();
            const currentPageType = detectPageType();

            if (shouldDisableColorsOnReadingPage()) return;

            if (currentPageType === 'general') {
                setTimeout(() => applyGeneralPageColors(currentTheme), 100);
            }
        });

        // Disable colors change
        (window.top || window).document.addEventListener('hmtDisableColorsChanged', function(event) {
            debugLog('Received disable colors change event:', event.detail);
            const isDisabled = event.detail.disabled;

            if (isReadingPage()) {
                if (isDisabled) {
                    // Remove overlay
                    const targetElement = document.querySelector('.set-input.clear.justify-center');
                    if (targetElement) {
                        const overlay = targetElement.querySelector('.hmt-block-overlay');
                        if (overlay) {
                            overlay.remove();
                            targetElement.style.pointerEvents = 'auto';
                            debugLog('Removed overlay due to disable colors');
                        }
                    }
                } else {
                    // Re-apply colors and add overlay
                    const currentTheme = detectTheme();
                    const currentPageType = detectPageType();
                    applyColorsForPage(currentPageType, currentTheme);
                }
            }
        });

        // Mode change (thumbnail vs default)
        (window.top || window).document.addEventListener('hmtModeChanged', function(event) {
            debugLog('Received mode change event:', event.detail);
            const currentTheme = detectTheme();

            if (isReadingPage() && shouldDisableColorsOnReadingPage()) {
                return;
            }

            const newMode = event.detail.mode;
            if (newMode === 'thumbnail') {
                if (isReadingPage()) {
                    applyReadingPageThumbnailColor(currentTheme, 'general');
                } else {
                    applyThumbnailColorScheme(currentTheme, 'general');
                }
            } else {
                applyConfigColorScheme(currentTheme, 'general');
            }
        });
    }

    // Setup avatar change detection
    function setupAvatarChangeDetection(pageType) {
        let avatarSelector;
        if (pageType === 'profile') {
            avatarSelector = '.profile-ava img';
        } else {
            avatarSelector = '.nav-user_avatar img';
        }

        const avatarImg = document.querySelector(avatarSelector);
        if (!avatarImg) {
            debugLog('No avatar element found for change detection');
            return;
        }

        debugLog('Setting up avatar change detection for', pageType);

        // Clear existing observer
        if (window.__avatarObserver) {
            window.__avatarObserver.disconnect();
        }

        let currentAvatarUrl = avatarImg.src || avatarImg.getAttribute('data-src');

        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'attributes' && mutation.attributeName === 'src') {
                    const newUrl = avatarImg.src || avatarImg.getAttribute('data-src');

                    if (newUrl && newUrl !== currentAvatarUrl) {
                        debugLog('Avatar changed:', newUrl);

                        const extractFromAvatar = window.HMTConfig && window.HMTConfig.getExtractColorFromAvatar ?
                            window.HMTConfig.getExtractColorFromAvatar() : false;

                        if (extractFromAvatar) {
                            debugLog('Auto-updating colors from new avatar');
                            setTimeout(() => {
                                const currentTheme = detectTheme();
                                applyAvatarColorScheme(currentTheme, pageType);
                            }, 1500);
                        }

                        currentAvatarUrl = newUrl;
                    }
                }
            });
        });

        observer.observe(avatarImg, {
            attributes: true,
            attributeFilter: ['src', 'data-src']
        });

        window.__avatarObserver = observer;
        debugLog('Avatar change detection setup complete');
    }

    // Integrated CORS handling for images
    function setupImageCorsHandling() {
        if (window.__imageCorsSetup) return;

        debugLog('Setting up integrated CORS handling for images');

        // Patch Image constructor
        const originalImage = window.Image;
        window.Image = function(width, height) {
            const img = new originalImage(width, height);
            // Patch the src setter
            const originalSrcDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
            if (originalSrcDescriptor && originalSrcDescriptor.set) {
                Object.defineProperty(img, 'src', {
                    set: function(value) {
                        if (isTargetDomain(value)) {
                            this.crossOrigin = 'anonymous';
                            debugLog('Set crossOrigin for image:', value);
                        }
                        return originalSrcDescriptor.set.call(this, value);
                    },
                    get: originalSrcDescriptor.get,
                    configurable: true,
                    enumerable: true
                });
            }
            return img;
        };

        // Copy static properties
        Object.keys(originalImage).forEach(key => {
            window.Image[key] = originalImage[key];
        });

        // Also patch existing Image prototype for direct property access
        const protoDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
        if (protoDescriptor && protoDescriptor.set) {
            const originalSet = protoDescriptor.set;
            Object.defineProperty(HTMLImageElement.prototype, 'src', {
                set: function(value) {
                    if (isTargetDomain(value)) {
                        this.crossOrigin = 'anonymous';
                        debugLog('Set crossOrigin for existing image:', value);
                    }
                    return originalSet.call(this, value);
                },
                get: protoDescriptor.get,
                configurable: true,
                enumerable: true
            });
        }

        window.__imageCorsSetup = true;
        debugLog('Integrated CORS handling for images is ready');
    }

    // Add overlay for reading pages
    function addOverlay() {
        const targetElement = document.querySelector('.set-input.clear.justify-center');
        if (targetElement) {
            // Remove existing overlay
            const existingOverlay = targetElement.querySelector('.hmt-block-overlay');
            if (existingOverlay) {
                existingOverlay.remove();
            }

            // Create new overlay
            const overlay = document.createElement('div');
            overlay.className = 'hmt-block-overlay';
            overlay.style.cssText = `
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.5);
                pointer-events: auto;
                z-index: 1000;
            `;

            overlay.innerHTML = '<div style="color: white; font-size: 14px; text-align: center; padding: 20px; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);">Tắt màu trên trang đọc truyện</div>';

            overlay.addEventListener('click', function(e) {
                e.stopPropagation();
                e.preventDefault();
                return false;
            }, true);

            targetElement.style.pointerEvents = 'none';

            if (getComputedStyle(targetElement).position === 'static') {
                targetElement.style.position = 'relative';
            }

            targetElement.appendChild(overlay);
            debugLog('Added overlay for reading page');
        }
    }

    // Image color analysis functions
    function analyzeImageColorTraditionalAccent(imageUrl) {
        return new Promise((resolve, reject) => {
            if (isTargetDomain(imageUrl)) {
                setupImageCorsHandling();
            }

            const img = new Image();

            if (isTargetDomain(imageUrl)) {
                img.crossOrigin = 'anonymous';
                debugLog('Set crossOrigin for analysis image');
            }

            img.onload = function() {
                debugLog('Analysis image loaded, dimensions:', img.width, 'x', img.height);
                try {
                    const dominantColor = getTraditionalAccentColorFromImage(img);
                    resolve(dominantColor);
                } catch (error) {
                    reject('Error analyzing image: ' + error);
                }
            };

            img.onerror = function(error) {
                debugLog('Image load error for analysis:', imageUrl, error);

                if (isTargetDomain(imageUrl)) {
                    debugLog('Trying GM_xmlhttpRequest fallback');
                    loadImageWithXHR(imageUrl)
                        .then(img => {
                            try {
                                const dominantColor = getTraditionalAccentColorFromImage(img);
                                resolve(dominantColor);
                            } catch (error) {
                                reject('Error analyzing image from GM_xmlhttpRequest: ' + error);
                            }
                        })
                        .catch(xhrError => {
                            debugLog('GM_xmlhttpRequest also failed:', xhrError);
                            reject('Cannot load image for analysis');
                        });
                } else {
                    reject('Cannot load image');
                }
            };

            img.src = imageUrl;
        });
    }

    function loadImageWithXHR(imageUrl) {
        return new Promise((resolve, reject) => {
            debugLog('Loading image with GM_xmlhttpRequest:', imageUrl);
            GM_xmlhttpRequest({
                method: 'GET',
                url: imageUrl,
                responseType: 'blob',
                onload: function(response) {
                    if (response.status === 200) {
                        const blob = response.response;
                        const img = new Image();
                        img.onload = () => resolve(img);
                        img.onerror = () => reject('Cannot create image from blob');
                        img.src = URL.createObjectURL(blob);
                    } else {
                        reject('GM_xmlhttpRequest failed with status: ' + response.status);
                    }
                },
                onerror: function(error) {
                    reject('GM_xmlhttpRequest network error: ' + error);
                }
            });
        });
    }

    function getTraditionalAccentColorFromImage(img) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        const width = 200;
        const height = 200;
        canvas.width = width;
        canvas.height = height;

        ctx.drawImage(img, 0, 0, width, height);

        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;

        debugLog('Analyzing image for accent color, pixel count:', data.length / 4);

        const colorCount = {};
        let maxCount = 0;
        let dominantColor = '#063c30';

        const traditionalAccentRanges = [
            {min: [120, 0, 0], max: [255, 100, 100], weight: 1.8}, // Red
            {min: [200, 80, 0], max: [255, 165, 50], weight: 1.7}, // Orange
            {min: [180, 150, 0], max: [240, 220, 100], weight: 1.5}, // Yellow
            {min: [0, 100, 0], max: [100, 255, 100], weight: 1.6}, // Green
            {min: [0, 0, 120], max: [100, 100, 255], weight: 1.8}, // Blue
            {min: [100, 0, 100], max: [200, 100, 200], weight: 1.7}, // Purple
            {min: [200, 100, 150], max: [255, 180, 200], weight: 1.6} // Pink
        ];

        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const a = data[i + 3];

            if (a < 128) continue;

            const brightness = (r + g + b) / 3;
            if (brightness > 240 || brightness < 15) continue;

            const maxChannel = Math.max(r, g, b);
            const minChannel = Math.min(r, g, b);
            const saturation = maxChannel - minChannel;

            if (saturation < 30) continue;

            const roundedR = Math.round(r / 8) * 8;
            const roundedG = Math.round(g / 8) * 8;
            const roundedB = Math.round(b / 8) * 8;

            const colorGroup = `${roundedR},${roundedG},${roundedB}`;

            let weight = 1.0;
            for (const accentRange of traditionalAccentRanges) {
                if (roundedR >= accentRange.min[0] && roundedR <= accentRange.max[0] &&
                    roundedG >= accentRange.min[1] && roundedG <= accentRange.max[1] &&
                    roundedB >= accentRange.min[2] && roundedB <= accentRange.max[2]) {
                    weight = accentRange.weight;
                    break;
                }
            }

            const normalizedSaturation = saturation / 255;
            weight *= (0.5 + normalizedSaturation * 0.5);

            const weightedCount = Math.round(weight);

            if (colorCount[colorGroup]) {
                colorCount[colorGroup] += weightedCount;
            } else {
                colorCount[colorGroup] = weightedCount;
            }

            if (colorCount[colorGroup] > maxCount) {
                maxCount = colorCount[colorGroup];
                dominantColor = MonetAPI.rgbToHex(roundedR, roundedG, roundedB);
            }
        }

        if (maxCount === 0) {
            debugLog('No accent color found, using fallback');
            dominantColor = getMostSaturatedColor(img);
        }

        debugLog('Selected accent color:', dominantColor);
        return dominantColor;
    }

    function getMostSaturatedColor(img) {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const width = 100;
        const height = 100;
        canvas.width = width;
        canvas.height = height;

        ctx.drawImage(img, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;

        let maxSaturation = 0;
        let mostSaturatedColor = '#063c30';

        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const a = data[i + 3];

            if (a < 128) continue;

            const maxChannel = Math.max(r, g, b);
            const minChannel = Math.min(r, g, b);
            const saturation = maxChannel - minChannel;

            const brightness = (r + g + b) / 3;
            if (brightness > 240 || brightness < 15) continue;

            if (saturation > maxSaturation) {
                maxSaturation = saturation;
                mostSaturatedColor = MonetAPI.rgbToHex(r, g, b);
            }
        }

        return mostSaturatedColor;
    }

    function isValidColor(color) {
        return MonetAPI.isValidColor(color);
    }

    // Initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initColorsLoader);
    } else {
        initColorsLoader();
    }

    // Export module functions
    window.HMTColorsLoader = {
        init: initColorsLoader,
        detectPageType: detectPageType,
        detectTheme: detectTheme,
        applyColorsForPage: applyColorsForPage,
        analyzeImageColorTraditionalAccent: analyzeImageColorTraditionalAccent,
        boostColorVibrance: boostColorVibrance
    };

    debugLog('Colors Loader module loaded and ready');

})();