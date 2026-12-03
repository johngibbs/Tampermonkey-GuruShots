// ==UserScript==
// @name         GuruShots Challenge Times
// @namespace    gurushots-challenge-times
// @version      2.5.1
// @match        https://gurushots.com/*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const processed = new WeakSet();

    // Challenge start times from intercepted API responses, keyed by normalized title.
    const startTimesByTitle = new Map();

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

        const day = String(date.getDate()).padStart(2, '0');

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
            line2: `${month} ${day} ${hh}:${mm}`
        };
    }

    function applyTwoLineDisplay(element, dateInfo) {

        element.innerHTML = `
            <div style="
                line-height:1.15;
                font-size:13px;
                color:#ffffff;
                font-weight:bold;
                text-align:center;
            ">
                <div>${dateInfo.line1}</div>
                <div>${dateInfo.line2}</div>
            </div>
        `;

        element.style.color = '#ffffff';
        element.style.fontWeight = 'bold';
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
            if (!item || item.start_time == null) {
                return;
            }

            const key = normalizeTitle(item.title);

            if (!key) {
                return;
            }

            // API returns Unix seconds.
            const startMs = Number(item.start_time) * 1000;

            if (!Number.isFinite(startMs)) {
                return;
            }

            startTimesByTitle.set(key, startMs);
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

    function processTimers() {

        document.querySelectorAll('gs-timer').forEach(timer => {

            if (processed.has(timer)) {
                return;
            }

            let hours = 0;
            let minutes = 0;
            let seconds = 0;

            const spans = timer.querySelectorAll('span');

            if (spans.length >= 3) {

                // Active Challenges page format

                hours = parseInt(spans[0].textContent, 10) || 0;
                minutes = parseInt(spans[1].textContent, 10) || 0;
                seconds = parseInt(spans[2].textContent, 10) || 0;

            } else {

                // Discover page format
                // Example: "01h 20m 41s"

                const text = timer.textContent.trim();

                const match = text.match(
                    /(\d+)h\s+(\d+)m\s+(\d+)s/i
                );

                if (!match) {
                    return;
                }

                hours = parseInt(match[1], 10) || 0;
                minutes = parseInt(match[2], 10) || 0;
                seconds = parseInt(match[3], 10) || 0;
            }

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

            applyTwoLineDisplay(
                timer,
                formatDate(endDate, true, 'Ends')
            );

            processed.add(timer);
        });
    }

    function processDays() {

        document
            .querySelectorAll('.c-challenges-item__title__days')
            .forEach(el => {

                if (processed.has(el)) {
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

                applyTwoLineDisplay(
                    el,
                    formatDate(endDate, false, 'Ends')
                );

                processed.add(el);
            });
    }

    function processUpcomingStarts() {
        if (startTimesByTitle.size === 0) {
            return;
        }

        document.querySelectorAll('gs-challenge').forEach(card => {
            const startsEl = card.querySelector('.soon .starts, li.soon .starts, .starts');

            if (!startsEl || processed.has(startsEl)) {
                return;
            }

            const label = startsEl.textContent.replace(/\s+/g, ' ').trim();

            if (!/starts soon/i.test(label)) {
                return;
            }

            const titleEl = card.querySelector('.gs-challenge__title');
            const key = normalizeTitle(titleEl && titleEl.textContent);
            const startMs = startTimesByTitle.get(key);

            if (!startMs) {
                return;
            }

            const startDate = roundToNearestMinute(new Date(startMs));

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
        processUpcomingStarts();
    }

    installNetworkHooks();
    update();

    new MutationObserver(update).observe(
        document.body,
        {
            childList: true,
            subtree: true
        }
    );

})();
