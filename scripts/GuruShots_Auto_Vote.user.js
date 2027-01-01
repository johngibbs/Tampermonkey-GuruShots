// ==UserScript==
// @name         GuruShots Auto Vote
// @namespace    gurushots-auto-vote
// @version      1.2.2
// @description  Auto-vote Active challenges through the normal VOTE gallery until the exposure meter is full
// @match        https://gurushots.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const BTN_CLASS = 'gsav-btn';
    const ALL_BTN_CLASS = 'gsav-btn-all';
    const STATUS_ID = 'gsav-status';
    const STYLE_ID = 'gsav-styles';
    // Meter SVG runs red → yellow → green. Full exposure is the far-right end.
    // Arrow rotation is about -90 + 1.8 * exposure_factor, so 100% is ~90deg.
    const FULL_DEGREES = 88;

    const state = {
        running: false,
        stopRequested: false,
        contestName: '',
        batch: 0,
        queue: []
    };

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    async function waitFor(fn, timeoutMs = 15000, intervalMs = 150) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            const value = fn();
            if (value) {
                return value;
            }
            await sleep(intervalMs);
        }
        return null;
    }

    function visible(el) {
        if (!el) {
            return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function textOf(el) {
        return String((el && (el.innerText || el.textContent)) || '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function click(el) {
        if (!el) {
            return false;
        }
        el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        el.click();
        return true;
    }

    function installStyles() {
        if (document.getElementById(STYLE_ID)) {
            return;
        }

        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            .${BTN_CLASS} {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 4px;
                height: 28px;
                padding: 6px 8px;
                margin: 0;
                border: 1px solid rgb(33, 140, 204);
                border-radius: 4px;
                background: #fff;
                color: rgb(33, 140, 204);
                font-size: 14px;
                font-weight: 600;
                line-height: 1;
                letter-spacing: 0;
                text-transform: uppercase;
                cursor: pointer;
                white-space: nowrap;
                box-sizing: border-box;
            }

            .${BTN_CLASS}:hover:not(:disabled) {
                color: #fff;
                background: rgb(33, 140, 204);
            }

            .${BTN_CLASS}:disabled {
                opacity: 0.55;
                cursor: default;
            }

            .${BTN_CLASS} .gsav-robot {
                display: block;
                width: 12px;
                height: 12px;
                flex: 0 0 12px;
                fill: currentColor;
            }

            .c-challenges-item__action-buttons,
            .my-challenges__item .gs-d-f.gs-j-c-c.gs-g-8 {
                justify-content: center;
                align-items: center;
            }

            .c-challenges-item__exposure__fill-all.visible.gsav-fill-all-ready,
            .my-challenges-mobile-autofill.gsav-fill-all-ready {
                display: flex !important;
                justify-content: center;
                align-items: center;
                gap: 8px;
                overflow: hidden;
                box-sizing: border-box;
                padding: 0 8px;
            }

            .my-challenges-mobile-autofill.gsav-fill-all-ready {
                min-height: 48px;
                padding: 10px 8px;
            }

            .c-challenges-item__exposure__fill-all.gsav-fill-all-ready .c-challenges-item__exposure__fill-all__btn,
            .c-challenges-item__exposure__fill-all.gsav-fill-all-ready .${ALL_BTN_CLASS},
            .my-challenges-mobile-autofill.gsav-fill-all-ready app-active-challenge-action-button-component,
            .my-challenges-mobile-autofill.gsav-fill-all-ready .action-button,
            .my-challenges-mobile-autofill.gsav-fill-all-ready .${ALL_BTN_CLASS} {
                position: relative !important;
                left: auto !important;
                right: auto !important;
                top: auto !important;
                bottom: auto !important;
                transform: none !important;
                margin: 0 !important;
            }

            .${ALL_BTN_CLASS} {
                flex: 0 0 auto;
                max-width: calc(50% - 8px);
            }

            .gsav-mobile-actions {
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                flex-wrap: nowrap;
                gap: 8px;
                width: 100%;
                max-width: 100%;
                box-sizing: border-box;
                margin: 10px 0 0;
                padding: 0 8px;
            }

            .gsav-mobile-actions > .${BTN_CLASS},
            .gsav-mobile-actions > app-active-challenge-action-button-component,
            .gsav-mobile-actions .action-button {
                flex: 0 0 auto;
                max-width: none;
            }

            #${STATUS_ID} {
                position: fixed;
                top: 64px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 2147483646;
                display: none;
                align-items: center;
                gap: 12px;
                max-width: calc(100vw - 24px);
                padding: 8px 12px;
                border-radius: 4px;
                background: rgba(20, 20, 20, 0.92);
                color: #fff;
                font-size: 13px;
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
            }

            #${STATUS_ID}.gsav-visible {
                display: flex;
            }

            #${STATUS_ID} .gsav-status-text {
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            #${STATUS_ID} .gsav-stop {
                height: 26px;
                padding: 0 10px;
                border: 0;
                border-radius: 3px;
                background: #c62828;
                color: #fff;
                font-size: 12px;
                font-weight: 700;
                cursor: pointer;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    function ensureStatus() {
        installStyles();
        let bar = document.getElementById(STATUS_ID);
        if (bar) {
            return bar;
        }

        bar = document.createElement('div');
        bar.id = STATUS_ID;
        bar.innerHTML = `
            <div class="gsav-status-text"></div>
            <button type="button" class="gsav-stop">Stop</button>
        `;
        bar.querySelector('.gsav-stop').addEventListener('click', () => {
            state.stopRequested = true;
            setStatus('Stopping…');
        });
        document.documentElement.appendChild(bar);
        return bar;
    }

    function setStatus(message) {
        const bar = ensureStatus();
        bar.classList.add('gsav-visible');
        bar.querySelector('.gsav-status-text').textContent = message;
    }

    function hideStatus() {
        const bar = document.getElementById(STATUS_ID);
        if (bar) {
            bar.classList.remove('gsav-visible');
        }
    }

    function statusLine() {
        const name = state.contestName || 'Contest';
        const batch = state.batch > 0 ? `batch ${state.batch}` : 'starting';
        return `${name} · ${batch}`;
    }

    function isActiveTab() {
        return /\/challenges\/my-challenges\/current/i.test(location.pathname) ||
            !!document.querySelector('.c-challenges-item, challenges-item-mobile, .my-challenges__item');
    }

    function contestCards() {
        return [...document.querySelectorAll('.my-challenges__item')];
    }

    function cardTitle(card) {
        const titleEl = card.querySelector(
            '.c-challenges-item__title__label, .c-challenges-item-mobile__title'
        );
        return textOf(titleEl) || 'Contest';
    }

    function findActionButton(root, label) {
        return [...root.querySelectorAll('.action-button')].find(el => textOf(el) === label) || null;
    }

    function voteButtonForCard(card) {
        return findActionButton(card, 'VOTE');
    }

    function mobileFillAllBox() {
        const box = document.querySelector('.my-challenges-mobile-autofill');
        return box && visible(box) ? box : null;
    }

    function fillAllHost() {
        const desktop = document.querySelector('.c-challenges-item__exposure__fill-all__btn');
        if (desktop && visible(desktop)) {
            return desktop;
        }

        const mobileBox = mobileFillAllBox();
        if (mobileBox) {
            return mobileBox.querySelector('app-active-challenge-action-button-component') ||
                mobileBox.querySelector('.action-button');
        }

        return desktop ||
            [...document.querySelectorAll('.action-button')]
                .find(el => textOf(el) === 'FILL ALL') ||
            null;
    }

    function fillAllBox() {
        const desktop = document.querySelector('.c-challenges-item__exposure__fill-all.visible');
        if (desktop && visible(desktop)) {
            return desktop;
        }
        return mobileFillAllBox() || desktop;
    }

    function restoreMobileFillAllLabel(host) {
        if (!host || !mobileFillAllBox()) {
            return;
        }

        const btn = host.matches('.action-button') ? host : host.querySelector('.action-button');
        if (!btn || textOf(btn) === 'FILL ALL') {
            return;
        }

        const icon = btn.querySelector('i');
        if (icon && !icon.classList.contains('icon-flash-empty')) {
            icon.classList.add('icon-flash-empty');
        }

        const label = [...btn.querySelectorAll('div')].find(el => !el.classList.contains('action-button__status'));
        if (label && !textOf(label)) {
            label.textContent = 'FILL ALL';
        }
    }

    function parseRotateDegrees(el) {
        if (!el) {
            return null;
        }
        const style = el.getAttribute('style') || '';
        const match = style.match(/rotate\((-?\d+(?:\.\d+)?)deg\)/i);
        if (!match) {
            return null;
        }
        return parseFloat(match[1]);
    }

    function galleryMeterDegrees() {
        const modal = document.querySelector('modal-vote');
        if (!modal) {
            return null;
        }
        const arrow = modal.querySelector(
            '.modal-vote__exposure-meter .c-challenges-item__exposure__meter__arrow, ' +
            '.modal-vote-message__exposure-meter .c-challenges-item__exposure__meter__arrow, ' +
            '.c-challenges-item__exposure__meter__arrow'
        );
        return parseRotateDegrees(arrow);
    }

    function cardMeterDegrees(card) {
        const arrow = card.querySelector('.c-challenges-item__exposure__meter__arrow');
        return parseRotateDegrees(arrow);
    }

    function isFullDegrees(degrees) {
        return degrees != null && degrees >= FULL_DEGREES;
    }

    function galleryIsFull() {
        if (exposureFullVisible()) {
            return true;
        }
        return isFullDegrees(galleryMeterDegrees());
    }

    function spendRiskVisible() {
        const text = textOf(document.body).toLowerCase();
        const risky = [
            'use keys',
            'not enough keys',
            'buy keys',
            'spend coins',
            'not enough coins',
            'try again'
        ];
        // Active cards can show TURBO. Only stop when a blocking dialog asks
        // to spend keys, coins, or a paid Turbo retry, and the vote gallery is closed.
        if (document.querySelector('modal-vote')) {
            return false;
        }
        const dialog = document.querySelector('.modal, [class*="modal"], md-dialog, .md-dialog-container');
        if (!dialog) {
            return false;
        }
        const dialogText = textOf(dialog).toLowerCase();
        return risky.some(phrase => dialogText.includes(phrase) || text.includes(phrase));
    }

    function greetingOverlay() {
        const overlay = document.querySelector('modal-vote .modal-vote__greeting');
        return overlay && visible(overlay) ? overlay : null;
    }

    function greetingVisible() {
        if (greetingOverlay()) {
            return true;
        }
        return [...document.querySelectorAll('modal-vote div, modal-vote button')]
            .some(el => visible(el) && /^let'?s go$/i.test(textOf(el)));
    }

    function letsGoButton() {
        return [...document.querySelectorAll('modal-vote div, modal-vote button')]
            .find(el => visible(el) && /^let'?s go$/i.test(textOf(el))) || null;
    }

    function submitButton() {
        return document.querySelector('modal-vote .modal-vote__submit--s--');
    }

    function keepVotingButton() {
        return [...document.querySelectorAll('modal-vote .modal-vote__btn--s--, modal-vote .actions div')]
            .find(el => /^keep voting$/i.test(textOf(el))) || null;
    }

    function imDoneButton() {
        return [...document.querySelectorAll('modal-vote .modal-vote__btn--blue, modal-vote .actions div')]
            .find(el => /^i['’]m done$/i.test(textOf(el))) || null;
    }

    function greatButton() {
        return [...document.querySelectorAll('modal-vote .modal-vote__btn--blue, modal-vote .actions div')]
            .find(el => /^great$/i.test(textOf(el))) || null;
    }

    function exposureFullVisible() {
        const modal = document.querySelector('modal-vote');
        return !!(modal && /exposure bonus is full/i.test(textOf(modal)));
    }

    function notFullPromptVisible() {
        const modal = document.querySelector('modal-vote');
        return !!(modal && /exposure bonus is not full/i.test(textOf(modal)));
    }

    function voteModal() {
        return document.querySelector('modal-vote');
    }

    function votingStartsSoonVisible() {
        const modal = voteModal();
        if (!modal) {
            return false;
        }
        const text = textOf(modal);
        return /voting starts soon/i.test(text) || /waiting for more players/i.test(text);
    }

    function votingStartsSoonCloseButton() {
        const modal = voteModal();
        if (!modal) {
            return null;
        }
        return [...modal.querySelectorAll('button, div, span, a')]
            .find(el => visible(el) && /^close$/i.test(textOf(el))) ||
            modal.querySelector('.modal-vote__close');
    }

    async function closeVotingStartsSoon() {
        const started = Date.now();
        while (voteModal() && Date.now() - started < 8000) {
            click(votingStartsSoonCloseButton());
            await sleep(300);
            if (!voteModal()) {
                return true;
            }
        }
        return !voteModal();
    }

    function unvotedPhotos() {
        return [...document.querySelectorAll('modal-vote .modal-vote__photo')]
            .filter(photo => !photo.classList.contains('voted'));
    }

    async function dismissGreeting() {
        const started = Date.now();
        while (greetingVisible() && Date.now() - started < 10000) {
            const overlay = greetingOverlay();
            const btn = letsGoButton();
            click(overlay || btn);
            await sleep(350);
        }
        await waitFor(() => {
            const photo = document.querySelector('modal-vote .modal-vote__photo img, modal-vote .modal-vote__photo');
            return photo && !greetingVisible() ? photo : null;
        }, 10000);
        await sleep(400);
    }

    async function waitForGalleryMeter() {
        const started = Date.now();
        let last = null;
        let stable = 0;
        while (Date.now() - started < 10000) {
            const degrees = galleryMeterDegrees();
            if (degrees != null) {
                if (last != null && Math.abs(degrees - last) < 0.2) {
                    stable += 1;
                    if (stable >= 2) {
                        return degrees;
                    }
                } else {
                    stable = 0;
                }
                last = degrees;
            }
            await sleep(200);
        }
        return last;
    }

    async function finishContest(reason) {
        setStatus(`${state.contestName} · ${reason}`);

        const done = await waitFor(() => imDoneButton() || greatButton() || document.querySelector('.modal-vote__close'), 8000);
        if (imDoneButton()) {
            click(imDoneButton());
        } else if (greatButton()) {
            click(greatButton());
        } else if (document.querySelector('.modal-vote__close')) {
            click(document.querySelector('.modal-vote__close'));
        }

        await waitFor(() => !voteModal(), 10000);
        await sleep(500);
    }

    function loadedUnvotedPhotos() {
        return unvotedPhotos().filter(photo => {
            const img = photo.querySelector('img');
            return photo.querySelector('.b-loaded, .modal-vote__photo__img') &&
                img && img.naturalWidth > 40;
        });
    }

    async function waitForMeterAfterVote() {
        const started = Date.now();
        let last = galleryMeterDegrees();
        while (Date.now() - started < 700) {
            if (galleryIsFull()) {
                return true;
            }
            await sleep(80);
            const now = galleryMeterDegrees();
            if (last != null && now != null && Math.abs(now - last) >= 0.2) {
                return galleryIsFull();
            }
            if (now != null) {
                last = now;
            }
        }
        return galleryIsFull();
    }

    async function selectAllImages() {
        const first = await waitFor(() => {
            const loaded = loadedUnvotedPhotos();
            return loaded.length ? loaded : null;
        }, 15000);

        if (!first) {
            throw new Error('No vote photos found');
        }

        const started = Date.now();
        let votedAny = false;
        while (!state.stopRequested && Date.now() - started < 120000) {
            if (galleryIsFull()) {
                return votedAny;
            }

            const photos = loadedUnvotedPhotos();
            if (!photos.length) {
                const remaining = unvotedPhotos();
                if (!remaining.length) {
                    break;
                }
                remaining[0].scrollIntoView({ block: 'center', inline: 'nearest' });
                await sleep(250);
                continue;
            }

            for (const photo of photos) {
                if (state.stopRequested || galleryIsFull()) {
                    return votedAny;
                }
                photo.scrollIntoView({ block: 'center', inline: 'nearest' });
                const target = photo.querySelector('.modal-vote__photo__vote--s--') || photo;
                click(target);
                await waitFor(() => photo.classList.contains('voted'), 2500);
                votedAny = true;
                if (await waitForMeterAfterVote()) {
                    return votedAny;
                }
            }

            await sleep(200);
        }

        if (!votedAny && !state.stopRequested && !galleryIsFull()) {
            throw new Error('No vote photos found');
        }
        return votedAny;
    }

    async function submitVotes() {
        const submit = await waitFor(() => {
            const btn = submitButton();
            return btn && btn.classList.contains('on') ? btn : null;
        }, 8000);

        if (!submit) {
            throw new Error('SUBMIT VOTES did not become available');
        }

        click(submit);
        await waitFor(
            () => notFullPromptVisible() || exposureFullVisible() || keepVotingButton() || imDoneButton() || greatButton(),
            15000
        );
        await sleep(400);
    }

    async function voteOneContest(card) {
        state.contestName = cardTitle(card);
        state.batch = 0;
        setStatus(statusLine());

        const voteBtn = voteButtonForCard(card);
        if (!voteBtn) {
            throw new Error(`VOTE button missing for ${state.contestName}`);
        }

        card.scrollIntoView({ block: 'center' });
        await sleep(250);
        click(voteBtn);

        const modal = await waitFor(() => voteModal(), 12000);
        if (!modal) {
            if (spendRiskVisible()) {
                throw new Error('Stopped: voting opened a screen that may spend keys, coins, or Turbo');
            }
            throw new Error(`Vote gallery did not open for ${state.contestName}`);
        }

        await waitFor(
            () => votingStartsSoonVisible() || greetingVisible() || document.querySelector('modal-vote .modal-vote__photo'),
            8000
        );
        if (votingStartsSoonVisible()) {
            setStatus(`${state.contestName} · voting starts soon`);
            await closeVotingStartsSoon();
            return;
        }
        await dismissGreeting();
        await waitForGalleryMeter();

        if (galleryIsFull() || isFullDegrees(cardMeterDegrees(card))) {
            await finishContest('meter already full');
            return;
        }

        while (!state.stopRequested) {
            if (spendRiskVisible()) {
                throw new Error('Stopped: a spend or Turbo prompt appeared');
            }

            state.batch += 1;
            setStatus(statusLine());

            await selectAllImages();
            if (state.stopRequested) {
                break;
            }

            if (galleryIsFull() || exposureFullVisible() || greatButton()) {
                if (!greatButton() && submitButton() && submitButton().classList.contains('on')) {
                    try {
                        await submitVotes();
                    } catch (err) {
                        // Full overlay can replace SUBMIT VOTES with GREAT.
                    }
                }
                await finishContest('exposure full');
                return;
            }

            await submitVotes();

            if (exposureFullVisible() || galleryIsFull()) {
                await finishContest('exposure full');
                return;
            }

            const keep = await waitFor(() => keepVotingButton(), 8000);
            if (!keep) {
                if (imDoneButton() || greatButton()) {
                    await finishContest(galleryIsFull() ? 'exposure full' : 'voting ended');
                    return;
                }
                throw new Error('KEEP VOTING did not appear');
            }

            click(keep);
            await waitFor(() => document.querySelector('modal-vote .modal-vote__photo') && !keepVotingButton(), 12000);
            await waitFor(
                () => votingStartsSoonVisible() || greetingVisible() || document.querySelector('modal-vote .modal-vote__photo'),
                8000
            );
            if (votingStartsSoonVisible()) {
                setStatus(`${state.contestName} · voting starts soon`);
                await closeVotingStartsSoon();
                return;
            }
            await dismissGreeting();
            await waitForGalleryMeter();
            await sleep(400);

            if (galleryIsFull()) {
                await finishContest('exposure full');
                return;
            }
        }

        // User pressed Stop: submit any selected votes if needed, then I'M DONE.
        if (voteModal()) {
            if (submitButton() && submitButton().classList.contains('on') && !notFullPromptVisible()) {
                try {
                    await submitVotes();
                } catch (err) {
                    // Fall through to the done/close path.
                }
            }
            await finishContest('stopped');
        }
    }

    function setButtonsDisabled(disabled) {
        document.querySelectorAll('.' + BTN_CLASS).forEach(btn => {
            btn.disabled = disabled;
        });
    }

    async function runQueue(cards) {
        if (state.running) {
            return;
        }

        state.running = true;
        state.stopRequested = false;
        state.queue = cards.slice();
        setButtonsDisabled(true);
        ensureStatus();

        try {
            for (const card of state.queue) {
                if (state.stopRequested) {
                    break;
                }
                if (!document.body.contains(card)) {
                    continue;
                }
                await voteOneContest(card);
            }
            setStatus(state.stopRequested ? 'Stopped' : 'Auto vote finished');
            await sleep(1600);
        } catch (err) {
            setStatus(err && err.message ? err.message : 'Auto vote stopped');
            if (voteModal()) {
                await finishContest('error');
            }
            await sleep(2400);
        } finally {
            state.running = false;
            state.stopRequested = false;
            state.queue = [];
            state.contestName = '';
            state.batch = 0;
            setButtonsDisabled(false);
            hideStatus();
            placeButtons();
        }
    }

    function robotIcon() {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'gsav-robot');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('aria-hidden', 'true');
        svg.innerHTML = '<path d="M8 1.2a.8.8 0 0 1 .8.8v.7h1.5A2.7 2.7 0 0 1 13 5.4v5.1A2.7 2.7 0 0 1 10.3 13H5.7A2.7 2.7 0 0 1 3 10.5V5.4A2.7 2.7 0 0 1 5.7 2.7h1.5V2A.8.8 0 0 1 8 1.2zm-2.1 5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm4.2 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM5.6 10.1h4.8v1.1H5.6z"/>';
        return svg;
    }

    function makeButton(label, extraClass) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = BTN_CLASS + (extraClass ? ' ' + extraClass : '');
        btn.appendChild(robotIcon());
        const text = document.createElement('span');
        text.textContent = label;
        btn.appendChild(text);
        return btn;
    }

    function placeCardButtons() {
        contestCards().forEach(card => {
            const voteBtn = voteButtonForCard(card);
            if (!voteBtn) {
                return;
            }

            const host = voteBtn.closest('app-active-challenge-action-button-component') || voteBtn;
            const row = host.parentElement;
            if (!row || row.querySelector(':scope > .' + BTN_CLASS)) {
                return;
            }

            const btn = makeButton('VOTE');
            btn.setAttribute('aria-label', 'Robot vote');
            btn.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                runQueue([card]);
            });
            host.insertAdjacentElement('beforebegin', btn);
        });
        layoutMobileCardActions();
    }

    function layoutMobileCardActions() {
        contestCards().forEach(card => {
            const mobile = card.querySelector('challenges-item-mobile, .c-challenges-item-mobile');
            if (!mobile) {
                return;
            }

            const line2 = mobile.querySelector('.c-challenges-item-mobile__info-line2');
            const row = mobile.querySelector('.c-challenges-item-mobile__exposure .gs-d-f') ||
                mobile.querySelector('.gsav-mobile-actions');
            if (!line2 || !row) {
                return;
            }

            row.classList.add('gsav-mobile-actions');
            if (row.previousElementSibling !== line2) {
                line2.insertAdjacentElement('afterend', row);
            }
        });
    }

    function layoutFillAllBox() {
        const box = fillAllBox();
        const fillAll = fillAllHost();
        const btn = document.querySelector('.' + ALL_BTN_CLASS);
        if (!box || !fillAll || !btn) {
            return;
        }

        restoreMobileFillAllLabel(fillAll);
        box.classList.add('gsav-fill-all-ready');
        if (fillAll.parentElement !== box) {
            box.appendChild(fillAll);
        }
        if (btn.parentElement !== box || btn.nextElementSibling !== fillAll) {
            box.insertBefore(btn, fillAll);
        }

        document.querySelectorAll('.gsav-all-fallback').forEach(wrap => wrap.remove());
    }

    function placeAllButton() {
        if (document.querySelector('.' + ALL_BTN_CLASS)) {
            layoutFillAllBox();
            return;
        }

        const fillAll = fillAllHost();
        const btn = makeButton('VOTE ALL', ALL_BTN_CLASS);
        btn.setAttribute('aria-label', 'Robot vote all');
        btn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const cards = contestCards().filter(card => voteButtonForCard(card));
            runQueue(cards);
        });

        if (fillAll) {
            const box = fillAllBox() ||
                fillAll.closest('.c-challenges-item__exposure__fill-all') ||
                fillAll.closest('.my-challenges-mobile-autofill');
            if (box) {
                box.classList.add('gsav-fill-all-ready');
                if (fillAll.parentElement !== box) {
                    box.appendChild(fillAll);
                }
                box.insertBefore(btn, fillAll);
                layoutFillAllBox();
                return;
            }

            fillAll.insertAdjacentElement('beforebegin', btn);
            return;
        }

        const first = contestCards()[0];
        if (first) {
            const wrap = document.createElement('div');
            wrap.className = 'gsav-all-fallback';
            wrap.style.cssText = 'display:flex;justify-content:center;margin:8px 12px 0;';
            wrap.appendChild(btn);
            first.parentElement.insertBefore(wrap, first);
        }
    }

    function placeButtons() {
        if (!isActiveTab()) {
            return;
        }
        installStyles();
        placeCardButtons();
        placeAllButton();
    }

    function boot() {
        ensureStatus();
        placeButtons();

        const observer = new MutationObserver(() => {
            placeButtons();
        });
        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
