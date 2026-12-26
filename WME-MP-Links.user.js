// ==UserScript==
// @name         WME MP Links
// @namespace    https://github.com/
// @version      1.0.4-beta.1
// @description  Creates clickable links for any web URLs found on MPs.
// @author       Thynamelessone
// @match        https://www.waze.com/*editor*
// @match        https://beta.waze.com/*editor*
// @exclude      https://www.waze.com/*user/*editor/*
// @grant        none
// @require      https://greasyfork.org/scripts/24851-wazewrap/code/WazeWrap.js
// @downloadURL  https://github.com/Thynamelessone/WME-MP-Links/raw/refs/heads/main/WME-MP-Links.user.js
// @updateURL    https://github.com/Thynamelessone/WME-MP-Links/raw/refs/heads/main/WME-MP-Links.user.js
// ==/UserScript==

(function () {
    'use strict';

    const SCRIPT_ID = "WME-MP-Links";
    const SCRIPT_NAME = "WME MP Links";
    const updateMessage = "Performance Improvements";

    const URL_REGEX_TEST = /(?:https?:\/\/|www\.)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s<"'`;,]*)?/i;
    const URL_REGEX_MATCH = /(?:https?:\/\/|www\.)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s<"'`;,]*)?/gi;
    const SKIP_TAGS = new Set(['A', 'BUTTON', 'SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'SELECT', 'CODE', 'PRE']);
    const TAB_TARGET_NAME = 'wme_shared_external_tab';

    let sharedWindowRef = null;
    let scanTimeout = null;
    let isApplyingLinks = false;
    const observedRoots = new WeakSet();
    const processedNodes = new WeakSet();

    function openInSharedTab(url) {
        const targetUrl = url.startsWith('www.') ? `https://${url}` : url;
        if (!sharedWindowRef || sharedWindowRef.closed) {
            sharedWindowRef = window.open(targetUrl, TAB_TARGET_NAME);
        } else {
            sharedWindowRef.location.href = targetUrl;
            sharedWindowRef.focus();
        }
    }

    function shouldSkipElement(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
        if (SKIP_TAGS.has(el.tagName)) return true;
        if (el.isContentEditable) return true;
        if (el.classList && el.classList.contains('wme-mp-link')) return true;
        if (el.closest && el.closest('a, [contenteditable="true"], .wme-mp-link')) return true;
        return false;
    }

    function linkifyNode(node) {
        if (
            node.nodeType !== Node.TEXT_NODE ||
            processedNodes.has(node) ||
            !node.nodeValue ||
            !URL_REGEX_TEST.test(node.nodeValue)
        ) {
            return;
        }

        const parent = node.parentElement;
        if (!parent || shouldSkipElement(parent)) return;

        const text = node.nodeValue;
        const fragment = document.createDocumentFragment();
        let lastIdx = 0;
        let matched = false;

        text.replace(URL_REGEX_MATCH, (match, offset) => {
            matched = true;
            if (offset > lastIdx) {
                fragment.appendChild(document.createTextNode(text.slice(lastIdx, offset)));
            }

            const anchor = document.createElement('a');
            anchor.className = 'wme-mp-link';
            anchor.href = match.startsWith('www.') ? `https://${match}` : match;
            anchor.textContent = match;
            anchor.rel = 'noopener noreferrer';
            anchor.style.cssText = 'color:#33a3dc;text-decoration:underline;font-weight:bold;cursor:pointer;';

            anchor.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openInSharedTab(match);
            });

            fragment.appendChild(anchor);
            lastIdx = offset + match.length;
        });

        if (!matched) {
            processedNodes.add(node);
            return;
        }

        if (lastIdx < text.length) {
            fragment.appendChild(document.createTextNode(text.slice(lastIdx)));
        }

        parent.replaceChild(fragment, node);
    }

    function walkAndLinkify(root) {
        if (!root || isApplyingLinks) return;
        observeRoot(root);

        isApplyingLinks = true;
        try {
            const walker = document.createTreeWalker(
                root,
                NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
                {
                    acceptNode(node) {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            if (shouldSkipElement(node)) return NodeFilter.FILTER_REJECT;
                            return NodeFilter.FILTER_SKIP;
                        }
                        if (processedNodes.has(node)) return NodeFilter.FILTER_REJECT;
                        return URL_REGEX_TEST.test(node.nodeValue || '')
                            ? NodeFilter.FILTER_ACCEPT
                            : NodeFilter.FILTER_SKIP;
                    }
                }
            );

            const textNodes = [];
            let currentNode;
            while ((currentNode = walker.nextNode())) {
                if (currentNode.nodeType === Node.TEXT_NODE) {
                    textNodes.push(currentNode);
                } else if (currentNode.shadowRoot) {
                    walkAndLinkify(currentNode.shadowRoot);
                }
            }

            for (let i = 0; i < textNodes.length; i++) {
                linkifyNode(textNodes[i]);
            }
        } finally {
            isApplyingLinks = false;
        }
    }

    function scanForLinks() {
        if (isApplyingLinks) return;

        const selectors = [
            '#sidebarContent',
            '.problem-detail',
            '.map-problem-detail',
            '.modal-content',
            '.edit-panel',
            '.closure-detail'
        ];

        const targets = new Set();
        for (const selector of selectors) {
            document.querySelectorAll(selector).forEach((el) => targets.add(el));
        }

        targets.forEach(walkAndLinkify);
    }

    function scheduleScan() {
        if (isApplyingLinks) return;
        if (scanTimeout) clearTimeout(scanTimeout);
        scanTimeout = setTimeout(scanForLinks, 300);
    }

    function observeRoot(root) {
        if (!root || observedRoots.has(root)) return;
        observedRoots.add(root);

        const observer = new MutationObserver((mutations) => {
            if (isApplyingLinks) return;
            for (let i = 0; i < mutations.length; i++) {
                const m = mutations[i];
                if (m.target && shouldSkipElement(m.target.nodeType === Node.ELEMENT_NODE ? m.target : m.target.parentElement)) {
                    continue;
                }
                if (m.addedNodes.length > 0 || m.type === 'characterData') {
                    scheduleScan();
                    break;
                }
            }
        });

        observer.observe(root, {
            childList: true,
            subtree: true,
            characterData: true
        });
    }

    async function initialise() {
        try {
            if (typeof getWmeSdk !== "function") throw new Error("WME SDK is unavailable.");
            const wmeSdk = getWmeSdk({ scriptId: SCRIPT_ID, scriptName: SCRIPT_NAME });
            if (!wmeSdk.State.isReady()) {
                await wmeSdk.Events.once({ eventName: "wme-ready" });
            }
            if (typeof WazeWrap !== 'undefined' && WazeWrap.Interface) {
                WazeWrap.Interface.ShowScriptUpdate(SCRIPT_NAME, GM_info.script.version, updateMessage);
            }

            const targetNode = document.querySelector('#sidebarContent') || document.getElementById('app-container') || document.body;
            observeRoot(targetNode);
            scanForLinks();
        } catch (error) {
            console.error(`[${SCRIPT_NAME}] Initialisation failed.`, error);
        }
    }

    if (window.SDK_INITIALIZED && typeof window.SDK_INITIALIZED.then === "function") {
        window.SDK_INITIALIZED.then(initialise);
    }
})();