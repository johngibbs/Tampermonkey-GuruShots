// ==UserScript==
// @name         GuruShots Challenge Times
// @namespace    gurushots-challenge-times
// @version      2.6.4
// @match        https://gurushots.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const processed = new WeakSet();

    // Challenge times from intercepted API responses, keyed by normalized title.
    // Values look like: { startMs?: number, closeMs?: number }
    const challengesByTitle = new Map();

    function normalizeTitle(title) {
        return String(title || '')
            .replace(/^["'\s]+|["'\s]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    function roundToNearestMinute(date) {

        const rounded = new Date(date);

        if (rounded.getSeconds() >= 30) {
            rounded.setMinutes(rounded.getMinutes() + 1);
        }

        rounded.setSeconds(0);
        rounded.setMilliseconds(0);

        return rounded;
    }

    function formatDate(date, includeTime = true, verb = 'Ends') {

        const dow = date.toLocaleString([], {
            weekday: 'short'
        });

        const month = date.toLocaleString([], {
            month: 'short'
        });

        const day = String(date.getDate());

        if (!includeTime) {
            return {
                line1: `${verb} ${dow}`,
                line2: `${month} ${day}`
            };
        }

        const hh = String(date.getHours()).padStart(2, '0');
        const mm = String(date.getMinutes()).padStart(2, '0');

        return {
            line1: `${verb} ${dow}`,
            line2: `${month} ${day}, ${hh}${mm}`
        };
    }

    const END_CLASS = 'gsct-end';

    function applyTwoLineDisplay(element, dateInfo) {

        element.innerHTML = `
            <div style="
                line-height:1.15;
                font-size:13px;
                color:#ffffff;
                font-weight:400;
                text-align:center;
            ">
                <div>${dateInfo.line1}</div>
                <div>${dateInfo.line2}</div>
            </div>
        `;

        element.style.color = '#ffffff';
        element.style.fontWeight = '400';
    }

    function installEndTimeStyles() {

        if (document.getElementById('gsct-styles')) {
            return;
        }

        const style = document.createElement('style');
        style.id = 'gsct-styles';
        style.textContent = `
            .${END_CLASS} {
                display: block;
                flex: 1 0 100%;
                width: 100%;
                margin-top: 2px;
                line-height: 1.15;
                font-size: 12px;
                font-weight: 400;
                color: #ffffff;
                text-align: center;
                white-space: normal;
                text-shadow: 0 0 8px #000;
                pointer-events: none;
            }

            gs-timer:has(> .${END_CLASS}),
            .c-challenges-item__title__days:has(> .${END_CLASS}) {
                flex-wrap: wrap;
                height: auto;
                max-height: none;
                white-space: normal;
            }

            /* Active tab countdown only. Desktop cards use
               gs-timer.c-challenges-item__title__timer; the mobile Active
               list uses gs-timer inside .c-challenges-item-mobile__days_left.
               "N DAYS LEFT", ENDED, Discover, Upcoming, and circle timers
               do not match. The end-time label keeps font-weight 400. */
            gs-timer.c-challenges-item__title__timer,
            gs-timer.c-challenges-item__title__timer > span,
            .c-challenges-item-mobile__days_left > gs-timer,
            .c-challenges-item-mobile__days_left > gs-timer > span {
                font-weight: 700;
            }
        `;

        (document.head || document.documentElement).appendChild(style);
    }

    function endTimeLabel(host, position) {
        if (position === 'after') {
            const next = host.nextElementSibling;
            return next && next.classList.contains(END_CLASS) ? next : null;
        }

        return host.querySelector(':scope > .' + END_CLASS);
    }

    // Discover renders gs-timer as a 1%-wide table cell and recompiles its
    // contents every second. A label inside that cell crowds out the countdown.
    // Leave those timers untouched and put the end time after them. Overlay
    // badges (Active Challenges) are absolutely positioned, so the label has
    // to stay inside the badge or it leaves the photo.
    function placeEndTimeOutside(timer) {
        if (
            timer.classList.contains('c-challenges-item__title__days_left') ||
            timer.closest('.c-challenges-item__title')
        ) {
            return false;
        }

        // Circle timers are a nest of digit spans. Keep the label inside that
        // widget so it does not break the ring layout.
        if (timer.querySelector('span span')) {
            return false;
        }

        return true;
    }

    // Leave the site's countdown (or "N DAYS LEFT") in place and add the
    // end time beside it. ng-non-bindable keeps a later compile from binding
    // the label.
    function appendEndTime(host, dateInfo, exact, position) {

        installEndTimeStyles();

        let label = endTimeLabel(host, position);

        if (!label) {
            label = document.createElement('div');
            label.className = END_CLASS;
            label.setAttribute('ng-non-bindable', '');

            if (position === 'after') {
                host.insertAdjacentElement('afterend', label);
            } else {
                host.appendChild(label);
            }
        }

        if (exact) {
            label.dataset.gsctExact = '1';
        }

        label.innerHTML = `
            <div>${dateInfo.line1}</div>
            <div>${dateInfo.line2}</div>
        `;

        return label;
    }

    function unixSecondsToMs(value) {
        const ms = Number(value) * 1000;
        return Number.isFinite(ms) ? ms : null;
    }

    function rememberChallenges(payload) {
        if (!payload || typeof payload !== 'object') {
            return false;
        }

        const items = Array.isArray(payload.items)
            ? payload.items
            : Array.isArray(payload)
                ? payload
                : [];

        let added = 0;

        items.forEach(item => {
            if (!item) {
                return;
            }

            const key = normalizeTitle(item.title);

            if (!key) {
                return;
            }

            const startMs = item.start_time == null ? null : unixSecondsToMs(item.start_time);
            const closeMs = item.close_time == null ? null : unixSecondsToMs(item.close_time);

            if (startMs == null && closeMs == null) {
                return;
            }

            const existing = challengesByTitle.get(key) || {};

            if (startMs != null) {
                existing.startMs = startMs;
            }

            if (closeMs != null) {
                existing.closeMs = closeMs;
            }

            challengesByTitle.set(key, existing);
            added += 1;
        });

        return added > 0;
    }

    function ingestApiText(text) {
        try {
            const data = JSON.parse(text);
            if (rememberChallenges(data)) {
                update();
            }
        } catch (err) {
            // Ignore non-JSON or unexpected payloads.
        }
    }

    function installNetworkHooks() {
        const originalFetch = window.fetch;

        if (typeof originalFetch === 'function') {
            window.fetch = async function (...args) {
                const response = await originalFetch.apply(this, args);
                try {
                    const url = String(
                        args[0] && args[0].url != null ? args[0].url : args[0] || ''
                    );
                    if (url.includes('/rest/get_member_challenges')) {
                        response.clone().text().then(ingestApiText);
                    }
                } catch (err) {
                    // Keep site fetch behavior intact.
                }
                return response;
            };
        }

        const originalOpen = XMLHttpRequest.prototype.open;
        const originalSend = XMLHttpRequest.prototype.send;

        XMLHttpRequest.prototype.open = function (method, url, ...rest) {
            this.__gsUrl = String(url || '');
            return originalOpen.call(this, method, url, ...rest);
        };

        XMLHttpRequest.prototype.send = function (...args) {
            this.addEventListener('load', () => {
                try {
                    if (
                        this.__gsUrl &&
                        this.__gsUrl.includes('/rest/get_member_challenges') &&
                        typeof this.responseText === 'string'
                    ) {
                        ingestApiText(this.responseText);
                    }
                } catch (err) {
                    // Ignore hook failures.
                }
            });
            return originalSend.apply(this, args);
        };
    }

    function readCountdown(timer) {

        // Active Challenges renders three direct spans: hours, minutes, seconds.
        // Nested circle timers have more than three spans, so ignore those here
        // and parse their visible text instead.
        const spans = [...timer.children].filter(el => el.tagName === 'SPAN');

        if (spans.length === 3) {
            const raw = spans.map(span => span.textContent).join(' ');

            // Angular may insert the element before the digits render.
            if (!/\d/.test(raw)) {
                return null;
            }

            return {
                hours: parseInt(spans[0].textContent, 10) || 0,
                minutes: parseInt(spans[1].textContent, 10) || 0,
                seconds: parseInt(spans[2].textContent, 10) || 0
            };
        }

        const text = [...timer.childNodes]
            .filter(node => !(
                node.nodeType === 1 &&
                node.classList &&
                node.classList.contains(END_CLASS)
            ))
            .map(node => node.textContent)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();

        // Discover: "01h 20m 41s". Circle timers: "01 hr : 20 min : 41 sec".
        const match = text.match(/(\d+)h\s+(\d+)m\s+(\d+)s/i) ||
            text.match(/(\d+)\s*h(?:r|ours?)?\s*[:\s]\s*(\d+)\s*m(?:in|inutes?)?\s*[:\s]\s*(\d+)\s*s(?:ec|econds?)?/i);

        if (!match) {
            return null;
        }

        return {
            hours: parseInt(match[1], 10) || 0,
            minutes: parseInt(match[2], 10) || 0,
            seconds: parseInt(match[3], 10) || 0
        };
    }

    function challengeTitleKey(card) {
        const titleEl = card && card.querySelector('.gs-challenge__title');
        return normalizeTitle(titleEl && titleEl.textContent);
    }

    function processTimers() {

        document.querySelectorAll('gs-timer').forEach(timer => {

            const position = placeEndTimeOutside(timer) ? 'after' : 'inside';

            if (endTimeLabel(timer, position)) {
                return;
            }

            const remaining = readCountdown(timer);

            if (!remaining) {
                return;
            }

            const { hours, minutes, seconds } = remaining;

            const endDate = roundToNearestMinute(
                new Date(
                    Date.now() +
                    (
                        hours * 3600 +
                        minutes * 60 +
                        seconds
                    ) * 1000
                )
            );

            appendEndTime(
                timer,
                formatDate(endDate, true, 'Ends'),
                true,
                position
            );
        });
    }

    function processDays() {

        document
            .querySelectorAll('.c-challenges-item__title__days')
            .forEach(el => {

                if (endTimeLabel(el, 'inside')) {
                    return;
                }

                const match = el.textContent.match(/(\d+)/);

                if (!match) {
                    return;
                }

                const days = parseInt(match[1], 10);

                const endDate = roundToNearestMinute(
                    new Date(
                        Date.now() +
                        days * 86400 * 1000
                    )
                );

                appendEndTime(
                    el,
                    formatDate(endDate, false, 'Ends'),
                    false,
                    'inside'
                );
            });
    }

    // Discover open challenges with >3 days left render plain "N DAYS LEFT"
    // instead of gs-timer. Prefer API close_time; fall back to the day count.
    function processOpenDaysLeft() {

        document.querySelectorAll('li.days_left').forEach(li => {

            if (li.querySelector('gs-timer')) {
                return;
            }

            const labelEl = [...li.querySelectorAll('div')].find(el => {
                if (el.classList.contains(END_CLASS) || el.closest('.' + END_CLASS)) {
                    return false;
                }

                const text = el.textContent || '';
                return /days\s+left/i.test(text) ||
                    !!el.querySelector(':scope > .' + END_CLASS);
            });

            if (!labelEl) {
                return;
            }

            const card = li.closest('gs-challenge');
            const key = challengeTitleKey(card);
            const info = key ? challengesByTitle.get(key) : null;
            const hasExactClose = !!(info && info.closeMs != null);
            // Sibling of the days line, so that line's own text is never rewritten.
            const existing = endTimeLabel(labelEl, 'after');
            const alreadyFinal = !!(existing && existing.dataset.gsctExact === '1');

            // Skip only when we already applied an exact API close time.
            // Provisional day-count labels can be upgraded once close_time arrives.
            if (alreadyFinal || (existing && !hasExactClose)) {
                return;
            }

            let endDate = null;
            let includeTime = true;

            if (hasExactClose) {
                endDate = roundToNearestMinute(new Date(info.closeMs));
            } else {
                const match = labelEl.textContent.match(/(\d+)\s*days\s+left/i) ||
                    labelEl.textContent.match(/(\d+)/);

                if (!match || /Ends\s+/i.test(labelEl.textContent || '')) {
                    return;
                }

                const days = parseInt(match[1], 10);
                endDate = roundToNearestMinute(
                    new Date(Date.now() + days * 86400 * 1000)
                );
                includeTime = false;
            }

            appendEndTime(
                labelEl,
                formatDate(endDate, includeTime, 'Ends'),
                hasExactClose,
                'after'
            );
        });
    }

    function processUpcomingStarts() {

        document.querySelectorAll('gs-challenge').forEach(card => {
            const startsEl = card.querySelector('.soon .starts, li.soon .starts, .starts');

            if (!startsEl || processed.has(startsEl)) {
                return;
            }

            const label = startsEl.textContent.replace(/\s+/g, ' ').trim();

            if (!/starts soon/i.test(label)) {
                return;
            }

            const key = challengeTitleKey(card);
            const info = key ? challengesByTitle.get(key) : null;

            if (!info || info.startMs == null) {
                return;
            }

            const startDate = roundToNearestMinute(new Date(info.startMs));

            applyTwoLineDisplay(
                startsEl,
                formatDate(startDate, true, 'Starts')
            );

            processed.add(startsEl);
        });
    }

    function update() {
        processTimers();
        processDays();
        processOpenDaysLeft();
        processUpcomingStarts();
    }

    function bootDomWatchers() {
        update();

        new MutationObserver(update).observe(
            document.documentElement,
            {
                childList: true,
                subtree: true
            }
        );
    }

    // Install fetch/XHR hooks as early as possible so challenge API responses
    // are captured before Angular finishes the first Discover/Upcoming load.
    installEndTimeStyles();
    installNetworkHooks();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootDomWatchers, {
            once: true
        });
    } else {
        bootDomWatchers();
    }

})();
