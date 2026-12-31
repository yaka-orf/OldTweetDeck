let solveId = 0;
let solveCallbacks = {};
let solverErrored = false;
let ready = false;

// SOLVER_URL is replaced with the extension's own solver.html by injection.js.
// The Firefox build has no sandbox page, so it keeps using the hosted solver.
const OTD_REMOTE_SOLVER = "https://tweetdeck.dimden.dev/solver.html?6";
const OTD_IS_FIREFOX = navigator.userAgent.indexOf('Firefox') > -1;
const OTD_LOCAL_SOLVER = "SOLVER_URL";
let solverUsingRemote = OTD_IS_FIREFOX;
let otdSendInit = null;
let initTimer = null;

let solverIframe = document.createElement('iframe');
solverIframe.style.position = 'absolute';
solverIframe.width = '0px';
solverIframe.height = '0px';
solverIframe.style.border = 'none';
solverIframe.style.opacity = 0;
solverIframe.style.pointerEvents = 'none';
solverIframe.tabIndex = -1;
solverIframe.src = solverUsingRemote ? OTD_REMOTE_SOLVER : OTD_LOCAL_SOLVER;
let injectedBody = document.getElementById('injected-body');
if(injectedBody) injectedBody.appendChild(solverIframe);
else {
    let int = setInterval(() => {
        injectedBody = document.getElementById('injected-body');
        if(injectedBody) {
            clearInterval(int);
            injectedBody.appendChild(solverIframe);
        }
    }, 50);
}

function uuidV4() {
    const uuid = new Array(36);
    for (let i = 0; i < 36; i++) {
      uuid[i] = Math.floor(Math.random() * 16);
    }
    uuid[14] = 4; // set bits 12-15 of time-high-and-version to 0100
    uuid[19] = uuid[19] &= ~(1 << 2); // set bit 6 of clock-seq-and-reserved to zero
    uuid[19] = uuid[19] |= (1 << 3); // set bit 7 of clock-seq-and-reserved to one
    uuid[8] = uuid[13] = uuid[18] = uuid[23] = '-';
    return uuid.map((x) => x.toString(16)).join('');
}

async function readCryptoKey() {
    return new Promise((resolve, reject) => {
        let request = indexedDB.open("localforage");

        request.onerror = function(event) {
            reject(event);
        };

        request.onsuccess = function(event) {
            const db = event.target.result;

            // Open a transaction to access the keyvaluepairs object store
            if (db.objectStoreNames.contains('keyvaluepairs')) {
                const transaction = db.transaction(['keyvaluepairs'], 'readonly');
                const objectStore = transaction.objectStore('keyvaluepairs');
            
                objectStore.openCursor().onsuccess = function(event) {
                    const cursor = event.target.result;
                    if (cursor) {
                        // Check if the key matches the pattern
                        const key = cursor.key;
                        if (key.startsWith('device:rweb.dmCryptoKeys')) {
                            resolve(cursor.value);
                        }
                
                        // Move to the next entry
                        cursor.continue();
                    } else {
                        // No more entries, reject the promise
                        reject("No key found");
                    }
                };
            } else {
                reject("No key found");
            }
        };
    });
}

function findChallengeModuleInHtml(html) {
    let m = html.match(/\[((?:"[\w-]+",?)+)\]\.forEach\(function\(\w+\)\{var href="(https:\/\/abs\.twimg\.com\/[^"]+\/)"\+\w+\+"\.js";[^}]*?createElement\(['"]script['"]\)/);
    if(!m) return null;
    let names = m[1].match(/[\w-]+/g);
    if(!names || names.length !== 1) return null;
    return `${m[2]}${names[0]}.js`;
}

async function findChallengeModule(entryUrl, imports = {}) {
    let queue = [entryUrl];
    let seen = new Set();
    while(queue.length && seen.size < 30) {
        let url = queue.shift();
        url = imports[url] || url;
        if(seen.has(url)) continue;
        seen.add(url);
        let code = await fetch(url).then(res => res.text());
        if(code.includes('x-client-transaction-id')) {
            let m = code.match(/import\(["'`](\.{1,2}\/[\w\/-]+\.js)["'`]\)\.then\(\(?(\w+)\)?=>\2\.default\(\)\)/);
            if(m) return new URL(m[1], url).href;
        }
        for(let imp of code.matchAll(/from\s*["'`](\.{1,2}\/[\w\/-]+\.js)["'`]/g)) {
            queue.push(new URL(imp[1], url).href);
        }
    }
    return null;
}

function startInitRetries() {
    if(initTimer) {
        clearInterval(initTimer);
        initTimer = null;
    }
    if(!otdSendInit) return;
    let initTries = 0;
    initTimer = setInterval(() => {
        if(ready || solverErrored || ++initTries > 20) {
            clearInterval(initTimer);
            initTimer = null;
            return;
        }
        if(otdSendInit) otdSendInit();
    }, 1000);
}

function fallbackToRemoteSolver(reason) {
    if(solverUsingRemote || ready) return false;
    console.warn(`[OTD] ${reason}, falling back to the hosted solver`);
    solverUsingRemote = true;
    solverErrored = false;
    ready = false;
    if(initTimer) {
        clearInterval(initTimer);
        initTimer = null;
    }
    solverIframe.addEventListener('load', () => {
        if(!ready && !solverErrored) startInitRetries();
    }, { once: true });
    solverIframe.src = OTD_REMOTE_SOLVER;
    return true;
}

function waitForSolver(limitMs) {
    // The solver answers "ready" once init has run. Requests that arrive before
    // that used to fail and were never retried, which on a cold start left the
    // deck with no account and pushed it to the login screen.
    return new Promise(resolve => {
        if (ready || solverErrored) return resolve(ready);
        const started = Date.now();
        const timer = setInterval(() => {
            if (ready || solverErrored || Date.now() - started >= limitMs) {
                clearInterval(timer);
                resolve(ready);
            }
        }, 100);
    });
}

function solveChallengeOnce(path, method, timeoutMs) {
    return new Promise((resolve, reject) => {
        if(solverErrored) {
            reject('Solver errored');
            return;
        }
        let id = solveId++;
        solveCallbacks[id] = { resolve, reject, time: Date.now() };
        const post = () => {
            if(!solverIframe.contentWindow) return false;
            solverIframe.contentWindow.postMessage({ action: 'solve', id, path, method }, '*');
            return true;
        };
        if(!solverIframe.contentWindow) {
            solverIframe.addEventListener('load', () => { post(); }, { once: true });
        } else {
            post();
        }
        setTimeout(() => {
            if(solveCallbacks[id]) post();
        }, Math.floor(timeoutMs / 2));
        setTimeout(() => {
            if(solveCallbacks[id]) {
                solveCallbacks[id].reject('Solver timed out');
                delete solveCallbacks[id];
            }
        }, timeoutMs);
    });
}

// The bundled solver holds a solve request until its own init finishes (up to 20s
// inside solver.html), so an attempt must not give up before that.
const OTD_SOLVER_READY_WAIT_MS = 25000;
const OTD_SOLVE_ATTEMPTS = 3;
const OTD_SOLVE_ATTEMPT_MS = 8000;

async function solveChallenge(path, method) {
    if(!ready && !solverErrored) await waitForSolver(OTD_SOLVER_READY_WAIT_MS);
    let lastError = 'Solver timed out';
    for(let attempt = 1; attempt <= OTD_SOLVE_ATTEMPTS; attempt++) {
        if(solverErrored) throw new Error('Solver errored');
        try {
            return await solveChallengeOnce(path, method, OTD_SOLVE_ATTEMPT_MS);
        } catch(e) {
            lastError = e;
            if(String(e) === 'Solver errored') throw e;
            console.warn(`[OTD] challenge attempt ${attempt} failed (${e})`);
            await new Promise(resolve => setTimeout(resolve, 400 * attempt));
        }
    }
    throw lastError;
}

window.addEventListener('message', e => {
    if(e.source !== solverIframe.contentWindow) return;
    let data = e.data;
    if(!data || typeof data !== 'object') return;
    if(data.action === 'solved') {
        let { id, result } = data;
        if(solveCallbacks[id]) {
            solveCallbacks[id].resolve(result);
            delete solveCallbacks[id];
        }
    } else if(data.action === 'error') {
        let { id, error } = data;
        if(solveCallbacks[id]) {
            solveCallbacks[id].reject(error);
            delete solveCallbacks[id];
        }
    } else if(data.action === 'initError') {
        console.error('Solver init error:', data.error);
        if(!OTD_IS_FIREFOX && !solverUsingRemote) {
            fallbackToRemoteSolver(`local solver init failed (${data.error})`);
            return;
        }
        solverErrored = true;
        if(initTimer) {
            clearInterval(initTimer);
            initTimer = null;
        }
        for(let id in solveCallbacks) {
            solveCallbacks[id].reject('Solver errored');
            delete solveCallbacks[id];
        }
    } else if(data.action === 'ready') {
        ready = true;
        if(initTimer) {
            clearInterval(initTimer);
            initTimer = null;
        }
    }
});

(async () => {
    try {
        try {
            let cryptoKey = await readCryptoKey();
            if(cryptoKey) {
                localStorage.device_id = cryptoKey.deviceId;
            } else if(!localStorage.device_id) {
                localStorage.device_id = uuidV4();
            }
        } catch(e) {
            console.warn(`Error during device id generation:`, e);
            if(!localStorage.device_id) {
                localStorage.device_id = uuidV4();
            }
        }

        // Resolving the current bundle names needs a homepage fetch, which on a cold
        // start takes 30-60s because it competes with the deck's own bundles, and every
        // API call waits behind it. Remember the names together with the bundles so a
        // start within the TTL needs no network at all.
        const CACHE_KEY = 'OTDchallengeCache';
        const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
        let cached = null;
        try {
            cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
        } catch(e) {
            cached = null;
        }
        let initData, anims, verificationCode;
        const cacheWithinTtl = !!(cached && typeof cached === 'object' &&
            typeof cached.savedAt === 'number' && (Date.now() - cached.savedAt) < CACHE_TTL_MS &&
            typeof cached.verificationCode === 'string' && cached.verificationCode);
        const hasCachedVite = !!(cacheWithinTtl &&
            typeof cached.challengeUrl === 'string' &&
            cached.challengeUrl.startsWith('https://abs.twimg.com/'));
        const hasCachedWebpack = !!(cacheWithinTtl &&
            typeof cached.challengeData === 'string' && cached.challengeData &&
            typeof cached.vendorData === 'string' && cached.vendorData);
        if(hasCachedVite) {
            initData = cached.importMap
                ? { challengeUrl: cached.challengeUrl, importMap: cached.importMap }
                : { challengeUrl: cached.challengeUrl };
            anims = Array.isArray(cached.anims) ? cached.anims : [];
            verificationCode = cached.verificationCode;
            console.log(`Using the cached challenge module (${cached.challengeUrl})`);
        } else if(hasCachedWebpack) {
            initData = { challenge: cached.challengeData, vendor: cached.vendorData };
            anims = Array.isArray(cached.anims) ? cached.anims : [];
            verificationCode = cached.verificationCode;
            console.log(`Using the cached challenge data (${cached.challengeCode} / ${cached.vendorCode})`);
        } else {
            const homepageData = await fetch(`https://${location.hostname}/`).then(res => res.text());
            const dom = new DOMParser().parseFromString(homepageData, 'text/html');
            anims = Array.from(dom.querySelectorAll('svg[id^="loading-x"]')).map(svg => svg.outerHTML);
            const meta = dom.querySelector('meta[name="twitter-site-verification"]');
            verificationCode = meta ? meta.content : '';
            const vendorMatch = homepageData.match(/\/vendor\.(\w+)\.js"/);
            const entryMatch = homepageData.match(/https:\/\/abs\.twimg\.com\/[\w\/.-]+\/entry-client-[\w-]+\.js/);
            if(vendorMatch) {
                // webpack
                const vendorCode = vendorMatch[1];
                const challengePos = homepageData.match(/(\d+):"ondemand.s"/)[1];
                const challengeCode = homepageData.match(new RegExp(`${challengePos}:"(\\w+)"`))[1];
                const challengeData = await fetch(`https://abs.twimg.com/responsive-web/client-web/ondemand.s.${challengeCode}a.js`).then(res => res.text());
                console.log(`Successfully fetched challenge data (${challengeCode} / ${challengeData.length})`);
                const vendorData = await fetch(`https://abs.twimg.com/responsive-web/client-web/vendor.${vendorCode}.js`).then(res => res.text());
                console.log(`Successfully fetched vendor data (${vendorCode} / ${vendorData.length})`);
                initData = { challenge: challengeData, vendor: vendorData };
                try {
                    localStorage.setItem(CACHE_KEY, JSON.stringify({
                        savedAt: Date.now(), challengeCode, vendorCode, challengeData, vendorData, anims, verificationCode
                    }));
                } catch(e) {
                    console.warn('Could not cache the challenge data:', e);
                }
            } else if(entryMatch) {
                // vite
                const importMap = dom.querySelector('script[type="importmap"]')?.textContent || null;
                let imports = {};
                if(importMap) {
                    try {
                        const parsed = JSON.parse(importMap);
                        if(parsed && typeof parsed.imports === 'object' && parsed.imports) {
                            imports = parsed.imports;
                        }
                    } catch(e) {
                        console.warn('Could not parse challenge importmap:', e);
                    }
                }
                const challengeUrl = findChallengeModuleInHtml(homepageData) || await findChallengeModule(entryMatch[0], imports);
                if(!challengeUrl) throw new Error('Challenge module not found');
                console.log(`Found challenge module (${challengeUrl})`);
                initData = importMap ? { challengeUrl, importMap } : { challengeUrl };
                try {
                    localStorage.setItem(CACHE_KEY, JSON.stringify({
                        savedAt: Date.now(), challengeUrl, importMap, anims, verificationCode
                    }));
                } catch(e) {
                    console.warn('Could not cache the challenge data:', e);
                }
            } else {
                throw new Error('Unknown client');
            }
        }

        function sendInit() {
            if(!solverIframe.contentWindow) return;
            console.log('Sending init');
            solverIframe.contentWindow.postMessage({
                action: 'init',
                ...initData,
                anims,
                verificationCode,
            }, '*');
        }
        otdSendInit = sendInit;
        // The iframe may not have finished loading when init is first posted, and a
        // message sent to a frame that is still loading is lost. Keep re-sending until
        // the solver answers, otherwise a slow cold start leaves the solver uninitialised.
        startInitRetries();
        solverIframe.addEventListener('load', () => {
            if(!ready && !solverErrored) sendInit();
        });
        sendInit();
        // If the bundled solver never answers (a page CSP can refuse the
        // chrome-extension: frame, and a future X bundle can defeat the extraction),
        // switch this session over to the hosted solver instead of leaving the
        // extension without a challenge solver.
        if(!OTD_IS_FIREFOX) {
            setTimeout(() => {
                if(ready || solverUsingRemote) return;
                fallbackToRemoteSolver('local solver did not initialize');
            }, 20000);
        }
    } catch (e) {
        console.error(`Error during challenge:`);
        console.error(e);
    }
})()