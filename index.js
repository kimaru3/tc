/**
 * THE CHAMBER · Privé (v2.7 · Slim Always-On Edition)
 * SillyTavern 1.19.0 Staging UI Extension (Android Chrome Portrait)
 */

const CHAMBER_CLASS = 'the-chamber-active';
const VAULT_OPEN_CLASS = 'chamber-vault-open';
const DRAWER_OPEN_CLASS = 'chamber-drawer-open';
const API_OPEN_CLASS = 'chamber-api-open';
const GENERATING_CLASS = 'chamber-generating';
const KBD_OPEN_CLASS = 'chamber-kbd-open';
const BUCKLEY_CLASS = 'chamber-theme-buckley';
const BULK_MODE_CLASS = 'chamber-bulk-mode';

const CHAMBER_PLACEHOLDER = '私语，或越界……';
const DISCONNECTED_RE = /未连接|not connected|no connection|disconnected|no api/i;
const THEME_STORAGE_KEY = 'the_chamber_theme_mode';

let isInitialized = false;
let formatterHookRegistered = false;
let baselineHeight = window.visualViewport?.height || window.innerHeight;
let greetingRafId = 0;
let vaultSyncRafId = 0;
let toolbarSyncRafId = 0;
let holderObserver = null;

function safeRun(label, fn) {
    try {
        return fn();
    } catch (err) {
        console.error(`[THE CHAMBER] ${label} failed:`, err);
        return undefined;
    }
}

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
        btn.title = isBuckley ? '当前：Buckley 日间 · 点击切回 Noir 夜间' : '当前：Noir 夜间 · 点击切换 Buckley 日间';
        btn.setAttribute('aria-pressed', String(isBuckley));
    }
}

function syncHiddenVaultDrawers() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;

    const drawers = Array.from(holder.querySelectorAll(':scope > .drawer:not(.chamber-vault-item)'));
    drawers.forEach((drawer) => drawer.classList.remove('chamber-plugin-hidden'));

    drawers.forEach((drawer) => {
        const toggle = drawer.querySelector(':scope > .drawer-toggle');
        const icon = toggle?.querySelector('.drawer-icon');
        const hiddenByPlugin =
            getComputedStyle(drawer).display === 'none' ||
            (toggle && getComputedStyle(toggle).display === 'none') ||
            (icon && getComputedStyle(icon).display === 'none');
        if (hiddenByPlugin) {
            drawer.classList.add('chamber-plugin-hidden');
        }
    });

    holderObserver?.takeRecords();
}

function scheduleSyncHiddenVaultDrawers() {
    if (vaultSyncRafId) return;
    vaultSyncRafId = requestAnimationFrame(() => {
        vaultSyncRafId = 0;
        syncHiddenVaultDrawers();
    });
}

function ensureVaultThemeToggle() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;

    let wrap = document.getElementById('chamber-vault-theme-item');
    if (wrap) {
        if (holder.lastElementChild !== wrap) {
            holder.appendChild(wrap);
        }
        return;
    }

    wrap = document.createElement('div');
    wrap.id = 'chamber-vault-theme-item';
    wrap.className = 'drawer chamber-vault-item';
    wrap.innerHTML = `
        <div class="chamber-vault-toggle-box">
            <div id="chamber-theme-toggle" class="drawer-icon interactable" role="button" tabindex="0" aria-pressed="false" title="切换昼夜模式 (Noir ⇄ Buckley)">
                <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="9" cy="9" r="5.5"/>
                    <path d="M9 3.5V14.5"/>
                    <path d="M9 4.2A4.8 4.8 0 0 1 9 13.8Z" fill="currentColor" fill-opacity="0.28" stroke="none"/>
                </svg>
            </div>
        </div>
    `;

    holder.appendChild(wrap);

    const toggleEl = wrap.querySelector('#chamber-theme-toggle');
    const triggerSwitch = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const next = document.body.classList.contains(BUCKLEY_CLASS) ? 'noir' : 'buckley';
        applyThemeMode(next);
    };
    toggleEl?.addEventListener('click', triggerSwitch);
    toggleEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') triggerSwitch(e);
    });
}

function triggerDrawerToggle(drawerEl) {
    if (!drawerEl) return;
    const icon = drawerEl.querySelector('.drawer-icon');
    const toggle = drawerEl.querySelector('.drawer-toggle');
    if (icon instanceof HTMLElement) {
        icon.click();
    } else if (toggle instanceof HTMLElement) {
        toggle.click();
    }
}

function isApiDrawerCurrentlyOpen() {
    return (
        document.body.classList.contains(API_OPEN_CLASS) ||
        Boolean(document.getElementById('rm_api_block')?.classList.contains('openDrawer'))
    );
}

function syncDrawerState() {
    const hasOpenDrawer = Boolean(
        document.querySelector('#top-settings-holder > .drawer > .drawer-content.openDrawer') ||
        document.getElementById('rm_api_block')?.classList.contains('openDrawer'),
    );
    const isApiOpen = Boolean(
        document.getElementById('rm_api_block')?.classList.contains('openDrawer'),
    );

    document.body.classList.toggle(DRAWER_OPEN_CLASS, hasOpenDrawer);
    document.body.classList.toggle(API_OPEN_CLASS, isApiOpen);

    if (hasOpenDrawer) {
        document.body.classList.remove(VAULT_OPEN_CLASS);
    }

    const toggleBtn = document.getElementById('chamber-vault-toggle');
    if (toggleBtn) {
        const active = document.body.classList.contains(VAULT_OPEN_CLASS) || (hasOpenDrawer && !isApiOpen);
        toggleBtn.setAttribute('aria-expanded', String(active));
    }

    const apiBtn = document.getElementById('chamber-api-shortcut');
    if (apiBtn) {
        apiBtn.setAttribute('aria-expanded', String(isApiOpen));
    }

    if (document.getElementById('right-nav-panel')?.classList.contains('openDrawer')) {
        safeRun('syncArchiveOnOpen', ensureArchiveChrome);
    }
}

function bindViewportEngine() {
    const root = document.documentElement;
    const chatEl = document.getElementById('chat');
    const textarea = document.getElementById('send_textarea');

    const isTextInputFocused = () => {
        const active = document.activeElement;
        return Boolean(
            active &&
            (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.isContentEditable),
        );
    };

    const syncViewport = () => {
        if (window.scrollX !== 0 || window.scrollY !== 0) {
            window.scrollTo(0, 0);
        }

        const vv = window.visualViewport;
        const vvh = vv ? vv.height : window.innerHeight;
        const vvo = vv ? vv.offsetTop : 0;

        root.style.setProperty('--ch-vvh', `${Math.round(vvh)}px`);
        root.style.setProperty('--ch-vvo', `${Math.round(vvo)}px`);

        const inputFocused = isTextInputFocused();
        if (vvh > baselineHeight || !inputFocused) {
            baselineHeight = vvh;
        }

        const kbdVisible = inputFocused && vvh < baselineHeight * 0.82;
        document.body.classList.toggle(KBD_OPEN_CLASS, kbdVisible);

        if (kbdVisible && chatEl) {
            const distFromBottom = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
            if (distFromBottom < 140) {
                requestAnimationFrame(() => {
                    chatEl.scrollTop = chatEl.scrollHeight;
                });
            }
        }
    };

    const onOrientationReset = () => {
        setTimeout(() => {
            baselineHeight = window.visualViewport?.height || window.innerHeight;
            syncViewport();
        }, 180);
    };

    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', syncViewport, { passive: true });
        window.visualViewport.addEventListener('scroll', syncViewport, { passive: true });
    }
    window.addEventListener('resize', syncViewport, { passive: true });

    if (window.screen?.orientation?.addEventListener) {
        window.screen.orientation.addEventListener('change', onOrientationReset, { passive: true });
    } else {
        window.addEventListener('orientationchange', onOrientationReset, { passive: true });
    }

    if (textarea) {
        textarea.addEventListener('focus', () => {
            setTimeout(syncViewport, 120);
            setTimeout(syncViewport, 320);
        }, { passive: true });
        textarea.addEventListener('blur', () => {
            setTimeout(syncViewport, 140);
        }, { passive: true });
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
        const drawer = panel.closest('.drawer');
        triggerDrawerToggle(drawer);
        if (panel.classList.contains('openDrawer')) {
            panel.classList.remove('openDrawer');
            panel.classList.add('closedDrawer');
        }
    });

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
                <button id="chamber-preview-close" type="button" aria-label="退出预览" title="退出预览">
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
    const imgEl = modal.querySelector('#chamber-preview-img');
    const nameEl = modal.querySelector('#chamber-preview-name');
    if (imgEl) imgEl.setAttribute('src', src);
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

    const captureLock = (e) => {
        if (!(e.target instanceof Element) || !btn.contains(e.target)) return;
        e.stopPropagation();

        if (e.type === 'pointerdown') {
            btn.dataset.pointerCaptured = '1';
            btn.dataset.wasOpen = isCurrentlyOpenFn() ? '1' : '0';
        } else if (btn.dataset.pointerCaptured !== '1' && btn.dataset.wasOpen === undefined) {
            btn.dataset.wasOpen = isCurrentlyOpenFn() ? '1' : '0';
        }
    };

    ['pointerdown', 'touchstart', 'mousedown'].forEach((evt) => {
        document.addEventListener(evt, captureLock, { capture: true, passive: true });
    });

    btn.addEventListener('pointercancel', () => {
        delete btn.dataset.pointerCaptured;
        delete btn.dataset.wasOpen;
    });

    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        const wasOpen = btn.dataset.wasOpen !== undefined
            ? btn.dataset.wasOpen === '1'
            : isCurrentlyOpenFn();

        delete btn.dataset.pointerCaptured;
        delete btn.dataset.wasOpen;

        if (wasOpen) {
            onCloseFn();
        } else {
            onOpenFn();
        }
    });
}

function bindEscapeShortcut() {
    if (document.body.dataset.chamberEscBound) return;
    document.body.dataset.chamberEscBound = '1';

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (document.getElementById('chamber-portrait-modal')?.classList.contains('is-open')) {
            closePortraitPreview();
        } else if (
            document.body.classList.contains(VAULT_OPEN_CLASS) ||
            document.body.classList.contains(DRAWER_OPEN_CLASS)
        ) {
            closeVault();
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
                <div class="chamber-slit-frame" title="Identity">
                    <img id="chamber-portrait" src="" alt="" />
                </div>
                <div class="chamber-id-meta">
                    <div id="chamber-char-name">THE CHAMBER</div>
                    <div id="chamber-char-sub">PRIVÉ · STANDBY</div>
                </div>
            </div>
            <div class="chamber-header-actions">
                <button id="chamber-api-shortcut" class="chamber-header-btn" type="button" aria-label="API Chamber" aria-expanded="false" title="API Link">
                    <svg viewBox="0 0 18 18" fill="none">
                        <path d="M9 2.2L13.2 6.4L9 10.6L4.8 6.4L9 2.2Z" stroke="currentColor" stroke-width="1.25"/>
                        <path d="M9 7.4L13.2 11.6L9 15.8L4.8 11.6L9 7.4Z" stroke="currentColor" stroke-width="1.25"/>
                        <circle cx="9" cy="9" r="1.2" fill="#8C3348"/>
                    </svg>
                </button>
                <button id="chamber-vault-toggle" class="chamber-header-btn" type="button" aria-label="Toolbar Menu" aria-expanded="false" title="Menu Vault">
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
            if (
                document.body.classList.contains(VAULT_OPEN_CLASS) ||
                document.body.classList.contains(DRAWER_OPEN_CLASS)
            ) {
                closeVault();
                return;
            }
            e.stopPropagation();
            openPortraitPreview();
        });

        bindGuardedHeaderButton(
            document.getElementById('chamber-api-shortcut'),
            isApiDrawerCurrentlyOpen,
            () => {
                const apiDrawer = document.getElementById('rm_api_block')?.closest('.drawer');
                triggerDrawerToggle(apiDrawer);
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
            if (needVaultSync) scheduleSyncHiddenVaultDrawers();
        });
        holderObserver.observe(holder, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style'],
        });

        new MutationObserver((mutations) => {
            if (!document.body.classList.contains(VAULT_OPEN_CLASS)) return;
            const touchedStyle = mutations.some((m) => {
                const el = m.target instanceof Element ? m.target : m.target.parentElement;
                if (el?.tagName === 'STYLE' || el?.tagName === 'LINK') return true;
                return Array.from(m.addedNodes).concat(Array.from(m.removedNodes)).some(
                    (n) => n instanceof Element && (n.tagName === 'STYLE' || n.tagName === 'LINK'),
                );
            });
            if (touchedStyle) scheduleSyncHiddenVaultDrawers();
        }).observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
        });
    }

    safeRun('ensureVaultThemeToggle', ensureVaultThemeToggle);
    safeRun('syncHiddenVaultDrawers', syncHiddenVaultDrawers);
    safeRun('bindEscapeShortcut', bindEscapeShortcut);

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
        const editingName = document.getElementById('character_name_pole')?.value?.trim() || activeChar || 'NEW EDITION';
        eyebrowEl.textContent = activeChar ? 'DOSSIER · ARCHIVE' : 'NEW EDITION';
        titleEl.textContent = editingName;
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

function syncArchiveToolbarStates() {
    toolbarSyncRafId = 0;
    const charBlock = document.getElementById('rm_characters_block');
    const extraDrawer = document.getElementById('chamber-archive-drawer-extra');
    const favProxyBtn = document.getElementById('chamber-fav-proxy-btn');
    if (!charBlock || !favProxyBtn) return;

    const roots = [extraDrawer, document.getElementById('charListFixedTop'), charBlock].filter(Boolean);
    let realFav = null;
    for (const root of roots) {
        const idHit = root.querySelector('#rm_button_favorites, #favorites_only, [data-filter="fav"], .favorites_only');
        if (idHit && idHit.id !== 'chamber-fav-proxy-btn') {
            realFav = idHit;
            break;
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
            realFav = starHit;
            break;
        }
    }

    if (realFav) {
        if (!realFav.classList.contains('chamber-fav-original-hidden')) {
            realFav.classList.add('chamber-fav-original-hidden');
        }
        const favOn =
            realFav.classList.contains('selected') ||
            realFav.classList.contains('active') ||
            realFav.classList.contains('fav_on') ||
            realFav.classList.contains('toggleEnabled') ||
            realFav.getAttribute('aria-pressed') === 'true' ||
            realFav.dataset.selected === 'true';
        if (favProxyBtn.classList.contains('chamber-tb-active') !== favOn) {
            favProxyBtn.classList.toggle('chamber-tb-active', favOn);
        }
    }

    const bulkBtn = document.querySelector('#chamber-archive-extra-btns .chamber-tb-bulk');
    const bulkOn =
        Boolean(bulkBtn && (bulkBtn.classList.contains('active') || bulkBtn.classList.contains('toggleEnabled'))) ||
        document.body.classList.contains('bulk_edit') ||
        Boolean(document.querySelector('#rm_print_characters_block .bulk_select_checkbox, #rm_print_characters_block input[type="checkbox"]'));

    if (bulkBtn && bulkBtn.classList.contains('chamber-tb-active') !== bulkOn) {
        bulkBtn.classList.toggle('chamber-tb-active', bulkOn);
    }
    document.body.classList.toggle(BULK_MODE_CLASS, bulkOn);
}

function scheduleArchiveToolbarSync() {
    if (toolbarSyncRafId) return;
    toolbarSyncRafId = requestAnimationFrame(syncArchiveToolbarStates);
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
            if (switchBtn.dataset.mode === 'detail') {
                document.getElementById('rm_button_back')?.click();
            } else {
                document.getElementById('rm_button_selected_ch')?.click();
            }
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

        const createBtn = pickPrimary('rm_button_create');
        const importBtn = pickPrimary('character_import_button');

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
        if (sortSelect) {
            searchSortRow.appendChild(sortSelect);
        }

        const favProxyBtn = document.createElement('button');
        favProxyBtn.id = 'chamber-fav-proxy-btn';
        favProxyBtn.type = 'button';
        favProxyBtn.className = 'chamber-tb-primary chamber-tb-fav';
        favProxyBtn.title = '仅看收藏';
        favProxyBtn.innerHTML = '<i class="fa-solid fa-star"></i>';
        favProxyBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const roots = [extraDrawer, document.getElementById('charListFixedTop'), charBlock].filter(Boolean);
            for (const root of roots) {
                const hit =
                    root.querySelector('#rm_button_favorites, #favorites_only, [data-filter="fav"], .favorites_only') ||
                    Array.from(root.querySelectorAll('.tag, .bogus_folder_select, button, .menu_button, [role="button"], span[data-tag], div[data-tag]')).find(
                        (el) =>
                            el.id !== 'chamber-fav-proxy-btn' &&
                            el.id !== 'favorite_button' &&
                            !el.closest('#chamber-archive-toolbar, #rm_print_characters_block, #rm_ch_create_block') &&
                            (el.querySelector('.fa-star') ||
                                /Favorite/i.test(el.getAttribute('data-i18n') || '') ||
                                /Favorites?|收藏|最愛|お気に入り/i.test(el.getAttribute('title') || '') ||
                                /^(?:★\s*)?(?:Favorites?|收藏|最愛|Favs?)$/i.test((el.textContent || '').trim())),
                    );
                if (hit instanceof HTMLElement) {
                    hit.click();
                    setTimeout(scheduleArchiveToolbarSync, 40);
                    setTimeout(scheduleArchiveToolbarSync, 140);
                    break;
                }
            }
        });

        const moreBtn = document.createElement('button');
        moreBtn.id = 'chamber-archive-more-btn';
        moreBtn.type = 'button';
        moreBtn.title = '更多工具与标签';
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.textContent = '···';
        moreBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isOpen = charBlock.classList.toggle('chamber-archive-more-open');
            moreBtn.setAttribute('aria-expanded', String(isOpen));
        });

        [createBtn, importBtn].filter(Boolean).forEach((btn) => {
            btn.classList.add('chamber-tb-primary');
            toolbar.appendChild(btn);
        });
        toolbar.appendChild(favProxyBtn);
        toolbar.appendChild(moreBtn);
    }

    const extraDrawer = document.getElementById('chamber-archive-drawer-extra');
    const extraBtnsRow = document.getElementById('chamber-archive-extra-btns');

    if (charBlock && extraDrawer && extraBtnsRow) {
        const hideEmptyOrigParent = (origParent) => {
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

        const moveToExtraDrawer = (el) => {
            if (!el || !(el instanceof Element) || skipMoveIds.has(el.id)) return;
            if (el.closest('#chamber-archive-toolbar, #chamber-archive-extra-btns')) return;
            const origParent = el.parentElement;
            el.classList.add('chamber-tb-extra');
            extraBtnsRow.appendChild(el);
            hideEmptyOrigParent(origParent);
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

        if (!extraDrawer.dataset.chamberFavObserved) {
            extraDrawer.dataset.chamberFavObserved = '1';
            new MutationObserver((mutations) => {
                const relevant = mutations.some(
                    (m) =>
                        m.type === 'childList' ||
                        m.attributeName === 'aria-pressed' ||
                        (m.target instanceof Element &&
                            !m.target.classList.contains('chamber-tb-extra') &&
                            !m.target.classList.contains('chamber-fav-original-hidden')),
                );
                if (relevant) scheduleArchiveToolbarSync();
            }).observe(extraDrawer, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'aria-pressed'],
            });
        }

        const listContainer = document.getElementById('rm_print_characters_block');
        if (listContainer && !listContainer.dataset.chamberListObserved) {
            listContainer.dataset.chamberListObserved = '1';
            new MutationObserver(scheduleArchiveToolbarSync)
                .observe(listContainer, { childList: true, subtree: true });
        }

        if (!charBlock.dataset.chamberUtilObserved) {
            charBlock.dataset.chamberUtilObserved = '1';
            const onNewRow = () => requestAnimationFrame(collectUtilityButtons);
            new MutationObserver(onNewRow).observe(charBlock, { childList: true });
            const charFixedTop = document.getElementById('charListFixedTop');
            if (charFixedTop) {
                new MutationObserver(onNewRow).observe(charFixedTop, { childList: true });
            }
        }

        collectUtilityButtons();
        if (!extraBtnsRow.querySelector('.chamber-tb-grid') || !extraBtnsRow.querySelector('.chamber-tb-bulk')) {
            setTimeout(collectUtilityButtons, 120);
        }
        syncArchiveToolbarStates();
    }

    if (!panel.dataset.chamberArchiveObserved) {
        panel.dataset.chamberArchiveObserved = '1';
        const obs = new MutationObserver(syncArchiveMasthead);
        const detailEl = document.getElementById('rm_ch_create_block');
        if (charBlock) obs.observe(charBlock, { attributes: true, attributeFilter: ['style', 'class'] });
        if (detailEl) obs.observe(detailEl, { attributes: true, attributeFilter: ['style', 'class'] });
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

    nameEl.textContent = charName;
    subEl.textContent = document.body.classList.contains(GENERATING_CLASS)
        ? 'PRIVÉ · COMPOSING'
        : subLabel;

    if (avatarSrc && portraitEl.getAttribute('src') !== avatarSrc) {
        portraitEl.setAttribute('src', avatarSrc);
        portraitEl.style.visibility = 'visible';
    } else if (!avatarSrc) {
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
        while (walker.nextNode()) {
            textNodes.push(walker.currentNode);
        }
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
                        if (i > cursor) {
                            frag.appendChild(document.createTextNode(str.slice(cursor, i)));
                        }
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

    while (existingBars.length > 0) {
        existingBars[0].remove();
    }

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
                const text = m?.extra?.display_text ?? m.mes;
                mesTextEl.innerHTML = c.messageFormatting(text, m.name, m.is_system, m.is_user, 0);
            }
        }

        const freshMes0 = document.querySelector('#chat .mes[mesid="0"]') || mes0El;
        const nativeCounter = freshMes0.querySelector('.swipes-counter');
        if (nativeCounter) {
            nativeCounter.textContent = `${targetIdx + 1}/${list.length}`;
        }

        const mesTextEl = freshMes0.querySelector('.mes_text');
        if (mesTextEl) {
            delete mesTextEl.dataset.chamberFormatted;
        }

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
    greetingRafId = requestAnimationFrame(() => {
        greetingRafId = 0;
        safeRun('renderGreetingSwitcher', renderGreetingSwitcher);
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

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = mesEl.classList.toggle('chamber-actions-open');
            if (isOpen) {
                document.querySelectorAll('#chat .mes.chamber-actions-open').forEach((other) => {
                    if (other !== mesEl) other.classList.remove('chamber-actions-open');
                });
            }
        });

        const ts = headerRow.querySelector('.timestamp');
        if (ts) {
            ts.after(trigger);
        } else {
            headerRow.appendChild(trigger);
        }
    }

    const mesText = mesEl.querySelector('.mes_text');
    if (mesText && !mesText.dataset.chamberFormatted) {
        if (!mesText.querySelector('.chamber-dialogue')) {
            highlightDialoguesInFragment(mesText);
        }
        mesText.dataset.chamberFormatted = '1';
    }
}

function scanExistingMessages() {
    document.querySelectorAll('#chat .mes').forEach((mes) => {
        const mesText = mes.querySelector('.mes_text');
        if (mesText) delete mesText.dataset.chamberFormatted;
        enhanceMessageElement(mes);
    });
    scheduleGreetingSwitcher();
}

function syncComposerPlaceholder(textarea) {
    if (!textarea) return;
    const current = textarea.getAttribute('placeholder') || '';
    const ctx = getCtx();
    const isDisconnected = ctx?.onlineStatus === 'no_connection' || DISCONNECTED_RE.test(current);
    if (!isDisconnected && current !== CHAMBER_PLACEHOLDER) {
        textarea.setAttribute('placeholder', CHAMBER_PLACEHOLDER);
    }
}

function syncComposerHasText() {
    const sendForm = document.getElementById('send_form');
    const textarea = document.getElementById('send_textarea');
    if (!sendForm || !textarea) return;
    sendForm.classList.toggle('chamber-has-text', textarea.value.trim().length > 0);
}

function bindComposerState() {
    const sendForm = document.getElementById('send_form');
    const textarea = document.getElementById('send_textarea');
    if (!sendForm || !textarea) return;

    textarea.addEventListener('input', syncComposerHasText, { passive: true });
    textarea.addEventListener('change', syncComposerHasText, { passive: true });
    document.getElementById('send_but')?.addEventListener('click', () => setTimeout(syncComposerHasText, 60));

    new MutationObserver(() => syncComposerPlaceholder(textarea))
        .observe(textarea, { attributes: true, attributeFilter: ['placeholder'] });

    syncComposerPlaceholder(textarea);
    syncComposerHasText();
}

function initChamber() {
    if (isInitialized) return;
    if (!safeRun('ensureChamberChrome', ensureChamberChrome)) return;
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

    safeRun('bindViewportEngine', bindViewportEngine);
    safeRun('bindComposerState', bindComposerState);
    safeRun('registerMessagePipeline', registerMessagePipeline);
    safeRun('syncCharacterIdentity', syncCharacterIdentity);
    safeRun('scanExistingMessages', scanExistingMessages);
    safeRun('syncDrawerState', syncDrawerState);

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
                        safeRun('enhanceMessage', () => enhanceMessageElement(target));
                    }
                    scheduleGreetingSwitcher();
                } else {
                    safeRun('scanExistingMessages', scanExistingMessages);
                }
                safeRun('syncCharacterIdentity', syncCharacterIdentity);
            });
        };

        eventSource.on(eventTypes.CHAT_CHANGED, () => {
            safeRun('closeVault', closeVault);
            safeRun('closePortraitPreview', closePortraitPreview);
            document.body.classList.remove(GENERATING_CLASS);
            requestAnimationFrame(() => {
                safeRun('syncCharacterIdentity', syncCharacterIdentity);
                safeRun('syncArchiveMasthead', syncArchiveMasthead);
                safeRun('scanExistingMessages', scanExistingMessages);
                syncComposerPlaceholder(document.getElementById('send_textarea'));
                syncComposerHasText();
            });
        });

        if (eventTypes.CHARACTER_EDITED) {
            eventSource.on(eventTypes.CHARACTER_EDITED, () => {
                safeRun('syncCharacterIdentity', syncCharacterIdentity);
                safeRun('syncArchiveMasthead', syncArchiveMasthead);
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
                if (document.body.classList.contains(GENERATING_CLASS)) return;
                onMessageUpdated(mesId);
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
            safeRun('syncCharacterIdentity', syncCharacterIdentity);
        });

        const endGen = (forceFormat) => {
            document.body.classList.remove(GENERATING_CLASS);
            safeRun('syncCharacterIdentity', syncCharacterIdentity);
            requestAnimationFrame(() => {
                const allMes = document.querySelectorAll('#chat .mes');
                const lastMes = allMes[allMes.length - 1];
                if (!lastMes) return;
                const mesText = lastMes.querySelector('.mes_text');
                if (forceFormat && mesText) {
                    delete mesText.dataset.chamberFormatted;
                }
                if (mesText && !mesText.dataset.chamberFormatted) {
                    safeRun('enhanceLastMes', () => enhanceMessageElement(lastMes));
                }
            });
        };
        eventSource.on(eventTypes.GENERATION_ENDED, () => endGen(false));
        eventSource.on(eventTypes.GENERATION_STOPPED, () => endGen(true));
    }

    const chatEl = document.getElementById('chat');
    if (chatEl) {
        new MutationObserver((mutations) => {
            let hasAddedMes = false;
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (node instanceof Element && node.classList.contains('mes')) {
                        hasAddedMes = true;
                        safeRun('enhanceAddedMes', () => enhanceMessageElement(node));
                    }
                }
            }
            if (hasAddedMes) scheduleGreetingSwitcher();
        }).observe(chatEl, { childList: true });
    }
}

export async function onActivate() {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initChamber, { once: true });
    } else {
        initChamber();
    }
}

jQuery(() => {
    const ctx = getCtx();
    if (ctx?.eventSource && ctx?.event_types?.APP_INITIALIZED) {
        ctx.eventSource.on(ctx.event_types.APP_INITIALIZED, initChamber);
    }
    initChamber();
});