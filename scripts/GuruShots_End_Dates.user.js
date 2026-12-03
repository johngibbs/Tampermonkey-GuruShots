// ==UserScript==
// @name         GuruShots End Dates
// @namespace    gurushots-enddate
// @version      2.4.1
// @match        https://gurushots.com/*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const processed = new WeakSet();

    function roundToNearestMinute(date) {

        const rounded = new Date(date);

        if (rounded.getSeconds() >= 30) {
            rounded.setMinutes(rounded.getMinutes() + 1);
        }

        rounded.setSeconds(0);
        rounded.setMilliseconds(0);

        return rounded;
    }

    function formatDate(date, includeTime = true) {

        const dow = date.toLocaleString([], {
            weekday: 'short'
        });

        const month = date.toLocaleString([], {
            month: 'short'
        });

        const day = String(date.getDate()).padStart(2, '0');

        if (!includeTime) {
            return {
                line1: `Ends ${dow}`,
                line2: `${month} ${day}`
            };
        }

        const hh = String(date.getHours()).padStart(2, '0');
        const mm = String(date.getMinutes()).padStart(2, '0');

        return {
            line1: `Ends ${dow}`,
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
                formatDate(endDate, true)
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
                    formatDate(endDate, false)
                );

                processed.add(el);
            });
    }

    function update() {
        processTimers();
        processDays();
    }

    update();

    new MutationObserver(update).observe(
        document.body,
        {
            childList: true,
            subtree: true
        }
    );

})();