/**
 * THE CHAMBER · Privé (v2.8 · Slim Always-On Touch Edition)
 * SillyTavern 1.19.1 Staging UI Extension (Android Chrome Portrait)
 */

const CHAMBER_CLASS = 'the-chamber-active';
const VAULT_OPEN_CLASS = 'chamber-vault-open';
const DRAWER_OPEN_CLASS = 'chamber-drawer-open';
const API_OPEN_CLASS = 'chamber-api-open';
const GENERATING_CLASS = 'chamber-generating';
const KBD_OPEN_CLASS = 'chamber-kbd-open';
const BUCKLEY_CLASS = 'chamber-theme-buckley';
const BULK_MODE_CLASS = 'chamber-bulk-mode';
const WAND_SHOW_CLASS = 'chamber-show-wand';

const CHAMBER_PLACEHOLDER = '私语，或越界……';
const DISCONNECTED_RE = /未连接|not connected|no connection|disconnected|no api/i;
const THEME_STORAGE_KEY = 'the_chamber_theme_mode';
const WAND_STORAGE_KEY = 'the_chamber_show_wand';

let isInitialized = false;
let formatterHookRegistered = false;
let baselineHeight = window.visualViewport?.height || window.innerHeight;
let greetingRafId = 0;
let vaultSyncRafId = 0;
let toolbarSyncRafId = 0;
let viewportRafId = 0;
let holderObserver = null;
let headObserver = null;
let cachedRealFav = null;

function getCtx() {
    return window.SillyTavern?.getContext?.() ?? null;
}

function setRootAndBodyClass(className, force) {
    document.body.classList.toggle(className, force);
    document.documentElement.classList.toggle(className, force);
}

function applyThemeMode(mode) {
    const isBuckley = mode === 'buckley';
    setRootAndBodyClass(BUCKLEY_CLASS, isBuckley);
    try {
        localStorage.setItem(THEME_STORAGE_KEY, isBuckley ? 'buckley' : 'noir');
    } catch {
        /* ignore */
    }
    const btn = document.getElementById('chamber-theme-toggle');
    if (btn) {
        btn.classList.toggle('openIcon', isBuckley);
        btn.setAttribute('aria-pressed', String(isBuckley));
    }
}

function getShowWandPref() {
    const extVal = getCtx()?.extensionSettings?.the_chamber?.showWand;
    if (typeof extVal === 'boolean') return extVal;
    try {
        return localStorage.getItem(WAND_STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

function applyShowWand(show, persist = true) {
    const enabled = Boolean(show);
    document.body.classList.toggle(WAND_SHOW_CLASS, enabled);
    const checkbox = document.getElementById('chamber-show-wand-toggle');
    if (checkbox instanceof HTMLInputElement && checkbox.checked !== enabled) {
        checkbox.checked = enabled;
    }
    if (!persist) return;
    try {
        localStorage.setItem(WAND_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
        /* ignore */
    }
    const ctx = getCtx();
    if (ctx?.extensionSettings) {
        ctx.extensionSettings.the_chamber = ctx.extensionSettings.the_chamber || {};
        ctx.extensionSettings.the_chamber.showWand = enabled;
        ctx.saveSettingsDebounced?.();
    }
}

function ensureExtensionSettings() {
    const container =
        document.getElementById('extensions_settings') ||
        document.getElementById('extensions_settings2');
    if (!container || document.getElementById('chamber-ext-settings')) return;

    const wrap = document.createElement('div');
    wrap.id = 'chamber-ext-settings';
    wrap.className = 'chamber-ext-settings';
    wrap.innerHTML = `
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>THE CHAMBER · Privé</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <label class="checkbox_label" for="chamber-show-wand-toggle">
                    <input id="chamber-show-wand-toggle" type="checkbox" />
                    <span>显示底部魔法棒菜单</span>
                </label>
            </div>
        </div>
    `;
    container.appendChild(wrap);

    const checkbox = wrap.querySelector('#chamber-show-wand-toggle');
    if (checkbox instanceof HTMLInputElement) {
        checkbox.checked = getShowWandPref();
        checkbox.addEventListener('change', () => applyShowWand(checkbox.checked));
    }
}

function syncHiddenVaultDrawers() {
    if (!document.body.classList.contains(VAULT_OPEN_CLASS)) return;
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;

    const drawers = Array.from(holder.querySelectorAll(':scope > .drawer:not(.chamber-vault-item)'));
    for (const drawer of drawers) {
        drawer.classList.remove('chamber-plugin-hidden');
    }

    const hideFlags = drawers.map((drawer) => {
        const toggle = drawer.querySelector(':scope > .drawer-toggle');
        const icon = toggle?.querySelector('.drawer-icon');
        return (
            drawer.hidden ||
            toggle?.hidden ||
            icon?.hidden ||
            getComputedStyle(drawer).display === 'none' ||
            (toggle && getComputedStyle(toggle).display === 'none') ||
            (icon && getComputedStyle(icon).display === 'none')
        );
    });

    drawers.forEach((drawer, i) => {
        if (hideFlags[i]) drawer.classList.add('chamber-plugin-hidden');
    });

    holderObserver?.takeRecords();
}

function scheduleSyncHiddenVaultDrawers() {
    if (vaultSyncRafId || !document.body.classList.contains(VAULT_OPEN_CLASS)) return;
    vaultSyncRafId = requestAnimationFrame(() => {
        vaultSyncRafId = 0;
        syncHiddenVaultDrawers();
    });
}

function setHeadStyleObserver(active) {
    if (!active) {
        headObserver?.disconnect();
        return;
    }
    if (!headObserver) {
        headObserver = new MutationObserver((mutations) => {
            if (!document.body.classList.contains(VAULT_OPEN_CLASS)) return;
            for (const m of mutations) {
                const el = m.target instanceof Element ? m.target : m.target.parentElement;
                if (el?.tagName === 'STYLE' || el?.tagName === 'LINK') {
                    scheduleSyncHiddenVaultDrawers();
                    return;
                }
                for (const n of m.addedNodes) {
                    if (n instanceof Element && (n.tagName === 'STYLE' || n.tagName === 'LINK')) {
                        scheduleSyncHiddenVaultDrawers();
                        return;
                    }
                }
                for (const n of m.removedNodes) {
                    if (n instanceof Element && (n.tagName === 'STYLE' || n.tagName === 'LINK')) {
                        scheduleSyncHiddenVaultDrawers();
                        return;
                    }
                }
            }
        });
    }
    headObserver.observe(document.head, {
        childList: true,
        subtree: true,
        characterData: true,
    });
}

function ensureVaultThemeToggle() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;

    let wrap = document.getElementById('chamber-vault-theme-item');
    if (wrap) {
        if (holder.lastElementChild !== wrap) holder.appendChild(wrap);
        return;
    }

    wrap = document.createElement('div');
    wrap.id = 'chamber-vault-theme-item';
    wrap.className = 'drawer chamber-vault-item';
    wrap.innerHTML = `
        <div class="chamber-vault-toggle-box">
            <div id="chamber-theme-toggle" class="drawer-icon interactable" role="button" aria-pressed="false">
                <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="9" cy="9" r="5.5"/>
                    <path d="M9 3.5V14.5"/>
                    <path d="M9 4.2A4.8 4.8 0 0 1 9 13.8Z" fill="currentColor" fill-opacity="0.28" stroke="none"/>
                </svg>
            </div>
        </div>
    `;

    holder.appendChild(wrap);
    wrap.querySelector('#chamber-theme-toggle')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        applyThemeMode(document.body.classList.contains(BUCKLEY_CLASS) ? 'noir' : 'buckley');
    });
}

function triggerDrawerToggle(drawerEl) {
    if (!drawerEl) return;
    const target = drawerEl.querySelector('.drawer-icon') || drawerEl.querySelector('.drawer-toggle');
    if (target instanceof HTMLElement) target.click();
}

function isApiDrawerCurrentlyOpen() {
    return (
        document.body.classList.contains(API_OPEN_CLASS) ||
        Boolean(document.getElementById('rm_api_block')?.classList.contains('openDrawer'))
    );
}

function syncDrawerState() {
    const apiBlock = document.getElementById('rm_api_block');
    const isApiOpen = Boolean(apiBlock?.classList.contains('openDrawer'));
    const hasOpenDrawer =
        isApiOpen ||
        Boolean(document.querySelector('#top-settings-holder > .drawer > .drawer-content.openDrawer'));

    document.body.classList.toggle(DRAWER_OPEN_CLASS, hasOpenDrawer);
    document.body.classList.toggle(API_OPEN_CLASS, isApiOpen);

    if (hasOpenDrawer) {
        document.body.classList.remove(VAULT_OPEN_CLASS);
        setHeadStyleObserver(false);
    }

    const toggleBtn = document.getElementById('chamber-vault-toggle');
    if (toggleBtn) {
        const active = document.body.classList.contains(VAULT_OPEN_CLASS) || (hasOpenDrawer && !isApiOpen);
        toggleBtn.setAttribute('aria-expanded', String(active));
    }

    document.getElementById('chamber-api-shortcut')?.setAttribute('aria-expanded', String(isApiOpen));

    if (document.getElementById('right-nav-panel')?.classList.contains('openDrawer')) {
        ensureArchiveChrome();
    }
}

function bindViewportEngine() {
    const root = document.documentElement;
    const chatEl = document.getElementById('chat');
    const textarea = document.getElementById('send_textarea');
    let lastVvh = -1;
    let lastVvo = -1;
    let lastKbdVisible = null;

    const isTextInputFocused = () => {
        const active = document.activeElement;
        return Boolean(
            active &&
            (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.isContentEditable),
        );
    };

    const syncViewport = () => {
        viewportRafId = 0;
        if (window.scrollX !== 0 || window.scrollY !== 0) {
            window.scrollTo(0, 0);
        }

        const vv = window.visualViewport;
        const vvh = Math.round(vv ? vv.height : window.innerHeight);
        const vvo = Math.round(vv ? vv.offsetTop : 0);

        if (vvh !== lastVvh) {
            lastVvh = vvh;
            root.style.setProperty('--ch-vvh', `${vvh}px`);
        }
        if (vvo !== lastVvo) {
            lastVvo = vvo;
            root.style.setProperty('--ch-vvo', `${vvo}px`);
        }

        const inputFocused = isTextInputFocused();
        if (vvh > baselineHeight || !inputFocused) {
            baselineHeight = vvh;
        }

        const kbdVisible = inputFocused && vvh < baselineHeight * 0.82;
        if (kbdVisible !== lastKbdVisible) {
            lastKbdVisible = kbdVisible;
            document.body.classList.toggle(KBD_OPEN_CLASS, kbdVisible);
        }

        if (kbdVisible && chatEl && chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 140) {
            chatEl.scrollTop = chatEl.scrollHeight;
        }
    };

    const scheduleSyncViewport = () => {
        if (!viewportRafId) viewportRafId = requestAnimationFrame(syncViewport);
    };

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', scheduleSyncViewport, { passive: true });
        window.visualViewport.addEventListener('scroll', scheduleSyncViewport, { passive: true });
    }
    window.addEventListener('resize', scheduleSyncViewport, { passive: true });
    window.screen?.orientation?.addEventListener?.('change', () => {
        setTimeout(() => {
            baselineHeight = window.visualViewport?.height || window.innerHeight;
            scheduleSyncViewport();
        }, 180);
    }, { passive: true });

    if (textarea) {
        textarea.addEventListener('focus', () => {
            setTimeout(scheduleSyncViewport, 120);
            setTimeout(scheduleSyncViewport, 300);
        }, { passive: true });
        textarea.addEventListener('blur', () => setTimeout(scheduleSyncViewport, 140), { passive: true });
    }

    syncViewport();
}

function closeVault() {
    const openPanels = new Set([
        ...document.querySelectorAll('#top-settings-holder > .drawer > .drawer-content.openDrawer'),
    ]);
    const apiBlock = document.getElementById('rm_api_block');
    if (apiBlock?.classList.contains('openDrawer')) {
        openPanels.add(apiBlock);
    }

    openPanels.forEach((panel) => {
        triggerDrawerToggle(panel.closest('.drawer'));
        if (panel.classList.contains('openDrawer')) {
            panel.classList.remove('openDrawer');
            panel.classList.add('closedDrawer');
        }
    });

    setHeadStyleObserver(false);
    document.body.classList.remove(VAULT_OPEN_CLASS, DRAWER_OPEN_CLASS, API_OPEN_CLASS);
    document.getElementById('chamber-vault-toggle')?.setAttribute('aria-expanded', 'false');
    document.getElementById('chamber-api-shortcut')?.setAttribute('aria-expanded', 'false');
}

function ensurePortraitModal() {
    let modal = document.getElementById('chamber-portrait-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'chamber-portrait-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Character Portrait Preview');
    modal.innerHTML = `
        <div class="chamber-preview-stage">
            <div class="chamber-preview-bar">
                <div id="chamber-preview-name"></div>
                <button id="chamber-preview-close" type="button" aria-label="退出预览">
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square">
                        <path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5"/>
                    </svg>
                </button>
            </div>
            <div class="chamber-preview-frame">
                <img id="chamber-preview-img" src="" alt="" />
            </div>
        </div>
    `;

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closePortraitPreview();
    });
    modal.querySelector('#chamber-preview-close')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closePortraitPreview();
    });

    document.body.appendChild(modal);
    return modal;
}

function openPortraitPreview() {
    const portraitEl = document.getElementById('chamber-portrait');
    const src = portraitEl?.getAttribute('src');
    if (!src || portraitEl.style.visibility === 'hidden') return;

    const modal = ensurePortraitModal();
    modal.querySelector('#chamber-preview-img')?.setAttribute('src', src);
    const nameEl = modal.querySelector('#chamber-preview-name');
    if (nameEl) {
        nameEl.textContent = document.getElementById('chamber-char-name')?.textContent || '';
    }
    modal.classList.add('is-open');
}

function closePortraitPreview() {
    document.getElementById('chamber-portrait-modal')?.classList.remove('is-open');
}

function bindGuardedHeaderButton(btn, isCurrentlyOpenFn, onOpenFn, onCloseFn) {
    if (!btn) return;
    let wasOpen = null;

    const captureLock = (e) => {
        e.stopPropagation();
        if (wasOpen === null) wasOpen = isCurrentlyOpenFn();
    };

    const resetLock = () => {
        wasOpen = null;
    };

    btn.addEventListener('touchstart', captureLock, { passive: true });
    btn.addEventListener('pointerdown', captureLock, { passive: true });
    btn.addEventListener('mousedown', captureLock, { passive: true });
    btn.addEventListener('touchcancel', resetLock, { passive: true });
    btn.addEventListener('pointercancel', resetLock, { passive: true });
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const openState = wasOpen !== null ? wasOpen : isCurrentlyOpenFn();
        wasOpen = null;
        if (openState) {
            onCloseFn();
        } else {
            onOpenFn();
        }
    });
}

function ensureChamberChrome() {
    const sheld = document.getElementById('sheld');
    if (!sheld) return false;

    if (!document.getElementById('chamber-vault-backdrop')) {
        const backdrop = document.createElement('div');
        backdrop.id = 'chamber-vault-backdrop';
        backdrop.addEventListener('click', closeVault);
        document.body.appendChild(backdrop);
    }

    if (!document.getElementById('chamber-header')) {
        const header = document.createElement('header');
        header.id = 'chamber-header';
        header.innerHTML = `
            <div class="chamber-id-left">
                <div class="chamber-slit-frame">
                    <img id="chamber-portrait" src="" alt="" />
                </div>
                <div class="chamber-id-meta">
                    <div id="chamber-char-name">THE CHAMBER</div>
                    <div id="chamber-char-sub">PRIVÉ · STANDBY</div>
                </div>
            </div>
            <div class="chamber-header-actions">
                <button id="chamber-api-shortcut" class="chamber-header-btn" type="button" aria-label="API Chamber" aria-expanded="false">
                    <svg viewBox="0 0 18 18" fill="none">
                        <path d="M9 2.2L13.2 6.4L9 10.6L4.8 6.4L9 2.2Z" stroke="currentColor" stroke-width="1.25"/>
                        <path d="M9 7.4L13.2 11.6L9 15.8L4.8 11.6L9 7.4Z" stroke="currentColor" stroke-width="1.25"/>
                        <circle cx="9" cy="9" r="1.2" fill="#8C3348"/>
                    </svg>
                </button>
                <button id="chamber-vault-toggle" class="chamber-header-btn" type="button" aria-label="Toolbar Menu" aria-expanded="false">
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
                        <rect x="2" y="2" width="4.5" height="4.5" rx="0.5"/>
                        <rect x="9.5" y="2" width="4.5" height="4.5" rx="0.5"/>
                        <rect x="2" y="9.5" width="4.5" height="4.5" rx="0.5"/>
                        <rect x="9.5" y="9.5" width="4.5" height="4.5" rx="0.5"/>
                    </svg>
                </button>
            </div>
        `;
        sheld.prepend(header);

        header.querySelector('.chamber-id-left')?.addEventListener('click', () => {
            if (
                document.body.classList.contains(VAULT_OPEN_CLASS) ||
                document.body.classList.contains(DRAWER_OPEN_CLASS)
            ) {
                closeVault();
            }
        });

        header.querySelector('.chamber-slit-frame')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (
                document.body.classList.contains(VAULT_OPEN_CLASS) ||
                document.body.classList.contains(DRAWER_OPEN_CLASS)
            ) {
                closeVault();
                return;
            }
            openPortraitPreview();
        });

        bindGuardedHeaderButton(
            document.getElementById('chamber-api-shortcut'),
            isApiDrawerCurrentlyOpen,
            () => {
                triggerDrawerToggle(document.getElementById('rm_api_block')?.closest('.drawer'));
                requestAnimationFrame(syncDrawerState);
            },
            closeVault,
        );

        const toggleBtn = document.getElementById('chamber-vault-toggle');
        bindGuardedHeaderButton(
            toggleBtn,
            () =>
                document.body.classList.contains(VAULT_OPEN_CLASS) ||
                document.body.classList.contains(DRAWER_OPEN_CLASS),
            () => {
                document.body.classList.add(VAULT_OPEN_CLASS);
                toggleBtn?.setAttribute('aria-expanded', 'true');
                ensureVaultThemeToggle();
                syncHiddenVaultDrawers();
                setHeadStyleObserver(true);
            },
            closeVault,
        );
    }

    const holder = document.getElementById('top-settings-holder');
    if (holder && !holder.dataset.chamberObserved) {
        holder.dataset.chamberObserved = '1';

        holderObserver = new MutationObserver((mutations) => {
            let needDrawerState = false;
            let needVaultSync = false;

            for (const m of mutations) {
                const target = m.target;
                if (!(target instanceof Element)) continue;

                if (m.type === 'childList') {
                    if (target === holder || target.closest('.drawer-toggle')) {
                        needVaultSync = true;
                    }
                    continue;
                }

                if (target.classList.contains('drawer-content')) {
                    if (m.attributeName === 'class') needDrawerState = true;
                    continue;
                }

                if (target.closest('.drawer-content')) continue;

                if (
                    target.classList.contains('drawer') ||
                    target.classList.contains('drawer-toggle') ||
                    target.classList.contains('drawer-icon')
                ) {
                    needVaultSync = true;
                }
            }

            if (needDrawerState) syncDrawerState();
            if (needVaultSync && document.body.classList.contains(VAULT_OPEN_CLASS)) {
                scheduleSyncHiddenVaultDrawers();
            }
        });
        holderObserver.observe(holder, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden'],
        });
    }

    ensureVaultThemeToggle();
    return true;
}

function syncArchiveMasthead() {
    const panel = document.getElementById('right-nav-panel');
    const eyebrowEl = document.getElementById('chamber-archive-eyebrow');
    const titleEl = document.getElementById('chamber-archive-title');
    const switchBtn = document.getElementById('chamber-archive-switch');
    if (!panel || !eyebrowEl || !titleEl || !switchBtn) return;

    const detailEl = document.getElementById('rm_ch_create_block');
    const inDetail = Boolean(detailEl && getComputedStyle(detailEl).display !== 'none');
    panel.classList.toggle('chamber-in-detail', inDetail);

    const ctx = getCtx();
    const activeChar =
        ctx && ctx.characterId !== undefined && ctx.characters?.[ctx.characterId]
            ? ctx.characters[ctx.characterId].name
            : '';

    if (inDetail) {
        eyebrowEl.textContent = activeChar ? 'DOSSIER · ARCHIVE' : 'NEW EDITION';
        titleEl.textContent = document.getElementById('character_name_pole')?.value?.trim() || activeChar || 'NEW EDITION';
        switchBtn.dataset.mode = 'detail';
        switchBtn.textContent = '‹ 一览';
        switchBtn.disabled = false;
    } else {
        eyebrowEl.textContent = activeChar ? 'IN CHAMBER · ACTIVE' : 'TOM FORD PRIVÉ';
        titleEl.textContent = activeChar || 'THE ARCHIVE';
        switchBtn.dataset.mode = 'list';
        switchBtn.textContent = '档案 ›';
        switchBtn.disabled = !activeChar;
    }
}

function findOriginalFavFilter(extraDrawer, charBlock) {
    if (cachedRealFav?.isConnected) return cachedRealFav;
    const roots = [extraDrawer, document.getElementById('charListFixedTop'), charBlock].filter(Boolean);
    for (const root of roots) {
        const idHit = root.querySelector('#rm_button_favorites, #favorites_only, [data-filter="fav"], .favorites_only');
        if (idHit && idHit.id !== 'chamber-fav-proxy-btn') {
            cachedRealFav = idHit;
            return cachedRealFav;
        }
        const starHit = Array.from(
            root.querySelectorAll('.tag, .bogus_folder_select, button, .menu_button, [role="button"], span[data-tag], div[data-tag]'),
        ).find(
            (el) =>
                el.id !== 'chamber-fav-proxy-btn' &&
                el.id !== 'favorite_button' &&
                !el.closest('#chamber-archive-toolbar, #rm_print_characters_block, #rm_ch_create_block') &&
                (el.querySelector('.fa-star') ||
                    /Favorite/i.test(el.getAttribute('data-i18n') || '') ||
                    /Favorites?|收藏|最愛|お気に入り/i.test(el.getAttribute('title') || '') ||
                    /^(?:★\s*)?(?:Favorites?|收藏|最愛|Favs?)$/i.test((el.textContent || '').trim())),
        );
        if (starHit) {
            cachedRealFav = starHit;
            return cachedRealFav;
        }
    }
    cachedRealFav = null;
    return null;
}

function syncArchiveToolbarStates() {
    toolbarSyncRafId = 0;
    const charBlock = document.getElementById('rm_characters_block');
    const extraDrawer = document.getElementById('chamber-archive-drawer-extra');
    const favProxyBtn = document.getElementById('chamber-fav-proxy-btn');
    if (!charBlock || !favProxyBtn) return;

    const realFav = findOriginalFavFilter(extraDrawer, charBlock);
    if (realFav) {
        realFav.classList.add('chamber-fav-original-hidden');
        const favOn =
            realFav.classList.contains('selected') ||
            realFav.classList.contains('active') ||
            realFav.classList.contains('fav_on') ||
            realFav.classList.contains('toggleEnabled') ||
            realFav.getAttribute('aria-pressed') === 'true' ||
            realFav.dataset.selected === 'true';
        favProxyBtn.classList.toggle('chamber-tb-active', favOn);
    }

    const bulkBtn = document.querySelector('#chamber-archive-extra-btns .chamber-tb-bulk');
    const bulkOn =
        Boolean(bulkBtn && (bulkBtn.classList.contains('active') || bulkBtn.classList.contains('toggleEnabled'))) ||
        document.body.classList.contains('bulk_edit') ||
        Boolean(document.querySelector('#rm_print_characters_block .bulk_select_checkbox, #rm_print_characters_block input[type="checkbox"]'));

    bulkBtn?.classList.toggle('chamber-tb-active', bulkOn);
    document.body.classList.toggle(BULK_MODE_CLASS, bulkOn);
}

function scheduleArchiveToolbarSync() {
    if (!toolbarSyncRafId) {
        toolbarSyncRafId = requestAnimationFrame(syncArchiveToolbarStates);
    }
}

function ensureArchiveChrome() {
    const panel = document.getElementById('right-nav-panel');
    if (!panel) return;

    if (!document.getElementById('chamber-archive-masthead')) {
        const masthead = document.createElement('div');
        masthead.id = 'chamber-archive-masthead';
        masthead.innerHTML = `
            <div class="chamber-archive-id">
                <div id="chamber-archive-eyebrow">IN CHAMBER · ACTIVE</div>
                <div id="chamber-archive-title">PRIVÉ ARCHIVE</div>
            </div>
            <button id="chamber-archive-switch" type="button" data-mode="list">档案 ›</button>
        `;
        panel.prepend(masthead);

        const switchBtn = masthead.querySelector('#chamber-archive-switch');
        switchBtn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const targetId = switchBtn.dataset.mode === 'detail' ? 'rm_button_back' : 'rm_button_selected_ch';
            document.getElementById(targetId)?.click();
            requestAnimationFrame(syncArchiveMasthead);
        });
    }

    const charBlock = document.getElementById('rm_characters_block');
    const searchForm = document.getElementById('form_character_search_form');
    const sortSelect = document.getElementById('character_sort_order');

    const skipMoveIds = new Set([
        'rm_button_selected_ch',
        'rm_button_back',
        'rm_button_characters',
        'rm_button_create',
        'character_import_button',
        'favorite_button',
        'chamber-fav-proxy-btn',
        'chamber-archive-more-btn',
        'chamber-archive-switch',
    ]);

    if (charBlock && searchForm && !document.getElementById('chamber-archive-toolbar')) {
        const primaryAreas = [
            document.getElementById('CharListButtonAndHotSwaps'),
            document.getElementById('rm_PinAndTabs'),
            document.getElementById('charListFixedTop'),
            searchForm,
            charBlock,
        ].filter(Boolean);

        const pickPrimary = (id) => {
            for (const area of primaryAreas) {
                const hit = area.querySelector(`#${id}`);
                if (hit) return hit;
            }
            return null;
        };

        const toolbar = document.createElement('div');
        toolbar.id = 'chamber-archive-toolbar';

        const extraDrawer = document.createElement('div');
        extraDrawer.id = 'chamber-archive-drawer-extra';
        const extraBtnsRow = document.createElement('div');
        extraBtnsRow.id = 'chamber-archive-extra-btns';
        extraDrawer.appendChild(extraBtnsRow);

        const searchSortRow = document.createElement('div');
        searchSortRow.id = 'chamber-archive-search-sort';

        searchForm.before(toolbar, extraDrawer, searchSortRow);
        searchSortRow.appendChild(searchForm);
        if (sortSelect) searchSortRow.appendChild(sortSelect);

        const favProxyBtn = document.createElement('button');
        favProxyBtn.id = 'chamber-fav-proxy-btn';
        favProxyBtn.type = 'button';
        favProxyBtn.className = 'chamber-tb-primary chamber-tb-fav';
        favProxyBtn.innerHTML = '<i class="fa-solid fa-star"></i>';
        favProxyBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const hit = findOriginalFavFilter(extraDrawer, charBlock);
            if (hit instanceof HTMLElement) {
                hit.click();
                setTimeout(scheduleArchiveToolbarSync, 40);
                setTimeout(scheduleArchiveToolbarSync, 140);
            }
        });

        const moreBtn = document.createElement('button');
        moreBtn.id = 'chamber-archive-more-btn';
        moreBtn.type = 'button';
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.textContent = '···';
        moreBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isOpen = charBlock.classList.toggle('chamber-archive-more-open');
            moreBtn.setAttribute('aria-expanded', String(isOpen));
        });

        [pickPrimary('rm_button_create'), pickPrimary('character_import_button')].filter(Boolean).forEach((btn) => {
            btn.classList.add('chamber-tb-primary');
            toolbar.appendChild(btn);
        });
        toolbar.appendChild(favProxyBtn);
        toolbar.appendChild(moreBtn);
    }

    const extraDrawer = document.getElementById('chamber-archive-drawer-extra');
    const extraBtnsRow = document.getElementById('chamber-archive-extra-btns');

    if (charBlock && extraDrawer && extraBtnsRow) {
        const moveToExtraDrawer = (el) => {
            if (!el || !(el instanceof Element) || skipMoveIds.has(el.id)) return;
            if (el.closest('#chamber-archive-toolbar, #chamber-archive-extra-btns')) return;
            const origParent = el.parentElement;
            el.classList.add('chamber-tb-extra');
            extraBtnsRow.appendChild(el);
            if (
                origParent &&
                origParent !== panel &&
                origParent !== charBlock &&
                origParent.id !== 'charListFixedTop' &&
                origParent.id !== 'CharListButtonAndHotSwaps' &&
                origParent.id !== 'rm_PinAndTabs' &&
                origParent.id !== 'rm_print_characters_pagination' &&
                origParent.id !== 'form_character_search_form' &&
                origParent.children.length === 0
            ) {
                origParent.classList.add('chamber-empty-row-hidden');
            }
        };

        const collectUtilityButtons = () => {
            const pickSingle = (selectors, excludeRe = null) => {
                for (const area of [
                    document.getElementById('CharListButtonAndHotSwaps'),
                    document.getElementById('rm_PinAndTabs'),
                    charBlock,
                ]) {
                    if (!area) continue;
                    for (const sel of selectors) {
                        for (const raw of area.querySelectorAll(sel)) {
                            const el = raw.matches('button, a, label, .menu_button, [role="button"]')
                                ? raw
                                : raw.closest('button, a, label, .menu_button, [role="button"]') || raw;
                            if (skipMoveIds.has(el.id)) continue;
                            if (
                                el.closest(
                                    '#rm_ch_create_block, #rm_print_characters_block, .paginationjs, ' +
                                    '#chamber-archive-toolbar, #chamber-archive-search-sort, #HotSwaps, #rm_tag_filter, form',
                                )
                            ) {
                                continue;
                            }
                            if (el.querySelector('button, .menu_button, a, select, #rm_print_characters_block, #character_search_bar')) {
                                continue;
                            }
                            if (excludeRe && excludeRe.test(`${el.id} ${el.className}`)) continue;
                            return el;
                        }
                    }
                }
                return null;
            };

            if (!extraBtnsRow.querySelector('.chamber-tb-grid')) {
                const gridBtn = pickSingle([
                    '#charListGridToggle',
                    '#char_list_grid_toggle',
                    '.char_list_grid_toggle',
                    '[data-i18n*="Grid" i]',
                    '.fa-table-cells',
                    '.fa-table-cells-large',
                    '.fa-border-all',
                    '.fa-grip',
                ]);
                if (gridBtn) {
                    gridBtn.classList.add('chamber-tb-grid');
                    moveToExtraDrawer(gridBtn);
                }
            }

            if (!extraBtnsRow.querySelector('.chamber-tb-bulk')) {
                const foundBulk = pickSingle(
                    [
                        '#bulkEditButton',
                        '#bulk_edit_button',
                        '#bulkEdit',
                        '[data-i18n*="Bulk" i]',
                        '[title*="Bulk" i]',
                        '[title*="批量"]',
                        '.fa-check-double',
                        '.fa-list-check',
                        '.fa-square-check',
                    ],
                    /delete|cancel|select|all|tag|clear|confirm|toolbar|bar/i,
                );
                if (foundBulk) {
                    foundBulk.classList.add('chamber-tb-bulk');
                    moveToExtraDrawer(foundBulk);
                    if (!foundBulk.dataset.chamberBulkBound) {
                        foundBulk.dataset.chamberBulkBound = '1';
                        foundBulk.addEventListener('click', () => setTimeout(scheduleArchiveToolbarSync, 40));
                        new MutationObserver(scheduleArchiveToolbarSync)
                            .observe(foundBulk, { attributes: true, attributeFilter: ['class'] });
                    }
                }
            }

            ['external_import_button', 'rm_button_group_chats'].forEach((id) => {
                const btn = document.getElementById(id);
                if (btn && !btn.closest('#chamber-archive-toolbar, #chamber-archive-extra-btns')) {
                    moveToExtraDrawer(btn);
                }
            });

            const tagFilter =
                document.getElementById('rm_tag_filter') ||
                charBlock.querySelector('.tag_filter_list, #tag_view_list');
            if (tagFilter && !tagFilter.closest('#chamber-archive-drawer-extra')) {
                extraDrawer.appendChild(tagFilter);
            }
        };

        if (!charBlock.dataset.chamberArchiveBound) {
            charBlock.dataset.chamberArchiveBound = '1';
            charBlock.addEventListener('click', () => {
                if (document.body.classList.contains(BULK_MODE_CLASS)) {
                    setTimeout(scheduleArchiveToolbarSync, 40);
                }
            });
            collectUtilityButtons();
            if (!extraBtnsRow.querySelector('.chamber-tb-grid') || !extraBtnsRow.querySelector('.chamber-tb-bulk')) {
                setTimeout(collectUtilityButtons, 120);
            }
        }
        syncArchiveToolbarStates();
    }

    if (!panel.dataset.chamberArchiveObserved) {
        panel.dataset.chamberArchiveObserved = '1';
        const detailEl = document.getElementById('rm_ch_create_block');
        if (detailEl) {
            new MutationObserver(syncArchiveMasthead).observe(detailEl, {
                attributes: true,
                attributeFilter: ['style', 'class'],
            });
        }
    }

    syncArchiveMasthead();
}

function syncCharacterIdentity() {
    const ctx = getCtx();
    const portraitEl = document.getElementById('chamber-portrait');
    const nameEl = document.getElementById('chamber-char-name');
    const subEl = document.getElementById('chamber-char-sub');
    if (!portraitEl || !nameEl || !subEl) return;

    let charName = 'THE CHAMBER';
    let avatarSrc = '';
    let subLabel = 'PRIVÉ · DIRECT';

    if (ctx) {
        if (ctx.groupId && Array.isArray(ctx.groups)) {
            const grp = ctx.groups.find((g) => g.id === ctx.groupId);
            if (grp) {
                charName = grp.name || charName;
                subLabel = `PRIVÉ · ENSEMBLE (${grp.members?.length ?? 0})`;
            }
        } else if (ctx.characterId !== undefined && ctx.characters?.[ctx.characterId]) {
            const ch = ctx.characters[ctx.characterId];
            charName = ch.name || charName;
            if (ch.avatar) {
                avatarSrc = `/characters/${encodeURIComponent(ch.avatar)}`;
            }
        }
    }

    if (!avatarSrc) {
        const charMsgs = document.querySelectorAll('#chat .mes[is_user="false"]');
        const lastCharAvatar = charMsgs[charMsgs.length - 1]?.querySelector('.avatar img');
        if (lastCharAvatar?.getAttribute('src')) {
            avatarSrc = lastCharAvatar.getAttribute('src');
        }
    }

    const nextSub = document.body.classList.contains(GENERATING_CLASS)
        ? 'PRIVÉ · COMPOSING'
        : subLabel;

    if (nameEl.textContent !== charName) nameEl.textContent = charName;
    if (subEl.textContent !== nextSub) subEl.textContent = nextSub;

    if (avatarSrc) {
        if (portraitEl.getAttribute('src') !== avatarSrc) {
            portraitEl.setAttribute('src', avatarSrc);
        }
        if (portraitEl.style.visibility !== 'visible') {
            portraitEl.style.visibility = 'visible';
        }
    } else if (portraitEl.style.visibility !== 'hidden') {
        portraitEl.style.visibility = 'hidden';
    }
}

function highlightDialoguesInFragment(rootNode) {
    const SKIP_TAGS = new Set(['PRE', 'CODE', 'A', 'Q', 'SCRIPT', 'STYLE']);

    const wrapQuotesInBlock = (block) => {
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                let p = node.parentElement;
                while (p && p !== block) {
                    if (SKIP_TAGS.has(p.tagName) || p.classList.contains('chamber-dialogue')) {
                        return NodeFilter.FILTER_REJECT;
                    }
                    p = p.parentElement;
                }
                return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
            },
        });

        const textNodes = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode);
        if (textNodes.length === 0) return;

        const fullText = textNodes.map((n) => n.nodeValue).join('');
        const straightCount = (fullText.match(/"/g) || []).length;
        const allowStraight = straightCount > 0 && straightCount % 2 === 0;
        let activeCloseChar = null;

        for (const node of textNodes) {
            const str = node.nodeValue;
            const frag = document.createDocumentFragment();
            let cursor = 0;

            for (let i = 0; i < str.length; i++) {
                const ch = str[i];
                if (!activeCloseChar) {
                    if (ch === '“' || ch === '「' || (allowStraight && ch === '"')) {
                        if (i > cursor) frag.appendChild(document.createTextNode(str.slice(cursor, i)));
                        cursor = i;
                        activeCloseChar = ch === '“' ? '”' : (ch === '「' ? '」' : '"');
                    }
                } else if (ch === activeCloseChar) {
                    const span = document.createElement('span');
                    span.className = 'chamber-dialogue';
                    span.textContent = str.slice(cursor, i + 1);
                    frag.appendChild(span);
                    cursor = i + 1;
                    activeCloseChar = null;
                }
            }

            if (cursor < str.length) {
                const tail = str.slice(cursor);
                if (activeCloseChar) {
                    const span = document.createElement('span');
                    span.className = 'chamber-dialogue';
                    span.textContent = tail;
                    frag.appendChild(span);
                } else {
                    frag.appendChild(document.createTextNode(tail));
                }
            }

            node.parentNode?.replaceChild(frag, node);
        }
    };

    const blocks = rootNode.querySelectorAll('p, li, blockquote');
    if (blocks.length > 0) {
        blocks.forEach((b) => {
            if (!b.closest('pre, code')) wrapQuotesInBlock(b);
        });
    } else {
        wrapQuotesInBlock(rootNode);
    }
}

function registerMessagePipeline() {
    if (formatterHookRegistered) return;
    const ctx = getCtx();
    if (ctx?.messageFormatter?.addHook) {
        ctx.messageFormatter.addHook((html) => {
            if (typeof html !== 'string' || !html) return html;
            const tpl = document.createElement('template');
            tpl.innerHTML = html;
            highlightDialoguesInFragment(tpl.content);
            return tpl.innerHTML;
        }, { stage: 'afterMarkdown' });
        formatterHookRegistered = true;
    }
}

function ensureGreetingSwipes(ctx, msg0) {
    if (Array.isArray(msg0.swipes) && msg0.swipes.length > 1) return msg0.swipes;
    if (ctx && ctx.characterId !== undefined && ctx.characters?.[ctx.characterId]) {
        const ch = ctx.characters[ctx.characterId];
        const alts = ch?.data?.alternate_greetings;
        if (Array.isArray(alts) && alts.length > 0) {
            const sub = typeof ctx.substituteParams === 'function' ? ctx.substituteParams : (t) => t;
            const first = sub(ch.first_mes || msg0.mes || '');
            msg0.swipes = [first, ...alts.map((g) => sub(String(g ?? '')))];
            if (typeof msg0.swipe_id !== 'number') msg0.swipe_id = 0;
            return msg0.swipes;
        }
    }
    return Array.isArray(msg0.swipes) ? msg0.swipes : [];
}

function renderGreetingSwitcher() {
    const ctx = getCtx();
    const chat = ctx?.chat;
    const existingBars = document.getElementsByClassName('chamber-greeting-bar');
    while (existingBars.length > 0) existingBars[0].remove();

    if (!Array.isArray(chat) || chat.length !== 1) return;

    const msg0 = chat[0];
    if (!msg0 || msg0.is_user) return;

    const mes0El =
        document.querySelector('#chat .mes[mesid="0"]') ||
        document.querySelector('#chat > .mes:first-child');
    const mesBlock = mes0El?.querySelector('.mes_block');
    if (!mes0El || !mesBlock) return;

    const swipes = ensureGreetingSwipes(ctx, msg0);
    const total = swipes.length;
    if (total <= 1) return;

    const current = Math.max(0, Math.min(total - 1, Number(msg0.swipe_id ?? 0)));

    const bar = document.createElement('div');
    bar.className = 'chamber-greeting-bar';
    bar.setAttribute('data-swipe-ignore', 'true');
    bar.innerHTML = `
        <button type="button" class="chamber-greet-btn chamber-greet-prev" aria-label="Previous greeting" ${current <= 0 ? 'disabled' : ''}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square">
                <path d="M10 3.5L5.5 8L10 12.5"/>
            </svg>
        </button>
        <span class="chamber-greet-counter">${current + 1} / ${total}</span>
        <button type="button" class="chamber-greet-btn chamber-greet-next" aria-label="Next greeting" ${current >= total - 1 ? 'disabled' : ''}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square">
                <path d="M6 3.5L10.5 8L6 12.5"/>
            </svg>
        </button>
    `;

    const switchGreeting = async (dir) => {
        const c = getCtx();
        const m = c?.chat?.[0];
        if (!m) return;

        const list = ensureGreetingSwipes(c, m);
        if (list.length <= 1) return;

        const beforeId = Math.max(0, Math.min(list.length - 1, Number(m.swipe_id ?? 0)));
        const targetIdx = Math.max(0, Math.min(list.length - 1, beforeId + dir));
        if (targetIdx === beforeId) return;

        m.swipe_id = targetIdx;
        m.mes = list[targetIdx];
        if (m.swipe_info?.[targetIdx]) {
            if (m.swipe_info[targetIdx].extra) {
                m.extra = structuredClone(m.swipe_info[targetIdx].extra);
            }
            if (m.swipe_info[targetIdx].send_date) {
                m.send_date = m.swipe_info[targetIdx].send_date;
            }
        }

        if (typeof c.updateMessageBlock === 'function') {
            c.updateMessageBlock(0, m);
        } else if (typeof c.messageFormatting === 'function') {
            const mesTextEl = mes0El.querySelector('.mes_text');
            if (mesTextEl) {
                mesTextEl.innerHTML = c.messageFormatting(m?.extra?.display_text ?? m.mes, m.name, m.is_system, m.is_user, 0);
            }
        }

        const freshMes0 = document.querySelector('#chat .mes[mesid="0"]') || mes0El;
        const nativeCounter = freshMes0.querySelector('.swipes-counter');
        if (nativeCounter) nativeCounter.textContent = `${targetIdx + 1}/${list.length}`;

        const mesTextEl = freshMes0.querySelector('.mes_text');
        if (mesTextEl) delete mesTextEl.dataset.chamberFormatted;

        enhanceMessageElement(freshMes0);
        renderGreetingSwitcher();

        c.eventSource?.emit?.(c.event_types?.MESSAGE_SWIPED, 0);
        if (typeof c.saveChat === 'function') {
            await c.saveChat();
        } else if (typeof c.saveChatConditional === 'function') {
            await c.saveChatConditional();
        }
    };

    bar.querySelector('.chamber-greet-prev')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        switchGreeting(-1);
    });
    bar.querySelector('.chamber-greet-next')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        switchGreeting(1);
    });

    mesBlock.appendChild(bar);
}

function scheduleGreetingSwitcher() {
    if (greetingRafId) return;
    const chat = getCtx()?.chat;
    if ((!Array.isArray(chat) || chat.length !== 1) && !document.querySelector('.chamber-greeting-bar')) {
        return;
    }
    greetingRafId = requestAnimationFrame(() => {
        greetingRafId = 0;
        renderGreetingSwitcher();
    });
}

function enhanceMessageElement(mesEl) {
    if (!mesEl || !(mesEl instanceof Element)) return;

    const headerRow = mesEl.querySelector('.ch_name');
    if (headerRow && !headerRow.querySelector('.chamber-mes-trigger')) {
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'chamber-mes-trigger';
        trigger.setAttribute('aria-label', 'Message Actions');
        trigger.textContent = '···';

        const ts = headerRow.querySelector('.timestamp');
        if (ts) {
            ts.after(trigger);
        } else {
            headerRow.appendChild(trigger);
        }
    }

    const mesText = mesEl.querySelector('.mes_text');
    if (mesText && !mesText.dataset.chamberFormatted && mesText.textContent) {
        if (!mesText.querySelector('.chamber-dialogue')) {
            highlightDialoguesInFragment(mesText);
        }
        mesText.dataset.chamberFormatted = '1';
    }
}

function scanExistingMessages() {
    document.querySelectorAll('#chat .mes').forEach(enhanceMessageElement);
    scheduleGreetingSwitcher();
}

function syncComposerPlaceholder(textarea) {
    if (!textarea) return;
    const current = textarea.getAttribute('placeholder') || '';
    const isDisconnected = getCtx()?.onlineStatus === 'no_connection' || DISCONNECTED_RE.test(current);
    if (!isDisconnected && current !== CHAMBER_PLACEHOLDER) {
        textarea.setAttribute('placeholder', CHAMBER_PLACEHOLDER);
    }
}

function syncComposerHasText(
    sendForm = document.getElementById('send_form'),
    textarea = document.getElementById('send_textarea'),
) {
    if (!sendForm || !textarea) return;
    const hasText = textarea.value.length > 0 && textarea.value.trim().length > 0;
    if (sendForm.classList.contains('chamber-has-text') !== hasText) {
        sendForm.classList.toggle('chamber-has-text', hasText);
    }
}

function bindComposerState() {
    const sendForm = document.getElementById('send_form');
    const textarea = document.getElementById('send_textarea');
    if (!sendForm || !textarea) return;

    const updateHasText = () => syncComposerHasText(sendForm, textarea);
    textarea.addEventListener('input', updateHasText, { passive: true });
    textarea.addEventListener('change', updateHasText, { passive: true });
    document.getElementById('send_but')?.addEventListener('click', () => setTimeout(updateHasText, 60));

    new MutationObserver(() => syncComposerPlaceholder(textarea))
        .observe(textarea, { attributes: true, attributeFilter: ['placeholder'] });

    syncComposerPlaceholder(textarea);
    updateHasText();
}

function initChamber() {
    if (isInitialized) return;
    try {
        if (!ensureChamberChrome()) return;
        isInitialized = true;

        setRootAndBodyClass(CHAMBER_CLASS, true);

        const savedTheme = (() => {
            try {
                return localStorage.getItem(THEME_STORAGE_KEY) === 'buckley' ? 'buckley' : 'noir';
            } catch {
                return 'noir';
            }
        })();
        applyThemeMode(savedTheme);
        ensureExtensionSettings();
        applyShowWand(getShowWandPref(), false);

        bindViewportEngine();
        bindComposerState();
        registerMessagePipeline();
        syncCharacterIdentity();
        scanExistingMessages();
        syncDrawerState();

        const ctx = getCtx();
        const eventSource = ctx?.eventSource;
        const eventTypes = ctx?.event_types;

        if (eventSource && eventTypes) {
            const onMessageUpdated = (mesId) => {
                requestAnimationFrame(() => {
                    if (mesId !== undefined && mesId !== null) {
                        const target = document.querySelector(`#chat .mes[mesid="${CSS.escape(String(mesId))}"]`);
                        if (target) {
                            const mesText = target.querySelector('.mes_text');
                            if (mesText) delete mesText.dataset.chamberFormatted;
                            enhanceMessageElement(target);
                        }
                        scheduleGreetingSwitcher();
                    } else {
                        scanExistingMessages();
                    }
                    if (getCtx()?.groupId) syncCharacterIdentity();
                });
            };

            eventSource.on(eventTypes.CHAT_CHANGED, () => {
                closeVault();
                closePortraitPreview();
                document.body.classList.remove(GENERATING_CLASS);
                requestAnimationFrame(() => {
                    syncCharacterIdentity();
                    syncArchiveMasthead();
                    scanExistingMessages();
                    syncComposerPlaceholder(document.getElementById('send_textarea'));
                    syncComposerHasText();
                });
            });

            if (eventTypes.CHARACTER_EDITED) {
                eventSource.on(eventTypes.CHARACTER_EDITED, () => {
                    syncCharacterIdentity();
                    syncArchiveMasthead();
                });
            }

            if (eventTypes.ONLINE_STATUS_CHANGED) {
                eventSource.on(eventTypes.ONLINE_STATUS_CHANGED, () => {
                    setTimeout(() => syncComposerPlaceholder(document.getElementById('send_textarea')), 30);
                });
            }

            eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, onMessageUpdated);
            if (eventTypes.USER_MESSAGE_RENDERED) {
                eventSource.on(eventTypes.USER_MESSAGE_RENDERED, (mesId) => {
                    syncComposerHasText();
                    onMessageUpdated(mesId);
                });
            }
            if (eventTypes.MESSAGE_UPDATED) {
                eventSource.on(eventTypes.MESSAGE_UPDATED, (mesId) => {
                    if (!document.body.classList.contains(GENERATING_CLASS)) onMessageUpdated(mesId);
                });
            }
            if (eventTypes.MESSAGE_SWIPED) {
                eventSource.on(eventTypes.MESSAGE_SWIPED, onMessageUpdated);
            }
            if (eventTypes.MESSAGE_EDITED) {
                eventSource.on(eventTypes.MESSAGE_EDITED, onMessageUpdated);
            }

            eventSource.on(eventTypes.GENERATION_STARTED, () => {
                document.body.classList.add(GENERATING_CLASS);
                syncCharacterIdentity();
            });

            const endGen = (forceFormat) => {
                document.body.classList.remove(GENERATING_CLASS);
                syncCharacterIdentity();
                requestAnimationFrame(() => {
                    const allMes = document.querySelectorAll('#chat .mes');
                    const lastMes = allMes[allMes.length - 1];
                    if (!lastMes) return;
                    const mesText = lastMes.querySelector('.mes_text');
                    if (forceFormat && mesText) delete mesText.dataset.chamberFormatted;
                    if (mesText && !mesText.dataset.chamberFormatted) {
                        enhanceMessageElement(lastMes);
                    }
                });
            };
            eventSource.on(eventTypes.GENERATION_ENDED, () => endGen(false));
            eventSource.on(eventTypes.GENERATION_STOPPED, () => endGen(true));
        }

        const chatEl = document.getElementById('chat');
        if (chatEl) {
            if (!chatEl.dataset.chamberClickBound) {
                chatEl.dataset.chamberClickBound = '1';
                chatEl.addEventListener('click', (e) => {
                    const trigger = e.target instanceof Element ? e.target.closest('.chamber-mes-trigger') : null;
                    if (!trigger) return;
                    e.stopPropagation();
                    const mesEl = trigger.closest('.mes');
                    if (!mesEl) return;
                    if (mesEl.classList.toggle('chamber-actions-open')) {
                        chatEl.querySelectorAll('.mes.chamber-actions-open').forEach((other) => {
                            if (other !== mesEl) other.classList.remove('chamber-actions-open');
                        });
                    }
                });
            }

            new MutationObserver((mutations) => {
                let hasAddedMes = false;
                for (const m of mutations) {
                    for (const node of m.addedNodes) {
                        if (node instanceof Element && node.classList.contains('mes')) {
                            hasAddedMes = true;
                            enhanceMessageElement(node);
                        }
                    }
                }
                if (hasAddedMes) scheduleGreetingSwitcher();
            }).observe(chatEl, { childList: true });
        }
    } catch (err) {
        console.error('[THE CHAMBER] init failed:', err);
    }
}

jQuery(() => {
    initChamber();
    const ctx = getCtx();
    if (ctx?.eventSource && ctx?.event_types?.APP_INITIALIZED) {
        let synced = false;
        ctx.eventSource.on(ctx.event_types.APP_INITIALIZED, () => {
            if (synced) return;
            synced = true;
            initChamber();
            ensureExtensionSettings();
            applyShowWand(getShowWandPref(), false);
        });
    }
});