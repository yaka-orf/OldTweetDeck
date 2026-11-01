const PUBLIC_TOKENS = [
    "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA",
];
const NEW_API = `https://${location.hostname}/i/api/graphql`;
const cursors = {};
const OTD_INIT_TIME = Date.now();

// Videos: x.com/i/videos/* used to serve the tweet player, but it now answers 200 with an
// empty body, so the frame stays blank and nothing plays. Point those frames at the
// bundled player instead. VIDEO_PAGE_URL is replaced with the extension URL by injection.js.
// A tab that sat in the background keeps showing what it had when it was last looked at
// (#530). Chrome throttles the pollers of a hidden tab and the deck's own refresh on
// regaining focus is not reliable, so force one poll of every feed when the tab becomes
// visible again. timings is cleared first, otherwise the cancel heuristic in openHandler
// can swallow the request.
document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    for (const group of Object.values(timings)) {
        for (const key of Object.keys(group)) group[key] = 0;
    }
    try {
        const feedManager = window.TD?.controller?.feedManager;
        if (!feedManager) return;
        const keys = typeof feedManager.getFeedKeys === "function" ? feedManager.getFeedKeys() : [];
        for (const key of keys) {
            try {
                feedManager.getPoller(key)?.refresh({reset: true});
            } catch (e) {
                console.warn("[OTD] could not refresh feed", key, e);
            }
        }
    } catch (e) {
        console.warn("[OTD] visibility refresh failed", e);
    }
});

const OTD_VIDEO_PAGE = "VIDEO_PAGE_URL";
(function otdVideoFrames() {
    const isDeadPlayer = (src) => /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/i\/videos\//.test(src || "");
    const fix = (frame) => {
        const src = frame.getAttribute("src") || frame.src || "";
        if (!isDeadPlayer(src) || frame.dataset.otdVideo) return;
        frame.dataset.otdVideo = "1";
        frame.src = OTD_VIDEO_PAGE + "?orig=" + encodeURIComponent(src);
    };
    const scan = (root) => {
        if (!root || root.nodeType !== 1) return;
        if (root.tagName === "IFRAME") fix(root);
        if (root.querySelectorAll) root.querySelectorAll("iframe").forEach(fix);
    };
    const start = () => {
        scan(document.documentElement);
        new MutationObserver((records) => {
            for (const record of records) {
                for (const node of record.addedNodes) scan(node);
                if (record.type === "attributes" && record.target.tagName === "IFRAME") fix(record.target);
            }
        }).observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ["src"]});
    };
    if (document.documentElement) start();
    else document.addEventListener("DOMContentLoaded", start);
})();


const generateID = () => {
    return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

let verifiedUser;
if(localStorage.OTDverifiedUser) {
    try {
        verifiedUser = JSON.parse(localStorage.OTDverifiedUser);
    } catch(e) {
        console.warn(`Error parsing OTDverifiedUser.`, e);
        verifiedUser = null;
    }
}
let feeds = {}; // keep the JSON round-trip from storing "undefined"
if(localStorage.OTDfeeds) {
    try {
        feeds = JSON.parse(localStorage.OTDfeeds);
    } catch(e) {
        console.warn(`Error parsing OTDfeeds.`, e);
        feeds = {};
    }
}
let columns = {}; // same as feeds
if(localStorage.OTDcolumns) {
    try {
        columns = JSON.parse(localStorage.OTDcolumns);
    } catch(e) {
        console.warn(`Error parsing OTDcolumns.`, e);
        columns = {};
    }
}
let settings;
if(localStorage.OTDsettings) {
    try {
        settings = JSON.parse(localStorage.OTDsettings);
    } catch(e) {
        console.warn(`Error parsing OTDsettings.`, e);
        settings = null;
    }
}
let seenNotifications = [];
let seenHomeTweets = {};
let timings = {
    home: {},
    list: {},
    user: {},
    search: {},
}
let refreshInterval = localStorage.OTDrefreshInterval ? parseInt(localStorage.OTDrefreshInterval) : 35000;

function exportState() {
	const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({
        feeds, 
        columns,
        settings,
        columnIds: localStorage.OTDcolumnIds ? JSON.parse(localStorage.OTDcolumnIds) : []
    })], {type: 'application/json'}));
    a.download = 'OTDState.json';
    a.click();
}

function importState() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
        const file = input.files[0];
        if(!file) return;
        const reader = new FileReader();
        reader.onload = async (e) => {
            const text = e.target.result;
            try {
                const data = JSON.parse(text);
                if(!data.feeds || !data.columns || !data.settings || !data.columnIds) {
                    throw new Error("Invalid file");
                }
                localStorage.OTDfeeds = JSON.stringify(data.feeds);
                localStorage.OTDcolumns = JSON.stringify(data.columns);
                localStorage.OTDsettings = JSON.stringify(data.settings);
                localStorage.OTDcolumnIds = JSON.stringify(data.columnIds);
                location.reload();
            } catch(e) {
                alert("Error parsing file");
            }
        };
        reader.readAsText(file);
    };
    input.click();
}

function cleanUp() {
    let ids = localStorage.OTDcolumnIds ? JSON.parse(localStorage.OTDcolumnIds) : [];
    for(let columnId in columns) {
        if(!ids.includes(columnId)) {
            delete columns[columnId];
        }
    }
    localStorage.OTDcolumns = JSON.stringify(columns);
    for(let id in feeds) {
        if(!localStorage.OTDcolumns.includes(id)) {
            delete feeds[id];
        }
    }
    localStorage.OTDfeeds = JSON.stringify(feeds);
}

function getFollows(id = getCurrentUserId(), cursor = -1, count = 5000) {
	return new Promise(function (resolve, reject) {
		var xhr = new XMLHttpRequest();
		xhr.open("GET", `https://api.${location.hostname}/1.1/friends/ids.json?user_id=${id}&cursor=${cursor}&stringify_ids=true&count=${count}`, true);
		xhr.setRequestHeader("X-Twitter-Active-User", "yes");
		xhr.setRequestHeader("X-Twitter-Auth-Type", "OAuth2Session");
		xhr.setRequestHeader("X-Twitter-Client-Language", "en");
		xhr.setRequestHeader("Authorization", "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA");
		xhr.setRequestHeader("X-Csrf-Token", (function () {
			var csrf = document.cookie.match(/(?:^|;\s*)ct0=([0-9a-f]+)\s*(?:;|$)/);
			return csrf ? csrf[1] : "";
		})());
		xhr.withCredentials = true;

		xhr.onreadystatechange = function () {
			if (xhr.readyState === 4 && xhr.status === 200) {
				resolve(JSON.parse(xhr.responseText));
			} else if (xhr.readyState === 4 && xhr.status !== 200) {
                reject(xhr);
            }
		};
		
		xhr.send();
	});
}

let followsData = JSON.parse(localStorage.OTDfollowsData || "{}");

let updatingFollows = false;
function updateFollows(id = getCurrentUserId()) {
    if(followsData[id] && followsData[id].lastUpdate && Date.now() - +followsData[id].lastUpdate < 1000 * 60 * 60 * 6) return;
    if(updatingFollows) return;
    updatingFollows = true;

    if(!followsData[id]) followsData[id] = {};
    let newfollows = [];
    let cursor = -1;
    let count = 5000;
    let i = 0;
    let get = async () => {
        let res = await getFollows(id, cursor, count);
        newfollows = newfollows.concat(res.ids);
        if(res.next_cursor_str === "0" || i++ > 10) {
            followsData[id].lastUpdate = Date.now();
            followsData[id].data = newfollows;
            localStorage.OTDfollowsData = JSON.stringify(followsData);
            updatingFollows = false;
            return;
        }
        cursor = res.next_cursor_str;
        get();
    };

    get();
}

// setTimeout(updateFollows, 1000);
// setInterval(updateFollows, 1000 * 60);

function parseNoteTweet(result) {
    let text, entities;
    if (result.note_tweet.note_tweet_results.result) {
        text = result.note_tweet.note_tweet_results.result.text;
        entities = result.note_tweet.note_tweet_results.result.entity_set;
        if (result.note_tweet.note_tweet_results.result.richtext?.richtext_tags.length) {
            entities.richtext = result.note_tweet.note_tweet_results.result.richtext.richtext_tags; // logically, richtext is an entity, right?
        }
    } else {
        text = result.note_tweet.note_tweet_results.text;
        entities = result.note_tweet.note_tweet_results.entity_set;
    }
    return { text, entities };
}

function parseTweetCard(card) {
    const legacy = card?.legacy;
    if (!legacy) return;
    const bindings = Array.isArray(legacy.binding_values)
        ? Object.fromEntries(legacy.binding_values.filter(entry => entry?.key && entry.value).map(entry => [entry.key, entry.value]))
        : legacy.binding_values || {};
    const normalized = { ...legacy, binding_values: bindings };
    if (legacy.name !== "unified_card") return normalized;
    try {
        const payload = JSON.parse(bindings.unified_card?.string_value);
        if (!["image_website", "image_carousel_website", "image_multi_dest_carousel_website", "image_collection_website"].includes(payload?.type)) return normalized;
        const objects = payload.component_objects || {};
        const slides = payload.layout?.data?.slides;
        const order = Array.isArray(slides) && slides.length
            ? slides.flat()
            : payload.components;
        if (!Array.isArray(order)) return normalized;
        const mediaKey = order.find(key => ["media", "swipeable_media"].includes(objects[key]?.type));
        const component = objects[mediaKey];
        const slot = component?.type === "swipeable_media" ? component.data?.media_list?.[0] : component?.data;
        const media = payload.media_entities?.[slot?.id];
        if (media?.type !== "photo") return normalized;
        const imageUrl = media.media_url_https || media.media_url;
        const image = new URL(imageUrl);
        if (!["https:", "http:"].includes(image.protocol)) return normalized;
        const slide = Array.isArray(slides) ? slides.find(keys => Array.isArray(keys) && keys.includes(mediaKey)) : null;
        const details = (slide || order).map(key => objects[key]).find(value => value?.type === "details")?.data;
        const destinationKey = slot?.destination || component?.data?.destination || details?.destination;
        const destination = payload.destination_objects?.[destinationKey];
        if (!["browser", "browser_with_docked_media"].includes(destination?.type)) return normalized;
        const urlData = destination.data?.url_data;
        const url = new URL(urlData?.url);
        if (!["https:", "http:"].includes(url.protocol)) return normalized;
        const vanity = typeof urlData.vanity === "string" && urlData.vanity ? urlData.vanity : url.hostname;
        const stringValue = value => ({ type: "STRING", string_value: value });
        const converted = {
            card_url: stringValue(urlData.url),
            title: stringValue(typeof details?.title?.content === "string" && details.title.content ? details.title.content : vanity),
            description: stringValue(typeof details?.subtitle?.content === "string" ? details.subtitle.content : ""),
            domain: stringValue(vanity),
            vanity_url: stringValue(vanity),
        };
        for (const prefix of ["photo_image_full_size", "summary_photo_image", "thumbnail_image"]) {
            for (const [suffix, bucket] of [["", "medium"], ["_small", "small"], ["_large", "large"], ["_x_large", "large"], ["_original", "original"]]) {
                const sizes = media.sizes || {};
                const size = sizes[bucket] || sizes.medium || sizes.large || {};
                const width = bucket === "original" ? media.original_info?.width || sizes.large?.w || 0 : size.w || 0;
                const height = bucket === "original" ? media.original_info?.height || sizes.large?.h || 0 : size.h || 0;
                converted[prefix + suffix] = { type: "IMAGE", image_value: { url: imageUrl, width, height } };
            }
        }
        return { ...legacy, name: "summary_large_image", url: urlData.url, binding_values: converted };
    } catch {
        return normalized;
    }
}

function parseTweet(res) {
    try {

        if (typeof res !== "object") return;
        if (res.limitedActionResults) {
            let limitation = res.limitedActionResults.limited_actions.find((l) => l.action === "Reply");
            if (limitation) {
                res.tweet.legacy.limited_actions_text = limitation.prompt
                    ? limitation.prompt.subtext.text
                    : "This tweet has limitations to who can reply.";
            }
            res = res.tweet;
        }
        if (!res.legacy && res.tweet) res = res.tweet;
        let tweet = res.legacy;
        if (!res.core || !tweet) return;
        if(!tweet.id) {
            tweet.id = exactId(tweet.id_str);
        }
        let result = res.core.user_results.result;
        tweet.conversation_id = exactId(tweet.conversation_id_str);
        tweet.text = tweet.full_text;
        // X is migrating user fields out of `legacy` into `core`/`avatar`/etc,
        // so `legacy` can now be missing entirely. The fallbacks below already
        // repopulate name/screen_name/avatar/created_at from the new shape.
        tweet.user = result.legacy || {};
        tweet.user.id = exactId(tweet.user_id_str);
        tweet.user.id_str = tweet.user_id_str;
        if (result.is_blue_verified) {
            tweet.user.verified = true;
            tweet.user.verified_type = "Blue";
        }
        if(!tweet.user.profile_image_url && result?.avatar?.image_url) {
            tweet.user.profile_image_url = result.avatar.image_url;
            tweet.user.profile_image_url_https = tweet.user.profile_image_url.replace("http://", "https://");
        }
        if(!tweet.user.profile_image_url && tweet.user.profile_image_url_https) {
            tweet.user.profile_image_url = tweet.user.profile_image_url_https.replace("https://", "http://");
        }
        if(!tweet.user.name && result?.core?.name) {
            tweet.user.name = result.core.name;
        }
        if(!tweet.user.screen_name && result?.core?.screen_name) {
            tweet.user.screen_name = result.core.screen_name;
        }
        if(!tweet.user.created_at && result?.core?.created_at) {
            tweet.user.created_at = result.core.created_at;
        }
        if(result?.relationship_perspectives?.muting) {
            tweet.user.muting = true;
        }
        if(result?.relationship_perspectives?.blocking) {
            tweet.user.blocking = true;
        }
        if(result?.privacy?.protected) {
            tweet.user.protected = true;
        }
        if(result?.location?.location) {
            tweet.user.location = res.core.user_results.result.location.location;
        }
        if(result?.verification?.verified) {
            tweet.user.verified = true;
        }

        if (tweet.retweeted_status_result?.result) {
            let result = tweet.retweeted_status_result.result;
            if (result.limitedActionResults) {
                let limitation = result.limitedActionResults.limited_actions.find(
                    (l) => l.action === "Reply"
                );
                if (limitation) {
                    result.tweet.legacy.limited_actions_text = limitation.prompt
                        ? limitation.prompt.subtext.text
                        : "This tweet has limitations to who can reply.";
                }
                result = result.tweet;
            }
            if (
                result.quoted_status_result &&
                result.quoted_status_result.result &&
                result.quoted_status_result.result.legacy &&
                result.quoted_status_result.result.core?.user_results?.result
            ) {
                result.legacy.quoted_status = result.quoted_status_result.result.legacy;
                const quotedCard = parseTweetCard(result.quoted_status_result.result.card);
                if (quotedCard) result.legacy.quoted_status.card = quotedCard;
                result.legacy.quoted_status.id = exactId(result.legacy.quoted_status.id_str);
                result.legacy.quoted_status.text = result.legacy.quoted_status.full_text;
                result.legacy.quoted_status.conversation_id = exactId(result.legacy.quoted_status.conversation_id_str);
                if (result.legacy.quoted_status) {
                    result.legacy.quoted_status.user =
                        result.quoted_status_result.result.core.user_results.result.legacy || {};
                    result.legacy.quoted_status.user.id_str = result.legacy.quoted_status.user_id_str;
                    result.legacy.quoted_status.user.id = exactId(result.legacy.quoted_status.user_id_str);
                    let user_result = result?.quoted_status_result?.result?.core?.user_results?.result;
                    if(!result.legacy.quoted_status.user.profile_image_url && user_result?.avatar?.image_url) {
                        result.legacy.quoted_status.user.profile_image_url = user_result.avatar.image_url;
                        result.legacy.quoted_status.user.profile_image_url_https = result.legacy.quoted_status.user.profile_image_url.replace("http://", "https://");
                    }
                    if(!result.legacy.quoted_status.user.profile_image_url && result.legacy.quoted_status.user.profile_image_url_https) {
                        result.legacy.quoted_status.user.profile_image_url = result.legacy.quoted_status.user.profile_image_url_https.replace("https://", "http://");
                    }
                    if(!result.legacy.quoted_status.user.name && user_result?.core?.name) {
                        result.legacy.quoted_status.user.name = user_result.core.name;
                    }
                    if(!result.legacy.quoted_status.user.screen_name && user_result?.core?.screen_name) {
                        result.legacy.quoted_status.user.screen_name = user_result.core.screen_name;
                    }
                    if(!result.legacy.quoted_status.user.created_at && user_result?.core?.created_at) {
                        result.legacy.quoted_status.user.created_at = user_result.core.created_at;
                    }
                    if(user_result?.relationship_perspectives?.muting) {
                        result.legacy.quoted_status.user.muting = true;
                    }
                    if(user_result?.relationship_perspectives?.blocking) {
                        result.legacy.quoted_status.user.blocking = true;
                    }
                    if(user_result?.privacy?.protected) {
                        result.legacy.quoted_status.user.protected = true;
                    }
                    if(user_result?.location?.location) {
                        result.legacy.quoted_status.user.location = user_result.location.location;
                    }
                    if(user_result?.verification?.verified) {
                        result.legacy.quoted_status.user.verified = true;
                    }
                    
                    if (user_result.is_blue_verified) {
                        result.legacy.quoted_status.user.verified = true;
                        result.legacy.quoted_status.user.verified_type = "Blue";
                    }
                } else {
                    console.warn("No retweeted quoted status", result);
                }
            }
            tweet.retweeted_status = result.legacy;
            if (tweet.retweeted_status && result.core?.user_results?.result) {
                let user_result = result?.core?.user_results?.result;
                tweet.retweeted_status.text = tweet.retweeted_status.full_text;
                tweet.retweeted_status.id = exactId(tweet.retweeted_status.id_str);
                tweet.retweeted_status.conversation_id = exactId(tweet.retweeted_status.conversation_id_str);
                tweet.retweeted_status.user = user_result.legacy || {};
                tweet.retweeted_status.user.id_str = tweet.retweeted_status.user_id_str;
                tweet.retweeted_status.user.id = exactId(tweet.retweeted_status.user_id_str);
                if(!tweet.retweeted_status.user.profile_image_url && user_result?.avatar?.image_url) {
                    tweet.retweeted_status.user.profile_image_url = user_result.avatar.image_url;
                    tweet.retweeted_status.user.profile_image_url_https = tweet.retweeted_status.user.profile_image_url.replace("http://", "https://");
                } 
                if(!tweet.retweeted_status.user.profile_image_url && tweet.retweeted_status.user.profile_image_url_https) {
                    tweet.retweeted_status.user.profile_image_url = tweet.retweeted_status.user.profile_image_url_https.replace("https://", "http://");
                }
                if(!tweet.retweeted_status.user.name && user_result?.core?.name) {
                    tweet.retweeted_status.user.name = user_result.core.name;
                }
                if(!tweet.retweeted_status.user.screen_name && user_result?.core?.screen_name) {
                    tweet.retweeted_status.user.screen_name = user_result.core.screen_name;
                }
                if(!tweet.retweeted_status.user.created_at && user_result?.core?.created_at) {
                    tweet.retweeted_status.user.created_at = user_result.core.created_at;
                }
                if(user_result?.relationship_perspectives?.muting) {
                    tweet.retweeted_status.user.muting = true;
                }
                if(user_result?.relationship_perspectives?.blocking) {
                    tweet.retweeted_status.user.blocking = true;
                }
                if(user_result?.privacy?.protected) {
                    tweet.retweeted_status.user.protected = true;
                }
                if(user_result?.location?.location) {
                    tweet.retweeted_status.user.location = result.core.user_results.result.location.location;
                }
                if(user_result?.verification?.verified) {
                    tweet.retweeted_status.user.verified = true;
                }

                if (result.core.user_results.result.is_blue_verified) {
                    tweet.retweeted_status.user.verified = true;
                    tweet.retweeted_status.user.verified_type = "Blue";
                }
                tweet.retweeted_status.ext = {};
                if (result.views) {
                    tweet.retweeted_status.ext.views = { r: { ok: { count: +result.views.count } } };
                }
                const retweetedCard = parseTweetCard(result.card);
                if (retweetedCard) tweet.retweeted_status.card = retweetedCard;
            } else {
                console.warn("No retweeted status", result);
            }
            if (result.note_tweet && result.note_tweet.note_tweet_results && localStorage.OTDenableAutoExpand === "1") {
                let note = parseNoteTweet(result);
                tweet.retweeted_status.full_text = note.text;
                tweet.retweeted_status.entities = note.entities;
                tweet.retweeted_status.display_text_range = undefined; // no text range for long tweets
            }
        }
    
        if (res.quoted_status_result) {
            tweet.quoted_status_result = res.quoted_status_result;
        }
        if (res.note_tweet && res.note_tweet.note_tweet_results) {
            let note = parseNoteTweet(res);
            tweet.full_text = note.text;
            tweet.entities = note.entities;
            tweet.display_text_range = undefined; // no text range for long tweets
        }
        if (tweet.quoted_status_result && tweet.quoted_status_result.result) {
            let result = tweet.quoted_status_result.result;
            if (!result.core && result.tweet) result = result.tweet;
            if (result.limitedActionResults) {
                let limitation = result.limitedActionResults.limited_actions.find(
                    (l) => l.action === "Reply"
                );
                if (limitation) {
                    result.tweet.legacy.limited_actions_text = limitation.prompt
                        ? limitation.prompt.subtext.text
                        : "This tweet has limitations to who can reply.";
                }
                result = result.tweet;
            }
            if(result && result.legacy) {
                tweet.quoted_status = result.legacy;
                const quotedCard = parseTweetCard(result.card);
                if (quotedCard) tweet.quoted_status.card = quotedCard;
                tweet.quoted_status.id = exactId(tweet.quoted_status.id_str);
                tweet.quoted_status.conversation_id = exactId(tweet.quoted_status.conversation_id_str);
                tweet.quoted_status.text = tweet.quoted_status.full_text;
                if (tweet.quoted_status) {
                    let user_result = result.core?.user_results?.result;
                    tweet.quoted_status.user = user_result ? user_result.legacy || {} : undefined;
                    if (!tweet.quoted_status.user) {
                        delete tweet.quoted_status;
                    } else {
                        tweet.quoted_status.user.id_str = tweet.quoted_status.user_id_str;
                        tweet.quoted_status.user.id = exactId(tweet.quoted_status.user_id_str);
                        let user_result = result?.core?.user_results?.result;
                        if(!tweet.quoted_status.user.profile_image_url && user_result?.avatar?.image_url) {
                            tweet.quoted_status.user.profile_image_url = user_result.avatar.image_url;
                            tweet.quoted_status.user.profile_image_url_https = tweet.quoted_status.user.profile_image_url.replace("http://", "https://");
                        }
                        if(!tweet.quoted_status.user.profile_image_url && tweet.quoted_status.user.profile_image_url_https) {
                            tweet.quoted_status.user.profile_image_url = tweet.quoted_status.user.profile_image_url_https.replace("https://", "http://");
                        }
                        if(!tweet.quoted_status.user.name && user_result?.core?.name) {
                            tweet.quoted_status.user.name = user_result.core.name;
                        }
                        if(!tweet.quoted_status.user.screen_name && user_result?.core?.screen_name) {
                            tweet.quoted_status.user.screen_name = user_result.core.screen_name;
                        }
                        if(!tweet.quoted_status.user.created_at && user_result?.core?.created_at) {
                            tweet.quoted_status.user.created_at = user_result.core.created_at;
                        }
                        if(user_result?.relationship_perspectives?.muting) {
                            tweet.quoted_status.user.muting = true;
                        }
                        if(user_result?.relationship_perspectives?.blocking) {
                            tweet.quoted_status.user.blocking = true;
                        }
                        if(user_result?.privacy?.protected) {
                            tweet.quoted_status.user.protected = true;
                        }
                        if(user_result?.location?.location) {
                            tweet.quoted_status.user.location = user_result.location.location;
                        }
                        if(user_result?.verification?.verified) {
                            tweet.quoted_status.user.verified = true;
                        }
                        if (user_result.is_blue_verified) {
                            tweet.quoted_status.user.verified = true;
                            tweet.quoted_status.user.verified_type = "Blue";
                        }
                        tweet.quoted_status.ext = {};
                        if (result.views) {
                            tweet.quoted_status.ext.views = { r: { ok: { count: +result.views.count } } };
                        }
                    }
                } else {
                    console.warn("No quoted status", result);
                }
            }
        }
        const card = parseTweetCard(res.card);
        if (card) tweet.card = card;
        if (res.views) {
            if (!tweet.ext) tweet.ext = {};
            tweet.ext.views = { r: { ok: { count: +res.views.count } } };
        }
        if (res.source) {
            tweet.source = res.source;
        }
        if (res.birdwatch_pivot) {
            // community notes
            tweet.birdwatch = res.birdwatch_pivot;
        }
    
        if (tweet.favorited && tweet.favorite_count === 0) {
            tweet.favorite_count = 1;
        }
        if (tweet.retweeted && tweet.retweet_count === 0) {
            tweet.retweet_count = 1;
        }
    
        return tweet;
    } catch (e) {
        console.error('error parsing tweet', e, res);
        throw new Error('error parsing tweet');
    }
}

function getCurrentUserId() {
    let accounts = TD.storage.accountController.getAll();
    let screen_name = TD.storage.accountController.getUserIdentifier();
    let account = accounts.find((account) => account.state.username === screen_name);
    return account?.state?.userId ?? verifiedUser?.id_str ?? localStorage.twitterAccountID;
}

// Tweet ids went past 2^53 in 2016, so `+id_str` and `parseInt(id_str)` round two
// neighbouring tweets onto the same number. TweetDeck keeps its own id as
// `id_str || id`, so handing it the exact digits as a string is compatible and stops
// different tweets from sharing one identity (#531).
function exactId(value) {
    if (value === undefined || value === null || value === "") return value;
    const str = String(value);
    if (!/^[0-9]+$/.test(str)) return value;
    const num = Number(str);
    return Number.isSafeInteger(num) ? num : str;
}

// A notification entry carries `content.notification` with fromUsers / targetTweets, while
// `globalObjects.notifications[id].template.aggregateUserActionsV1` holds the same ids in an
// older shape and is not always present. Read both, in that order (#549).
// The Home column asks for the home timeline only, and that no longer carries the replies
// aimed at you, so mentions disappeared from it (#552). afterRequest is synchronous, so the
// mentions timeline is polled separately and folded in from a cache.
let recentMentions = [];
let mentionsPollTimer = null;

function pollMentions() {
    if (document.hidden) return;
    try {
        const xhr = new XMLHttpRequest();
        // Absolute: the proxy parses the URL with new URL(), which rejects a bare path.
        xhr.open("GET", location.origin + "/1.1/statuses/mentions_timeline.json?count=20&tweet_mode=extended&include_entities=1", true);
        // A request this code starts itself carries no csrf header, and X answers 353
        // ("requires a matching csrf cookie and header") without it.
        const ct0 = (document.cookie.match(/(?:^|;\s*)ct0=([0-9a-f]+)/) || [])[1];
        if (ct0) xhr.setRequestHeader("x-csrf-token", ct0);
        xhr.timeout = 20000;
        xhr.onload = () => {
            try {
                const parsed = JSON.parse(xhr.responseText);
                if (Array.isArray(parsed)) recentMentions = parsed;
            } catch (e) {
                console.warn("[OTD] could not read mentions", e);
            }
        };
        xhr.send();
    } catch (e) {
        console.warn("[OTD] mention poll failed", e);
    }
}

function startMentionsPoll() {
    if (mentionsPollTimer) return;
    mentionsPollTimer = setInterval(pollMentions, 60000);
    setTimeout(pollMentions, 5000);
}

function mergeMentions(tweets) {
    if (!Array.isArray(tweets) || !Array.isArray(recentMentions) || !recentMentions.length) return tweets;
    const known = new Set(tweets.map((t) => t && t.id_str).filter(Boolean));
    let added = 0;
    for (const mention of recentMentions) {
        if (!mention || !mention.id_str || known.has(mention.id_str)) continue;
        known.add(mention.id_str);
        tweets.push(mention);
        added++;
    }
    if (added) tweets.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return tweets;
}
function notificationPayload(go, item) {
    const notif = (item && item.content && item.content.notification) || {};
    const stored = (go && go.notifications && notif.id) ? go.notifications[notif.id] : null;
    const aggregate = (stored && stored.template && stored.template.aggregateUserActionsV1) || null;
    let users = Array.isArray(notif.fromUsers) ? notif.fromUsers.slice() : [];
    let tweets = Array.isArray(notif.targetTweets) ? notif.targetTweets.slice() : [];
    if (!users.length && aggregate && Array.isArray(aggregate.fromUsers)) {
        users = aggregate.fromUsers.map((u) => u && u.user && u.user.id).filter(Boolean);
    }
    if (!tweets.length && aggregate && Array.isArray(aggregate.targetObjects)) {
        tweets = aggregate.targetObjects.map((t) => t && t.tweet && t.tweet.id).filter(Boolean);
    }
    return {notif, users, tweets, aggregate};
}

function generateParams(features, variables, fieldToggles) {
    let params = new URLSearchParams();
    params.append("variables", JSON.stringify(variables));
    params.append("features", JSON.stringify(features));
    if (fieldToggles) params.append("fieldToggles", JSON.stringify(fieldToggles));

    return params.toString();
}

function extractAssignedJSON(html, varName = "window.__INITIAL_STATE__") {
    const assignPos = html.indexOf(varName);
    if (assignPos === -1) {
        console.error(html);
        throw new Error(`Variable ${varName} not found`);
    }
  
    let i = assignPos + varName.length;
    while (i < html.length && /\s/.test(html[i])) i++;
    if (html[i] !== '=') {
      i = html.indexOf('=', i);
      if (i === -1) throw new Error(`Assignment for ${varName} not found`);
    }
    i++; // skip '='
    while (i < html.length && /\s/.test(html[i])) i++;
  
    const opener = html[i];
    if (opener !== '{' && opener !== '[') {
      throw new Error(`Expected JSON object/array after ${varName} = ...`);
    }
    const closer = opener === '{' ? '}' : ']';
  
    let depth = 0, inStr = false, quote = null, escaped = false;
    const start = i;
    for (; i < html.length; i++) {
      const ch = html[i];
  
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === quote) {
          inStr = false;
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        inStr = true;
        quote = ch;
        continue;
      }
      if (ch === opener) depth++;
      else if (ch === closer) {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) throw new Error(`Unterminated JSON for ${varName}`);
  
    let jsonText = html.slice(start, i + 1);
  
    let j = i + 1;
    while (j < html.length && /\s/.test(html[j])) j++;
    if (html[j] === ';') j++;
  
    try {
      return JSON.parse(stripBOM(jsonText));
    } catch (e) {
      const repaired = repairCommonJSONIssues(jsonText);
      try {
        return JSON.parse(repaired);
      } catch (e2) {
        const ctx = repaired.slice(0, 1200);
        throw new Error(
          `Found assignment, but JSON.parse failed twice. First: ${e.message}. Second: ${e2.message}. ` +
          `Sample of repaired text start:\n${ctx}`
        );
      }
    }
  
    function stripBOM(s) {
      return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
    }
  
    function repairCommonJSONIssues(s) {
      s = stripBOM(s);
  
      let out = '';
      let inStr = false;
      let quote = null;
      let escaped = false;
  
      for (let k = 0; k < s.length; k++) {
        let ch = s[k];
  
        if (!inStr) {
          if (ch === '"' || ch === "'") {
            inStr = true;
            quote = ch;
            out += ch;
            continue;
          }
          out += ch;
          continue;
        }
  
        if (escaped) {
          escaped = false;
          out += ch;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          out += ch;
          continue;
        }
        if (ch === quote) {
          inStr = false;
          quote = null;
          out += ch;
          continue;
        }
  
        const code = ch.charCodeAt(0);
  
        if (code === 0x2028) { out += '\\u2028'; continue; }
        if (code === 0x2029) { out += '\\u2029'; continue; }
  
        if (code >= 0x00 && code <= 0x1F) {
          if (ch === '\n') { out += '\\n'; continue; }
          if (ch === '\r') { out += '\\r'; continue; }
          if (ch === '\t') { out += '\\t'; continue; }
          if (ch === '\b') { out += '\\b'; continue; }
          if (ch === '\f') { out += '\\f'; continue; }
          out += '\\u' + code.toString(16).padStart(4, '0');
          continue;
        }
  
        out += ch;
      }
  
      return out;
    }
}
function formatTwitterStyle(date) {
    const days = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  
    const day = days[date.getUTCDay()];
    const month = months[date.getUTCMonth()];
    const dayNum = String(date.getUTCDate()).padStart(2, "0");
    const hours = String(date.getUTCHours()).padStart(2, "0");
    const mins = String(date.getUTCMinutes()).padStart(2, "0");
    const secs = String(date.getUTCSeconds()).padStart(2, "0");
    const year = date.getUTCFullYear();
  
    return `${day} ${month} ${dayNum} ${hours}:${mins}:${secs} +0000 ${year}`;
}

function emulateResponse(xhr) {
    xhr._status = xhr._status ?? 200;
    xhr._readyState = 4;
    xhr.responseHeaderOverride = {
        "content-type": () => "application/json"
    }
    const loadEvent = new ProgressEvent('load');
    loadEvent.lengthComputable = true;
    loadEvent.loaded = 1;
    loadEvent.total = 1;

    if(xhr.onload) xhr.onload(loadEvent);
    if(xhr.onloadend) xhr.onloadend(loadEvent);

    const readyStateEvent = new Event('readystatechange');
    if(xhr.onreadystatechange) xhr.onreadystatechange(readyStateEvent);
}

let counter = 0;
let bookmarkTimes = {};
const OriginalXHR = XMLHttpRequest;
startMentionsPoll();
// The X client reads list members through GraphQL now; the v1.1 route the deck calls
// (/1.1/lists/members.json) answers 404 "page does not exist" (#548).
const LIST_MEMBERS_OP = "fFCNliJG5Gq4yEnINo6-1A";
const LIST_MEMBERS_FEATURES = {"rweb_video_screen_enabled":false,"profile_label_improvements_pcf_label_in_post_enabled":true,"responsive_web_profile_redirect_enabled":false,"rweb_tipjar_consumption_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"premium_content_api_read_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_enhance_cards_enabled":false};

function parseMemberUser(result) {
    if (!result) return null;
    const user = Object.assign({}, result.legacy || {});
    const core = result.core || {};
    user.id_str = result.rest_id || user.id_str || core.id_str;
    user.screen_name = core.screen_name || user.screen_name;
    user.name = core.name || user.name;
    if (!user.id_str) return null;
    if (!user.id) user.id = exactId(user.id_str);
    if (!user.profile_image_url_https && result.avatar && result.avatar.image_url) {
        user.profile_image_url_https = result.avatar.image_url;
    }
    if (!user.profile_image_url && user.profile_image_url_https) {
        user.profile_image_url = user.profile_image_url_https.replace("https://", "http://");
    }
    return user;
}
// --- Synthetic "For you" list (#558) -------------------------------------------
// The ranked home timeline cannot be a column type of its own without hand-patching
// the minified column enums in bundle.js, so it rides the list column plumbing as a
// virtual list with a reserved id:
//   lists/ownerships.json, subscriptions.json, list.json -> the For you entry
//   lists/statuses.json?list_id=<reserved>               -> HomeTimeline
//   lists/show.json?list_id=<reserved>                   -> answered locally
const FORYOU_LIST_ID = "900000000000001";

// For you is the same HomeTimeline query as the Home column. When the two requests
// carry identical variables the deck keeps one response per URL shape, and one of
// the two columns is left empty; a tag of its own splits them. X ignores a tag it
// does not know and still answers with the full ranked page (checked: 200, 28
// entries), so the sentinel changes the cache key and nothing else. A reserved list
// id must not be used here: X answers that one with an empty page.
const FORYOU_TAG = "otd-foryou";

// The refresh button asks for one cursor-less page. The deck's poller would
// otherwise send a since_id and only pull newer tweets onto the existing list.
const algoForceTop = {};
// Operation id of the ranked timeline, captured from x.com/home (2026-10-26). X
// rotates these, so it needs the same upkeep as the other ids in this file.
const HOME_TIMELINE_OP = "0toR0MxC06yY3Fc57GXBpA";
const HOME_TIMELINE_FEATURES = {"rweb_video_screen_enabled":false,"rweb_cashtags_enabled":true,"profile_label_improvements_pcf_label_in_post_enabled":true,"responsive_web_profile_redirect_enabled":true,"rweb_tipjar_consumption_enabled":false,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"premium_content_api_read_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"responsive_web_grok_analyze_button_fetch_trends_enabled":false,"responsive_web_grok_analyze_post_followups_enabled":true,"rweb_cashtags_composer_attachment_enabled":true,"responsive_web_jetfuel_frame":true,"rweb_sports_post_context_enabled":true,"responsive_web_grok_share_attachment_enabled":true,"responsive_web_grok_annotations_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"rweb_conversational_replies_downvote_enabled":false,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"content_disclosure_indicator_enabled":true,"content_disclosure_ai_generated_indicator_enabled":true,"responsive_web_grok_show_grok_translated_post":true,"responsive_web_grok_analysis_button_from_backend":true,"post_ctas_fetch_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":false,"responsive_web_nested_quote_preview_enabled":true,"responsive_web_grok_image_annotation_enabled":true,"responsive_web_grok_imagine_annotation_enabled":true,"responsive_web_made_on_x_label_enabled":false,"responsive_web_grok_community_note_auto_translation_is_enabled":true,"responsive_web_enhance_cards_enabled":false};
const algoLists = new Map([[FORYOU_LIST_ID, { tag: null, name: "\u{1F52E} For you" }]]);

// Topic timelines are the same HomeTimeline query plus a `tag` variable, so each one
// is just another synthetic list. Ids are handed out from a reserved range and kept
// in localStorage, so a topic keeps its column id across reloads.
const TOPIC_LIST_ID_BASE = 900000000000010n;
let topicListIds = {};
try {
    topicListIds = JSON.parse(localStorage.OTDalgoTopics || "{}");
} catch (e) {
    topicListIds = {};
}

function listIdForTopic(tag, index) {
    // Derive the id from the catalog position so it cannot shift when a topic is
    // added later or the stored map is rebuilt in a different order.
    const id = String(TOPIC_LIST_ID_BASE + BigInt(index >= 0 ? index : Object.keys(topicListIds).length));
    if (topicListIds[tag] !== id) {
        topicListIds[tag] = id;
        localStorage.OTDalgoTopics = JSON.stringify(topicListIds);
    }
    return id;
}

function registerAlgoTopics(topics) {
    topics.forEach((topic, index) => {
        const listId = listIdForTopic(String(topic.tag), index);
        const existing = algoLists.get(listId);
        algoLists.set(listId, { tag: String(topic.tag), name: topic.name });
        if (existing && existing.name !== topic.name) existing.name = topic.name;
    });
}

// Captured from X's PinnedTimelinesManagementSheetQuery; the ids are global entities,
// so one catalog serves every account. OTDalgoTopicsManual adds or renames entries.
const ALGO_TOPIC_CATALOG = [
    { tag: "1925949722688126976", name: "Technology" },
    { tag: "1925953013547450368", name: "Artificial Intelligence" },
    { tag: "1925949744683114496", name: "Science" },
    { tag: "1925952876284727296", name: "Stocks & Economy" },
    { tag: "1925949659857530880", name: "Business & Finance" },
    { tag: "1925950498420469760", name: "Soccer" },
    { tag: "1925952771733262336", name: "Politics" },
    { tag: "1925949452197478400", name: "Sports" },
    { tag: "1925949898106540032", name: "Art" },
    { tag: "1925949788068909057", name: "Movies & TV" },
    { tag: "1925949766673797120", name: "Gaming" },
    { tag: "1925949693290295298", name: "Crypto" },
    { tag: "1925951614067650560", name: "NFL" },
    { tag: "1925949503837798401", name: "Anime" },
    { tag: "1925949812844769280", name: "Travel" },
    { tag: "1925949835649126400", name: "Food & Drink" },
    { tag: "1925950576740675584", name: "Baseball" },
    { tag: "1925950530842464256", name: "Basketball" },
    { tag: "1925950199861538818", name: "Beauty" },
    { tag: "1925950713982537888", name: "Boxing" },
    { tag: "1925950361245786112", name: "Careers" },
    { tag: "1925950007624028160", name: "Cars" },
    { tag: "1925950249245282304", name: "Pets" },
    { tag: "1925949555071176704", name: "Celebrities" },
    { tag: "1925949604224196608", name: "Music" },
    { tag: "1925952353485602816", name: "Country Music" },
    { tag: "1925949634972626944", name: "News" },
    { tag: "1925950383899267072", name: "Dance" },
    { tag: "1925950276835454977", name: "Dating & Relationships" },
    { tag: "1925954681496322048", name: "Design" },
    { tag: "1925950405709631490", name: "Education" },
    { tag: "1925952257893257217", name: "Electronic Music" },
    { tag: "1925952916411564032", name: "Startups" },
    { tag: "1925950783448576000", name: "Esports" },
    { tag: "1925954059338493952", name: "Marriage & Family" },
    { tag: "1925949932181082112", name: "Fashion" },
    { tag: "1925952179791151105", name: "Pop" },
    { tag: "1925950690574180352", name: "Golf" },
    { tag: "1925952056088530944", name: "K-pop" },
    { tag: "1925949876694556672", name: "Memes" },
    { tag: "1925949856834588672", name: "Health & Fitness" },
    { tag: "1925950600140718080", name: "MMA & Wrestling" },
    { tag: "1943810034309246976", name: "Racing & Motorsports" },
    { tag: "1925950100397793280", name: "Motorcycles" },
    { tag: "1925950228047216640", name: "Nature & Outdoors" },
    { tag: "1925950813043662848", name: "Ice Hockey" },
    { tag: "1943811470724153345", name: "Olympics" },
    { tag: "1925952988486447104", name: "Personal Finance" },
    { tag: "1925954143472017408", name: "Photography" },
    { tag: "1925950433807175680", name: "Podcasts" },
    { tag: "1925952947197784064", name: "Real Estate" },
    { tag: "1925953169307189248", name: "Robotics" },
    { tag: "1925952228818354177", name: "Rock" },
    { tag: "1925950895595876352", name: "Rugby" },
    { tag: "1925949979966701568", name: "Shopping" },
    { tag: "1925950954962096130", name: "Winter Sports" },
    { tag: "1925953040130953216", name: "Software Development" },
    { tag: "1925953141452718081", name: "Space" },
    { tag: "1925950625835008001", name: "Tennis" },
    { tag: "1925950341452845057", name: "Home & Garden" },
    { tag: "1925950653035151360", name: "Cricket" },
    { tag: "1925950746756800513", name: "Formula 1" },
    { tag: "1925950926910582786", name: "Cycling" },
    { tag: "1925952123960709120", name: "J-pop" },
    { tag: "1925952145615974400", name: "Concerts" },
    { tag: "1925952203962896384", name: "Hip Hop" },
    { tag: "1925952300213768192", name: "Jazz" },
    { tag: "1925952744239620096", name: "Crime" },
    { tag: "1925952820714332161", name: "Elections" },
    { tag: "1925953107038519296", name: "Biotech" },
    { tag: "1925953421338726400", name: "Mental Health" },
    { tag: "1925954197326831616", name: "Digital Art" },
];

registerAlgoTopics(ALGO_TOPIC_CATALOG);
try {
    registerAlgoTopics(JSON.parse(localStorage.OTDalgoTopicsManual || "[]"));
} catch (e) {
    console.error("[OTD] bad OTDalgoTopicsManual:", e);
}


// A fake owner, deliberately not the real account's id, so the cached profile of the
// logged-in user is never overwritten by this synthetic list's metadata.
const FORYOU_FAKE_USER = {
    id: 1,
    id_str: "1",
    screen_name: "oldtweetdeck",
    name: "OldTweetDeck",
    profile_image_url_https: "https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png",
    profile_image_url: "http://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png",
    description: "",
    entities: {},
    created_at: "Mon Mar 21 00:00:00 +0000 2016",
    friends_count: 0,
    listed_count: 0,
    followers_count: 0,
    statuses_count: 0,
    verified: false,
    protected: false,
};

function buildAlgoList(listId) {
    const feed = algoLists.get(listId);
    if (!feed) return null;
    const slug = feed.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "algo";
    return {
        id: Number(listId),
        id_str: listId,
        name: feed.name,
        full_name: `@oldtweetdeck/${slug}`,
        slug: slug,
        description: feed.tag
            ? "X's algorithmic timeline for this topic."
            : "X's algorithmic timeline - the same feed as the native \"For you\" tab.",
        subscriber_count: 0,
        member_count: 0,
        uri: "/i/lists",
        mode: "public",
        following: true,
        user: FORYOU_FAKE_USER,
    };
}

// Puts the synthetic entry in front of the user's real lists, once.
function injectForYouList(xhr, wrapperKey) {
    let data;
    try {
        data = JSON.parse(xhr.responseText);
    } catch (e) {
        data = wrapperKey ? { [wrapperKey]: [] } : [];
    }
    try {
        let lists = wrapperKey ? data?.[wrapperKey] : data;
        if (!Array.isArray(lists)) lists = [];
        // Every synthetic id has to be advertised, not just For you: the deck looks
        // its columns up in this response on startup and drops the ones it cannot
        // find, which is how topic columns were disappearing on reload.
        const missing = [...algoLists.keys()].filter(
            (id) => !lists.some((l) => String(l.id_str || l.id) === id)
        );
        if (missing.length) lists = [...missing.map(buildAlgoList), ...lists];
        if (wrapperKey) {
            if (!data || typeof data !== "object") data = {};
            data[wrapperKey] = lists;
        } else {
            data = lists;
        }
    } catch (e) {
        console.error(e);
    }
    return data;
}

// A For you column is an ordinary list column whose metadata points at the reserved id.
function addAlgoColumn(listId, accountKey) {
    const cm = window.TD && TD.controller && TD.controller.columnManager;
    if (!cm || typeof cm.makeColumnFor !== "function") {
        console.warn("[OTD] For you column: no column manager");
        return;
    }
    const clients = TD.controller.clients.getClientsByService("twitter") || [];
    const client = accountKey
        ? clients.find((c) => c.oauth.account.getKey() === accountKey)
        : clients[0];
    if (!client) {
        console.warn("[OTD] For you column: no twitter client yet");
        return;
    }
    const feed = algoLists.get(listId);
    if (!feed) return;
    TD.cache.names.addScreenName(FORYOU_FAKE_USER.id_str, FORYOU_FAKE_USER.screen_name);
    TD.cache.names.addListName(listId, feed.name);
    const column = cm.makeColumnFor({
        type: "list",
        service: "twitter",
        accountKey: client.oauth.account.getKey(),
        metaString: `${FORYOU_FAKE_USER.id_str}/${listId}`,
    });
    cm.addColumnToUI(column);
    if (TD.components.OpenColumn.instance) TD.components.OpenColumn.instance.destroy();
}

// The accounts the deck is signed in to. The name cache holds "@screen_name" per
// user id, which is what the deck's own account pickers show.
function algoAccounts() {
    const clients = TD.controller.clients.getClientsByService("twitter") || [];
    const seen = new Set();
    const accounts = [];
    for (const client of clients) {
        const key = client.oauth.account.getKey();
        const userId = String(key).split(":")[1];
        // The deck hands out one client per signed-in account, but the same account
        // can appear more than once, so key the list by user id.
        if (seen.has(userId)) continue;
        seen.add(userId);
        let screenName = null;
        let avatar = null;
        try {
            screenName = TD.cache.names.getScreenName(userId);
        } catch (e) {}
        try {
            const cache = TD.cache.twitterUsers;
            const user = cache && cache.getById ? cache.getById(userId) : null;
            if (user) avatar = user.profile_image_url_https || user.profile_image_url || null;
        } catch (e) {}
        accounts.push({
            key: key,
            userId: userId,
            screenName: screenName || "id " + userId,
            avatar: avatar,
        });
    }
    return accounts;
}

function algoModalTitle(picker) {
    const panel = picker.parentElement?.closest(".js-modal-panel");
    return panel ? panel.querySelector(".js-header-title") : null;
}

// Step 1: which feed (For you, or one of the topics).
function renderAlgoFeeds(picker, grid) {
    const title = algoModalTitle(picker);
    picker.innerHTML = "";

    const back = document.createElement("a");
    back.href = "#";
    back.className = "block margin-h--8 margin-b--8 txt-size--13";
    back.textContent = "\u2190 Column types";

    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search topics";
    search.className = "width-p--85 margin-b--8 margin-h--8 padding-v--0 padding-h--8";

    const list = document.createElement("ul");
    list.className = "lst-group";
    list.style.maxHeight = "420px";
    list.style.overflowY = "auto";

    const entries = [...algoLists.entries()].sort(([a, ma], [b, mb]) => {
        if (a === FORYOU_LIST_ID) return -1;
        if (b === FORYOU_LIST_ID) return 1;
        return ma.name.localeCompare(mb.name);
    });
    for (const [listId, meta] of entries) {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = "#";
        link.className = "list-twitter-list";
        const inner = document.createElement("div");
        inner.className = "inner";
        const name = document.createElement("div");
        name.className = "txt-ellipsis";
        const strong = document.createElement("strong");
        strong.textContent = meta.name;
        name.appendChild(strong);
        inner.appendChild(name);
        const desc = document.createElement("p");
        desc.className = "txt-ellipsis";
        const built = buildAlgoList(listId);
        desc.textContent = built ? built.description : "";
        link.append(inner, desc);
        link.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
                showAlgoAccounts(picker, grid, listId);
            } catch (err) {
                console.error("[OTD] algorithmic accounts failed:", err);
            }
        });
        li.dataset.search = meta.name.toLowerCase();
        li.appendChild(link);
        list.appendChild(li);
    }

    search.addEventListener("input", () => {
        const q = search.value.trim().toLowerCase();
        // Inline display, because bundle.css rules on list items beat [hidden].
        for (const li of list.children) {
            li.style.display = q === "" || li.dataset.search.includes(q) ? "" : "none";
        }
    });
    back.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const previousTitle = picker.dataset.otdTitle || "";
        picker.remove();
        grid.style.display = "";
        if (title) title.textContent = previousTitle;
    });

    picker.append(back, search, list);
    if (title) title.textContent = "For you & Topics";
}

// Step 2: whose timeline, the same choice the Home column modal offers.
function showAlgoAccounts(picker, grid, listId) {
    const feed = algoLists.get(listId);
    if (!feed) return;
    const title = algoModalTitle(picker);
    picker.innerHTML = "";

    const back = document.createElement("a");
    back.href = "#";
    back.className = "block margin-h--8 margin-b--8 txt-size--13";
    back.textContent = "\u2190 For you & Topics";

    const caption = document.createElement("div");
    caption.className = "margin-h--8 margin-b--8 txt-size--13 txt-muted";
    caption.textContent = "Add " + feed.name + " for:";

    const list = document.createElement("ul");
    list.className = "lst-group";

    for (const account of algoAccounts()) {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = "#";
        // Styled inline: bundle.css zeroes out text inside its own account-list
        // classes, which left the names invisible.
        link.style.cssText =
            "display:flex;align-items:center;gap:10px;padding:8px 12px;text-decoration:none;color:inherit;cursor:pointer;border-radius:4px;";

        if (account.avatar) {
            const avatar = document.createElement("img");
            avatar.src = account.avatar;
            avatar.alt = "";
            avatar.style.cssText = "width:32px;height:32px;border-radius:50%;flex:0 0 32px;";
            link.appendChild(avatar);
        } else {
            const badge = document.createElement("div");
            const initial = account.screenName.replace(/^@/, "").slice(0, 1).toUpperCase() || "?";
            badge.textContent = initial;
            badge.style.cssText =
                "width:32px;height:32px;border-radius:50%;flex:0 0 32px;display:flex;align-items:center;" +
                "justify-content:center;font-size:15px;font-weight:500;background:#3a4a5c;color:#fff;";
            link.appendChild(badge);
        }

        const name = document.createElement("span");
        name.textContent = account.screenName;
        name.style.cssText = "font-size:14px;line-height:1.3;";
        link.appendChild(name);

        link.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
                addAlgoColumn(listId, account.key);
            } catch (err) {
                console.error("[OTD] algorithmic column failed:", err);
            }
        });
        li.appendChild(link);
        list.appendChild(li);
    }

    back.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        renderAlgoFeeds(picker, grid);
    });

    picker.append(back, caption, list);
    if (title) title.textContent = "Add " + feed.name;
}

// Entry point: the tile in the column-type grid swaps the grid for the picker.
function showAlgoPicker(grid) {
    const content = grid.parentElement;
    if (!content || content.querySelector(".otd-algo-picker")) return;
    const title = algoModalTitle({ parentElement: content });
    const picker = document.createElement("div");
    picker.className = "otd-algo-picker padding-v--10";
    picker.dataset.otdTitle = title ? title.textContent : "";
    grid.style.display = "none";
    content.appendChild(picker);
    renderAlgoFeeds(picker, grid);
    const search = picker.querySelector('input[type="search"]');
    if (search) search.focus();
}

// A refresh control for the synthetic For you and topic columns. The deck gives
// list columns no way to ask for a fresh top, and a ranked feed drifts, so drop
// what we cached for that column and let its poller refetch from the top.
const ALGO_REFRESH_ICON =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">' +
    '<path d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>';

// Column headings carry the emoji we put in the name, plus the attribution, so
// compare on the bare text.
function algoNormalizeName(text) {
    return String(text || "")
        .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

function algoHeadingOf(columnEl) {
    const heading = columnEl ? columnEl.querySelector(".column-heading") : null;
    return heading ? heading.textContent : "";
}

function algoListIdByName(heading) {
    const wanted = algoNormalizeName(heading);
    if (!wanted) return null;
    for (const [listId, meta] of algoLists) {
        if (algoNormalizeName(meta.name) === wanted) return String(listId);
    }
    return null;
}

// A column saved by an older build can point at a reserved id that this build no
// longer has mapped (the ids used to be handed out by arrival order). The heading
// still names the topic, so rebind that id to the topic instead of showing a blank
// column that asks X for a list that does not exist.
function algoRepairColumn(listId, heading) {
    if (!listId || !/^90000000000/.test(String(listId))) return false;
    if (algoLists.has(String(listId))) return true;
    const wanted = algoNormalizeName(heading);
    if (!wanted) return false;
    const topic = ALGO_TOPIC_CATALOG.find((t) => algoNormalizeName(t.name) === wanted);
    if (!topic) return false;
    algoLists.set(String(listId), { tag: String(topic.tag), name: topic.name });
    console.info("[OTD] rebound reserved column", listId, "to", topic.name);
    return true;
}

function algoColumnEntries() {
    const manager = TD.controller.columnManager;
    const entries = [];
    for (const key of manager._columnOrder || []) {
        const column = (manager._aColumnIndex || {})[key];
        const columnEl = document.querySelector(`.js-column[data-column="${key}"]`);
        const heading = algoHeadingOf(columnEl);
        for (const feed of (column && column._feeds) || []) {
            const metadata = feed && feed.state && feed.state.metadata;
            let listId = metadata ? String(metadata.listId || "") : "";
            // Topic columns come back from the deck with no metadata at all, so the
            // heading is the only thing that identifies them.
            if (!listId || !algoLists.has(listId)) {
                if (algoRepairColumn(listId, heading) || !listId) {
                    listId = algoListIdByName(heading) || listId;
                }
            }
            if (!listId || !algoLists.has(String(listId))) continue;
            entries.push({
                columnKey: key,
                listId: String(listId),
                feedKey: (feed.privateState && feed.privateState.key) || null,
            });
        }
    }
    return entries;
}

function refreshAlgoColumn(entry) {
    if (!entry) return false;
    // Drop anything cached for this column and account, so the fetch asks for the
    // top of the ranked feed instead of the middle.
    const accountId = String(entry.feedKey || "").split(":")[1];
    const prefix = `algo-${entry.listId}-${accountId}`;
    for (const key of Object.keys(cursors)) {
        if (key.startsWith(prefix)) delete cursors[key];
    }
    algoForceTop[entry.listId] = true;

    // Measured on a live deck: the poller's refresh() returns without doing
    // anything while it believes a request is still in flight, and these feeds can
    // leave that counter stuck at 1 when a request never completes. Clearing the
    // guards is what makes the click actually fetch again.
    const poller = entry.feedKey ? TD.controller.feedManager.getPoller(entry.feedKey) : null;
    if (poller && typeof poller.refresh === "function") {
        try {
            poller.refreshLock = 0;
            poller.requestsInFlight = 0;
            poller.refresh({ reset: true });
            return true;
        } catch (e) {
            console.warn("[OTD] For you refresh: poller refresh failed", e);
        }
    }
    const column = (TD.controller.columnManager._aColumnIndex || {})[entry.columnKey];
    if (column && typeof column.loadFeeds === "function") {
        try {
            if (typeof column.reset === "function") column.reset();
            column.loadFeeds();
            return true;
        } catch (e) {
            console.warn("[OTD] For you refresh: column reload failed", e);
        }
    }
    delete algoForceTop[entry.listId];
    console.warn("[OTD] For you refresh: nothing to refresh for", entry.feedKey);
    return false;
}

function installAlgoRefreshButtons() {
    for (const entry of algoColumnEntries()) {
        const column = document.querySelector(`.js-column[data-column="${entry.columnKey}"]`);
        const links = column ? column.querySelector(".column-header-links") : null;
        if (!links || links.querySelector(".otd-algo-refresh")) continue;

        const button = document.createElement("a");
        button.href = "#";
        button.className = "column-header-link otd-algo-refresh";
        button.title = "Refresh";
        button.style.cssText =
            "display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;";
        button.innerHTML = ALGO_REFRESH_ICON;
        button.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const icon = button.firstElementChild;
            let turns = 0;
            const spin = setInterval(() => {
                turns += 1;
                if (icon) icon.style.transform = `rotate(${turns * 120}deg)`;
                if (turns >= 6) {
                    clearInterval(spin);
                    if (icon) icon.style.transform = "";
                }
            }, 100);
            // Look the column up again: the entry captured when the button was added
            // can predate the feed (and its poller) existing.
            const fresh = algoColumnEntries().find((item) => item.columnKey === entry.columnKey);
            refreshAlgoColumn(fresh || entry);
        });
        links.insertBefore(button, links.firstChild);
    }
}

// The header is rebuilt on some redraws, so keep the button idempotently in place.
setInterval(installAlgoRefreshButtons, 2000);

// A column whose first page never lands stays empty: the poller reports itself idle
// (requestsInFlight 0, no refreshLock) and the deck never asks again. Measured on a
// cold start, where a reload fills the column and a refresh click alone does not.
// The watcher asks once more, and if the column stays empty it rebuilds the page.
const ALGO_WATCH_INTERVAL_MS = 3000;
const ALGO_WATCH_EMPTY_TICKS = 3;
const ALGO_WATCH_QUIET_MS = 60000;
const algoWatchState = new Map();

// A reload loop is worse than an empty column: two per ten minutes is the cap.
function algoWatchCanReload() {
    let stamps = [];
    try {
        stamps = JSON.parse(sessionStorage.OTDalgoWatchReloads || "[]");
    } catch (e) {
        stamps = [];
    }
    const now = Date.now();
    stamps = Array.isArray(stamps) ? stamps.filter((t) => now - t < 600000) : [];
    if (stamps.length >= 2) return false;
    stamps.push(now);
    sessionStorage.OTDalgoWatchReloads = JSON.stringify(stamps);
    return true;
}

function algoWatchTick() {
    window.__otdWatchTicks = (window.__otdWatchTicks || 0) + 1;
    if (document.hidden) return;
    const now = Date.now();
    try {
    for (const entry of algoColumnEntries()) {
        const columnEl = document.querySelector(`.js-column[data-column="${entry.columnKey}"]`);
        if (!columnEl) continue;
        const poller = entry.feedKey ? TD.controller.feedManager.getPoller(entry.feedKey) : null;
        const busy = Boolean(poller) && ((poller.requestsInFlight || 0) > 0 || Boolean(poller.refreshLock));
        const empty = columnEl.querySelectorAll(".js-stream-item").length === 0;
        const state = algoWatchState.get(entry.columnKey) || { ticks: 0, nudged: 0, reloaded: 0 };
        if (!empty || busy) {
            state.ticks = 0;
            algoWatchState.set(entry.columnKey, state);
            continue;
        }
        state.ticks += 1;
        if (state.ticks === ALGO_WATCH_EMPTY_TICKS && now - state.nudged > ALGO_WATCH_QUIET_MS) {
            state.nudged = now;
            console.info("[OTD] empty column, asked again:", entry.feedKey);
            refreshAlgoColumn(entry);
        } else if (
            state.ticks >= ALGO_WATCH_EMPTY_TICKS + 2 &&
            now - state.reloaded > ALGO_WATCH_QUIET_MS
        ) {
            state.reloaded = now;
            algoWatchState.set(entry.columnKey, state);
            if (algoWatchCanReload()) {
                console.info("[OTD] empty column stayed empty, reloading:", entry.feedKey);
                location.reload();
                return;
            }
            console.warn("[OTD] empty column stayed empty, reload skipped:", entry.feedKey);
        }
        algoWatchState.set(entry.columnKey, state);
    }
    } catch (e) {
        window.__otdWatchError = String((e && e.message) || e);
        console.warn("[OTD] watchdog tick failed", e);
    }
}

// The entry lookup misses a For you column whose list metadata has not landed yet,
// so the rescue also works from the DOM: a For you column that has held nothing for
// a while is reloaded, which is the one recovery measured to fill it every time.
const algoEmptySince = new Map();

function algoWatchEmptyColumns() {
    const now = Date.now();
    document.querySelectorAll(".js-column").forEach((el) => {
        const title = ((el.querySelector(".column-header-title") || {}).textContent || "")
            .replace(/\s*@\S+\s*$/, "")
            .trim();
        if (!/^(?:\u{1F52E}\s*)?For you$/i.test(title)) return;
        if (el.querySelectorAll(".js-stream-item").length > 0) {
            algoEmptySince.delete(title);
            return;
        }
        const since = algoEmptySince.get(title) || 0;
        if (!since) {
            algoEmptySince.set(title, now);
            return;
        }
        if (now - since < 12000) return;
        algoEmptySince.delete(title);
        if (!algoWatchCanReload()) {
            console.warn("[OTD] For you column empty, reload skipped");
            return;
        }
        console.info("[OTD] For you column empty for 12s, reloading");
        location.reload();
    });
}

if (!window.__otd_algo_watch) {
    window.__otd_algo_watch = true;
    setInterval(() => {
        algoWatchTick();
        algoWatchEmptyColumns();
    }, ALGO_WATCH_INTERVAL_MS);
}


// bundle.js builds the column-type grid from DISPLAY_ORDER and only wires click
// handlers to the launchers that exist when the modal opens, so an extra tile is
// fine as long as it carries its own handler.
function addForYouTile(grid) {
    if (!grid || grid.querySelector('[data-otd-type="foryou"]')) return;
    const li = document.createElement("li");
    li.className = "js-item-launch";
    li.dataset.otdType = "foryou";
    li.innerHTML =
        '<a href="#" class="btn">' +
        '<i class="block column-type-icon icon color-twitter-blue icon-magic-search"></i>' +
        '<span class="txt-size--14 with-linebreaks txt-weight--500">For you &amp; Topics</span>' +
        "</a>";
    li.querySelector("a").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
            showAlgoPicker(grid);
        } catch (err) {
            console.error("[OTD] algorithmic picker failed:", err);
        }
    });
    const anchor = grid.querySelector("li.js-item-launch:not(.top-row)");
    if (anchor) grid.insertBefore(li, anchor);
    else grid.appendChild(li);
}

// OpenColumn.go looks TD.components.OpenColumnHome up at call time, so swapping the
// constructor here covers every modal opened afterwards.
function installForYouTile() {
    const Home = window.TD && TD.components && TD.components.OpenColumnHome;
    if (!Home) {
        setTimeout(installForYouTile, 500);
        return;
    }
    if (Home.__otdWrapped) return;
    const Wrapped = function (...args) {
        const home = new Home(...args);
        try {
            addForYouTile(home.$node && home.$node[0]);
        } catch (err) {
            console.error("[OTD] For you tile failed:", err);
        }
        return home;
    };
    Object.setPrototypeOf(Wrapped, Home);
    Wrapped.prototype = Home.prototype;
    Wrapped.__otdWrapped = true;
    TD.components.OpenColumnHome = Wrapped;
}
installForYouTile();

// The ranked feed answers with home_timeline_urt, shaped like the home column's
// response, so it is parsed here with its own seen/cursor namespace per list.
function parseAlgoHomeTimeline(xhr, data, ns) {
    if (data.errors && data.errors[0]) return [];
    const instructions = data?.data?.home?.home_timeline_urt?.instructions;
    if (!Array.isArray(instructions)) return [];
    const addEntries = instructions.find((i) => i.type === "TimelineAddEntries");
    if (!addEntries) return [];
    const entries = addEntries.entries || [];
    let tweets = [];
    for (const e of entries) {
        if (e.entryId.startsWith("tweet-")) {
            const res = e.content?.itemContent?.tweet_results?.result;
            const tweet = parseTweet(res);
            if (!tweet) continue;
            if (
                tweet.source &&
                (tweet.source.includes("Twitter for Advertisers") ||
                    tweet.source.includes("advertiser-interface"))
            )
                continue;
            if (tweet.user.blocking || tweet.user.muting) continue;
            tweets.push(tweet);
        } else if (e.entryId.startsWith("home-conversation-")) {
            const items = e.content?.items || [];
            const pushTweets = [];
            for (const item of items) {
                if (!item.entryId) continue;
                if (
                    (item.entryId.startsWith("tweet-") || item.entryId.includes("-tweet-")) &&
                    !item.entryId.includes("promoted")
                ) {
                    const res = item.item?.itemContent?.tweet_results?.result;
                    const tweet = parseTweet(res);
                    if (!tweet) continue;
                    if (
                        tweet.source &&
                        (tweet.source.includes("Twitter for Advertisers") ||
                            tweet.source.includes("advertiser-interface"))
                    )
                        continue;
                    if (tweet.user.blocking || tweet.user.muting) break;
                    pushTweets.push(tweet);
                }
            }
            if (!seenHomeTweets[ns]) seenHomeTweets[ns] = [];
            for (const tweet of pushTweets) {
                if (xhr.storage.since_id && seenHomeTweets[ns].includes(tweet.id_str)) continue;
                seenHomeTweets[ns].push(tweet.id_str);
                tweets.push(tweet);
            }
        }
    }

    if (tweets.length === 0) return tweets;

    tweets.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    if (!seenHomeTweets[ns]) seenHomeTweets[ns] = [];
    for (const tweet of tweets) {
        if (seenHomeTweets[ns].includes(tweet.id_str)) continue;
        seenHomeTweets[ns].push(tweet.id_str);
    }

    const bottomCursor = entries.find(
        (e) => e.entryId.startsWith("sq-cursor-bottom-") || e.entryId.startsWith("cursor-bottom-")
    );
    if (bottomCursor) {
        cursors[`${ns}-${tweets[tweets.length - 1].id_str}`] = bottomCursor.content.value;
    }
    const topCursor = entries.find(
        (e) => e.entryId.startsWith("sq-cursor-top-") || e.entryId.startsWith("cursor-top-")
    )?.content?.value;
    if (topCursor) {
        if (tweets[0]) cursors[`${ns}-${tweets[0].id_str}-top`] = topCursor;
        if (tweets[1]) cursors[`${ns}-${tweets[1].id_str}-top`] = topCursor;
    }

    return tweets;
}

const proxyRoutes = [
    // Home timeline
    {
        path: "/1.1/statuses/home_timeline.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let variables = {"count":40,"includePromotedContent":true,"latestControlAvailable":true};
                let features = {"rweb_video_screen_enabled":false,"profile_label_improvements_pcf_label_in_post_enabled":true,"responsive_web_profile_redirect_enabled":false,"rweb_tipjar_consumption_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"premium_content_api_read_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"responsive_web_grok_analyze_button_fetch_trends_enabled":false,"responsive_web_grok_analyze_post_followups_enabled":true,"responsive_web_jetfuel_frame":true,"responsive_web_grok_share_attachment_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"responsive_web_grok_show_grok_translated_post":false,"responsive_web_grok_analysis_button_from_backend":true,"creator_subscriptions_quote_tweet_preview_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_grok_image_annotation_enabled":true,"responsive_web_grok_imagine_annotation_enabled":true,"responsive_web_grok_community_note_auto_translation_is_enabled":false,"responsive_web_enhance_cards_enabled":false};

                let max_id = params.get("max_id");
                let since_id = params.get("since_id");
                let user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? params.get("user_id") ?? getCurrentUserId();
                if(params.get("user_id")) {
                    xhr.storage.user_id = params.get("user_id");
                }
                if (max_id) {
                    let bn = BigInt(params.get("max_id"));
                    bn += BigInt(1);
                    if (cursors[`home-${user_id}-${bn}`]) {
                        variables.cursor = cursors[`home-${user_id}-${bn}`];
                        // xhr.storage.cursor = true;
                    }
                }
                if (since_id) {
                    let bn = BigInt(params.get("since_id"));
                    if (cursors[`home-${user_id}-${bn}-top`]) {
                        variables.cursor = cursors[`home-${user_id}-${bn}-top`];
                        xhr.storage.cursor = true;
                        xhr.storage.since_id = since_id;
                    }
                }
                xhr.modUrl = `${NEW_API}/cWF3cqWadLlIXA6KJWhcew/HomeLatestTimeline?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        openHandler: (xhr, method, url, async, username, password) => {
            let user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? xhr.storage.user_id ?? getCurrentUserId();
            xhr.storage.user_id = user_id;
            if(!timings.home[user_id]) {
                timings.home[user_id] = 0;
            }
            if(Date.now() - timings.home[user_id] < refreshInterval && xhr.storage.cursor && Math.random() > 0.6) {
                xhr.storage.cancelled = true;
            } else {
                xhr.open(method, url, async, username, password);
                timings.home[user_id] = Date.now();
            }
        },
        sendHandler: (xhr, data) => {
            if(xhr.storage.cancelled) {
                emulateResponse(xhr);
            } else {
                xhr.send(data);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.storage.user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? getCurrentUserId();
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
            // updateFollows(xhr.storage.user_id);
        },
        afterRequest: (xhr) => {
            if(xhr.storage.cancelled) {
                return [];
            }
            if(xhr.storage.data) {
                return xhr.storage.data;
            }
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }
            if (data.errors && data.errors[0]) {
                return [];
            }
            let instructions = data.data.home.home_timeline_urt.instructions;
            let entries = instructions.find((i) => i.type === "TimelineAddEntries");
            if (!entries) {
                return [];
            }
            entries = entries.entries;
            let tweets = [];
            for (let e of entries) {
                // thats a lot of trash https://lune.dimden.dev/0bf524e52eb.png
                if (e.entryId.startsWith("tweet-")) {
                    let res = e.content.itemContent.tweet_results.result;
                    let tweet = parseTweet(res);
                    if (!tweet) continue;
                    if (
                        tweet.source &&
                        (tweet.source.includes("Twitter for Advertisers") ||
                            tweet.source.includes("advertiser-interface"))
                    )
                        continue;
                    if (tweet.user.blocking || tweet.user.muting) continue;

                    tweets.push(tweet);
                } else if (e.entryId.startsWith("home-conversation-")) {
                    let items = e.content.items;

                    let pushTweets = [];
                    for (let i = 0; i < items.length; i++) {
                        let item = items[i];
                        if (
                            (item.entryId.startsWith("tweet-") || item.entryId.includes("-tweet-")) &&
                            !item.entryId.includes("promoted")
                        ) {
                            let res = item.item.itemContent.tweet_results.result;
                            let tweet = parseTweet(res);
                            if (!tweet) continue;
                            if (
                                tweet.source &&
                                (tweet.source.includes("Twitter for Advertisers") ||
                                    tweet.source.includes("advertiser-interface"))
                            )
                                continue;
                            if (tweet.user.blocking || tweet.user.muting) break;
                            if (item.item.feedbackInfo) {
                                tweet.feedback = item.item.feedbackInfo.feedbackKeys
                                    .map(
                                        (f) =>
                                            data.data.home.home_timeline_urt.responseObjects.feedbackActions.find(
                                                (a) => a.key === f
                                            ).value
                                    )
                                    .filter((f) => f);
                                if (tweet.feedback) {
                                    tweet.feedbackMetadata =
                                        item.item.feedbackInfo.feedbackMetadata;
                                }
                            }
                            pushTweets.push(tweet);
                        }
                    }
                    if(!seenHomeTweets[xhr.storage.user_id]) {
                        seenHomeTweets[xhr.storage.user_id] = [];
                    }
                    for(let tweet of pushTweets) {
                        if(xhr.storage.since_id && seenHomeTweets[xhr.storage.user_id].includes(tweet.id_str)) continue;
                        seenHomeTweets[xhr.storage.user_id].push(tweet.id_str);
                        tweets.push(tweet);
                    }
                }
            }

            if (tweets.length === 0) return tweets;

            // i didn't know they return tweets unsorted???
            tweets.sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );
            if(!seenHomeTweets[xhr.storage.user_id]) {
                seenHomeTweets[xhr.storage.user_id] = [];
            }
            for(let tweet of tweets) {
                if(seenHomeTweets[xhr.storage.user_id].includes(tweet.id_str)) continue;
                seenHomeTweets[xhr.storage.user_id].push(tweet.id_str);
            }

            let bottomCursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            );
            if (bottomCursor) {
                cursors[`home-${xhr.storage.user_id}-${tweets[tweets.length - 1].id_str}`] =
                    bottomCursor.content.value;
            }
            let topCursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-top-") ||
                    e.entryId.startsWith("cursor-top-")
            )?.content?.value;
            if (topCursor) {
                if(tweets[0]) cursors[`home-${xhr.storage.user_id}-${tweets[0].id_str}-top`] = topCursor;
                if(tweets[1]) cursors[`home-${xhr.storage.user_id}-${tweets[1].id_str}-top`] = topCursor;
            }

            // A since_id poll only carries what is new, so fold mentions into the first page
            // only; otherwise older mentions keep coming back to the top (#552).
            if (!xhr.storage.since_id) mergeMentions(tweets);

            xhr.storage.data = tweets;

            return tweets;
        },
    },
    // List members
    {
        path: "/1.1/lists/members.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                const params = new URLSearchParams(xhr.modUrl.slice(xhr.modUrl.indexOf("?")));
                const listId = params.get("list_id");
                if (!listId) return;
                const count = Number(params.get("count")) || 20;
                const variables = {listId: String(listId), count: count};
                const cursorTop = cursors[`list-members-${listId}-top`];
                const cursorBottom = cursors[`list-members-${listId}-bottom`];
                if (params.get("max_id") && cursorBottom) variables.cursor = cursorBottom;
                else if (params.get("since_id") && cursorTop) variables.cursor = cursorTop;
                xhr.storage.list_id = String(listId);
                xhr.modUrl = `${NEW_API}/${LIST_MEMBERS_OP}/ListMembers?${generateParams(LIST_MEMBERS_FEATURES, variables)}`;
            } catch (e) {
                console.error(e);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            // GraphQL rejects the call with 403 unless the session auth type is stated.
            xhr.modReqHeaders["X-Twitter-Auth-Type"] = "OAuth2Session";
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            const empty = {users: [], next_cursor_str: "0", previous_cursor_str: "0"};
            try {
                const data = JSON.parse(xhr.responseText);
                const instructions = data?.data?.list?.members_timeline?.timeline?.instructions;
                if (!Array.isArray(instructions)) return empty;
                const entries = [];
                for (const instruction of instructions) {
                    if (Array.isArray(instruction.entries)) entries.push(...instruction.entries);
                }
                const users = [];
                let nextCursor = "0";
                let previousCursor = "0";
                for (const entry of entries) {
                    const content = entry.content || {};
                    if (content.cursorType === "Bottom" || /^cursor-bottom-/.test(entry.entryId || "")) {
                        nextCursor = content.value || nextCursor;
                        continue;
                    }
                    if (content.cursorType === "Top" || /^cursor-top-/.test(entry.entryId || "")) {
                        previousCursor = content.value || previousCursor;
                        continue;
                    }
                    const result = content.itemContent?.user_results?.result;
                    const user = parseMemberUser(result);
                    if (user) users.push(user);
                }
                const listId = xhr.storage.list_id;
                if (listId) {
                    if (nextCursor && nextCursor !== "0") cursors[`list-members-${listId}-bottom`] = nextCursor;
                    if (previousCursor && previousCursor !== "0") cursors[`list-members-${listId}-top`] = previousCursor;
                }
                return {users: users, next_cursor_str: nextCursor, previous_cursor_str: previousCursor};
            } catch (e) {
                console.error("Error parsing list members", e);
                return empty;
            }
        },
    },
    // For you lives in the list pickers as a synthetic entry; the real lists follow it.
    {
        path: "/1.1/lists/ownerships.json",
        method: "GET",
        afterRequest: (xhr) => injectForYouList(xhr, "lists"),
    },
    {
        path: "/1.1/lists/subscriptions.json",
        method: "GET",
        afterRequest: (xhr) => injectForYouList(xhr, "lists"),
    },
    {
        path: "/1.1/lists/list.json",
        method: "GET",
        afterRequest: (xhr) => injectForYouList(xhr, null),
    },
    // bundle.js resolves a list column's title through lists/show.json when its name
    // cache misses, so answer the synthetic ids locally and never hit the network.
    {
        path: "/1.1/lists/show.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                const listId = new URL(xhr.modUrl).searchParams.get("list_id");
                if (algoLists.has(listId)) xhr.storage.algoListId = listId;
            } catch (e) {
                console.error(e);
            }
        },
        openHandler: (xhr, method, url, async, username, password) => {
            if (!xhr.storage.algoListId) xhr.open(method, url, async, username, password);
        },
        sendHandler: (xhr, body) => {
            if (xhr.storage.algoListId) emulateResponse(xhr);
            else xhr.send(body);
        },
        afterRequest: (xhr) =>
            xhr.storage.algoListId ? buildAlgoList(xhr.storage.algoListId) : xhr.responseText,
    },
    // List timeline
    {
        path: "/1.1/lists/statuses.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let variables = { count: 40, includePromotedContent: false };
                let features = {"rweb_video_screen_enabled":false,"payments_enabled":false,"profile_label_improvements_pcf_label_in_post_enabled":true,"rweb_tipjar_consumption_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"premium_content_api_read_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"responsive_web_grok_analyze_button_fetch_trends_enabled":false,"responsive_web_grok_analyze_post_followups_enabled":true,"responsive_web_jetfuel_frame":true,"responsive_web_grok_share_attachment_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"responsive_web_grok_show_grok_translated_post":false,"responsive_web_grok_analysis_button_from_backend":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_grok_image_annotation_enabled":true,"responsive_web_grok_community_note_auto_translation_is_enabled":false,"responsive_web_enhance_cards_enabled":false};

                let list_id = params.get("list_id");
                let max_id = params.get("max_id");
                let since_id = params.get("since_id");

                // The reserved ids are not lists at all: they are the ranked home feed.
                let feed = algoLists.get(String(list_id));
                if (!feed && /^90000000000/.test(String(list_id))) {
                    // A column saved by an older build can carry an id this build has
                    // not registered; recover the tag from the persisted map.
                    const tag = Object.keys(topicListIds).find(
                        (t) => String(topicListIds[t]) === String(list_id)
                    );
                    if (tag) {
                        const topic = ALGO_TOPIC_CATALOG.find((t) => String(t.tag) === tag);
                        feed = { tag: tag, name: topic ? topic.name : "Topic" };
                        algoLists.set(String(list_id), feed);
                        console.info("[OTD] adopted reserved id", list_id, "as", feed.name);
                    }
                }
                if (feed) {
                    const user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? getCurrentUserId();
                    xhr.storage.user_id = user_id;
                    xhr.storage.list_id = String(list_id);
                    xhr.storage.isForYou = true;
                    const ns = `algo-${list_id}-${user_id}`;
                    xhr.storage.algoNs = ns;
                    let variables = {
                        count: 40,
                        includePromotedContent: true,
                        latestControlAvailable: true,
                        withCommunity: true,
                    };
                    if (feed.tag) variables.tag = feed.tag;
                    else variables.tag = FORYOU_TAG;
                    // A refresh click must land on the top of the ranked feed, not
                    // wherever the previous page left off.
                    // Stays set until a request actually uses it: the deck does not
                    // always poll the moment we ask, and a time window expired first.
                    const forceTop = Boolean(algoForceTop[String(list_id)]);
                    if (forceTop) delete algoForceTop[String(list_id)];
                    if (max_id && !forceTop) {
                        const bn = BigInt(max_id) + BigInt(1);
                        if (cursors[`${ns}-${bn}`]) variables.cursor = cursors[`${ns}-${bn}`];
                    }
                    if (since_id && !forceTop) {
                        const bn = BigInt(since_id);
                        if (cursors[`${ns}-${bn}-top`]) {
                            variables.cursor = cursors[`${ns}-${bn}-top`];
                            xhr.storage.cursor = true;
                            xhr.storage.since_id = since_id;
                        }
                    }
                    xhr.modUrl = `${NEW_API}/${HOME_TIMELINE_OP}/HomeTimeline?${generateParams(
                        HOME_TIMELINE_FEATURES,
                        variables
                    )}`;
                    return;
                }

                if (max_id) {
                    let bn = BigInt(params.get("max_id"));
                    bn += BigInt(1);
                    if (cursors[`list-${list_id}-${bn}`]) {
                        variables.cursor = cursors[`list-${list_id}-${bn}`];
                        xhr.storage.cursor = true;
                    }
                }
                if (since_id) {
                    let bn = BigInt(params.get("since_id"));
                    if (cursors[`list-${list_id}-${bn}-top`]) {
                        variables.cursor = cursors[`list-${list_id}-${bn}-top`];
                        xhr.storage.cursor = true;
                    }
                }
                variables.listId = list_id;
                xhr.storage.list_id = list_id;
                xhr.modUrl = `${NEW_API}/l411pL-GRg-AKo_a2rmYjg/ListLatestTweetsTimeline?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        openHandler: (xhr, method, url, async, username, password) => {
            const list_id = xhr.storage.list_id;
            if(!timings.list[list_id]) {
                timings.list[list_id] = 0;
            }
            if(Date.now() - timings.list[list_id] < refreshInterval && xhr.storage.cursor) {
                xhr.storage.cancelled = true;
            } else {
                xhr.open(method, url, async, username, password);
                timings.list[list_id] = Date.now();
            }
        },
        sendHandler: (xhr, data) => {
            if(xhr.storage.cancelled) {
                emulateResponse(xhr);
            } else {
                xhr.send(data);
            }
        },
        afterRequest: (xhr) => {
            if(xhr.storage.cancelled) {
                return [];
            }
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }

            if (xhr.storage.isForYou) {
                return parseAlgoHomeTimeline(xhr, data, xhr.storage.algoNs);
            }

            let list = data?.data?.list?.tweets_timeline?.timeline?.instructions?.find(
                (i) => i.type === "TimelineAddEntries"
            );
            if (!list) return [];
            list = list.entries;
            let tweets = [];
            for (let e of list) {
                if (e.entryId.startsWith("tweet-")) {
                    let res = e.content.itemContent.tweet_results.result;
                    let tweet = parseTweet(res);
                    if (tweet) {
                        tweets.push(tweet);
                    }
                } else if (e.entryId.startsWith("list-conversation-")) {
                    let lt = e.content.items;
                    for (let i = 0; i < lt.length; i++) {
                        let t = lt[i];
                        if (t.entryId.startsWith("tweet-") || t.entryId.includes("-tweet-")) {
                            let res = t.item.itemContent.tweet_results.result;
                            let tweet = parseTweet(res);
                            if (!tweet) continue;
                            tweets.push(tweet);
                        }
                    }
                }
            }

            if (tweets.length === 0) return tweets;

            tweets = tweets.filter(t => !t.user.muting && !t.user.blocking);

            // i didn't know they return tweets unsorted???
            tweets.sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            )

            let bottomCursor = list.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            );
            if (bottomCursor) {
                cursors[`list-${xhr.storage.list_id}-${tweets[tweets.length - 1].id_str}`] =
                    bottomCursor.content.value;
            }
            let topCursor = list.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-top-") ||
                    e.entryId.startsWith("cursor-top-")
            )?.content?.value;
            if (topCursor) {
                if(tweets[0]) cursors[`list-${xhr.storage.list_id}-${tweets[0].id_str}-top`] = topCursor;
                if(tweets[1]) cursors[`list-${xhr.storage.list_id}-${tweets[1].id_str}-top`] = topCursor;
            }

            return tweets;
        },
    },
    // User timeline
    {
        path: "/1.1/statuses/user_timeline.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let user_id = params.get("user_id");
                let variables = {
                    count: 20,
                    includePromotedContent: false,
                    withQuickPromoteEligibilityTweetFields: false,
                    withVoice: true,
                    withV2Timeline: true,
                };
                let features = {
                    rweb_lists_timeline_redesign_enabled: false,
                    responsive_web_graphql_exclude_directive_enabled: true,
                    verified_phone_label_enabled: false,
                    creator_subscriptions_tweet_preview_api_enabled: true,
                    responsive_web_graphql_timeline_navigation_enabled: true,
                    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
                    tweetypie_unmention_optimization_enabled: true,
                    responsive_web_edit_tweet_api_enabled: true,
                    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
                    view_counts_everywhere_api_enabled: true,
                    longform_notetweets_consumption_enabled: true,
                    responsive_web_twitter_article_tweet_consumption_enabled: false,
                    tweet_awards_web_tipping_enabled: false,
                    freedom_of_speech_not_reach_fetch_enabled: true,
                    standardized_nudges_misinfo: true,
                    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
                    longform_notetweets_rich_text_read_enabled: true,
                    longform_notetweets_inline_media_enabled: true,
                    responsive_web_media_download_video_enabled: false,
                    responsive_web_enhance_cards_enabled: false,
                };

                if (!user_id) {
                    variables.userId = getCurrentUserId();
                } else {
                    variables.userId = user_id;
                }
                let since_id = params.get("since_id");
                let max_id = params.get("max_id");
                if (max_id) {
                    let bn = BigInt(params.get("max_id"));
                    bn += BigInt(1);
                    if (cursors[`${variables.userId}-${bn}`]) {
                        variables.cursor = cursors[`${variables.userId}-${bn}`];
                        xhr.storage.cursor = true;
                    }
                }
                if (since_id) {
                    let bn = BigInt(params.get("since_id"));
                    if (cursors[`${variables.userId}-${bn}-top`]) {
                        variables.cursor = cursors[`${variables.userId}-${bn}-top`];
                        xhr.storage.cursor = true;
                    }
                }
                xhr.storage.user_id = variables.userId;

                xhr.modUrl = `${NEW_API}/wxoVeDnl0mP7VLhe6mTOdg/UserTweetsAndReplies?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
            // delete xhr.modReqHeaders["x-act-as-user-id"];
        },
        openHandler: (xhr, method, url, async, username, password) => {
            const user_id = xhr.storage.user_id;
            if(!timings.user[user_id]) {
                timings.user[user_id] = 0;
            }
            if(Date.now() - timings.user[user_id] < refreshInterval && xhr.storage.cursor) {
                xhr.storage.cancelled = true;
            } else {
                xhr.open(method, url, async, username, password);
                timings.user[user_id] = Date.now();
            }
        },
        sendHandler: (xhr, data) => {
            if(xhr.storage.cancelled) {
                emulateResponse(xhr);
            } else {
                xhr.send(data);
            }
        },
        afterRequest: (xhr) => {
            if(xhr.storage.cancelled) {
                return [];
            }
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }
            let instructions = data?.data?.user?.result?.timeline_v2?.timeline?.instructions;
            let entries = instructions?.find((e) => e.type === "TimelineAddEntries");
            if (!entries) {
                return [];
            }
            entries = entries.entries;
            let tweets = [];
            for (let entry of entries) {
                if (entry.entryId.startsWith("tweet-")) {
                    let result = entry.content.itemContent.tweet_results.result;
                    let tweet = parseTweet(result);
                    if (tweet) {
                        tweets.push(tweet);
                    }
                } else if (entry.entryId.startsWith("profile-conversation-")) {
                    let items = entry.content.items;
                    for (let i = 0; i < items.length; i++) {
                        let item = items[i];
                        let result = item.item.itemContent.tweet_results.result;
                        if (item.entryId.startsWith("tweet-") || item.entryId.includes("-tweet-")) {
                            let tweet = parseTweet(result);
                            if (tweet && tweet.user.id_str === xhr.storage.user_id) {
                                tweets.push(tweet);
                            }
                        }
                    }
                }
            }

            if (tweets.length === 0) return tweets;

            // i didn't know they return tweets unsorted???
            tweets.sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );

            let bottomCursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            ).content.value;
            if (bottomCursor) {
                cursors[`${xhr.storage.user_id}-${tweets[tweets.length - 1].id_str}`] = bottomCursor;
            }
            let topCursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-top-") ||
                    e.entryId.startsWith("cursor-top-")
            )?.content?.value;
            if (topCursor) {
                if(tweets[0]) cursors[`${xhr.storage.user_id}-${tweets[0].id_str}-top`] = topCursor;
                if(tweets[1]) cursors[`${xhr.storage.user_id}-${tweets[1].id_str}-top`] = topCursor;
            }

            let pinEntry = instructions.find((e) => e.type === "TimelinePinEntry");
            if (
                pinEntry &&
                pinEntry.entry &&
                pinEntry.entry.content &&
                pinEntry.entry.content.itemContent
            ) {
                let result = pinEntry.entry.content.itemContent.tweet_results.result;
                let pinnedTweet = parseTweet(result);
                if (pinnedTweet) {
                    let tweetTimes = tweets.map((t) => [
                        t.id_str,
                        new Date(t.created_at).getTime(),
                    ]);
                    tweetTimes.push([
                        pinnedTweet.id_str,
                        new Date(pinnedTweet.created_at).getTime(),
                    ]);
                    tweetTimes.sort((a, b) => b[1] - a[1]);
                    let index = tweetTimes.findIndex((t) => t[0] === pinnedTweet.id_str);
                    if (index !== tweets.length) {
                        tweets.splice(index, 0, pinnedTweet);
                    }
                }
            }

            return tweets;
        },
    },
    // Bookmarks timeline
    {
        path: "/1.1/statuses/bookmarks.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let variables = {
                    "count": 40,
                    "includePromotedContent":false
                };
                let features = {"graphql_timeline_v2_bookmark_timeline":true,"blue_business_profile_image_shape_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"tweetypie_unmention_optimization_enabled":true,"vibe_api_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":false,"interactive_text_enabled":true,"responsive_web_text_conversations_enabled":false,"longform_notetweets_rich_text_read_enabled":true,"responsive_web_enhance_cards_enabled":false};

                // Several accounts can feed one Bookmarks column, so the cursor and the
                // receive times are kept per account; keying them by tweet id alone mixed
                // the accounts up (#545).
                const bookmarkUser = xhr.modReqHeaders["x-act-as-user-id"] ?? getCurrentUserId();
                xhr.storage.user_id = bookmarkUser;
                let max_id = params.get("max_id");
                if (max_id) {
                    let bn = BigInt(params.get("max_id"));
                    bn += BigInt(1);
                    if (cursors[`bookmarks-${bookmarkUser}-${bn}`]) {
                        variables.cursor = cursors[`bookmarks-${bookmarkUser}-${bn}`];
                    }
                    if(bookmarkTimes[`${bookmarkUser}-${bn}`]) {
                        xhr.storage.time = bookmarkTimes[`${bookmarkUser}-${bn}`];
                    }
                }

                xhr.modUrl = `${NEW_API}/3OjEFzT2VjX-X7w4KYBJRg/Bookmarks?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
            // delete xhr.modReqHeaders["x-act-as-user-id"];
        },
        // artificially slow down, because theres an invisible rate limit that gets hit after a few hours
        responseHeaderOverride: {
            "x-rate-limit-limit": (value) => {
                return Math.floor(+value/5);
            },
            "x-rate-limit-remaining": (value) => {
                return Math.floor(+value/5);
            },
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }
            // if (data.errors && data.errors[0]) {
            //     return [];
            // }
            let instructions = data?.data?.bookmark_timeline_v2?.timeline?.instructions;
            let entries = instructions?.find((e) => e.type === "TimelineAddEntries");
            if (!entries) {
                return [];
            }
            entries = entries.entries;
            let tweets = [];
            for (let entry of entries) {
                if (entry.entryId.startsWith("tweet-")) {
                    let result = entry.content.itemContent.tweet_results.result;
                    let tweet;
                    try {
                        tweet = parseTweet(result);
                    } catch (e) {
                        // One odd entry should not empty the whole column.
                        console.warn("error parsing bookmark", e);
                    }
                    if (tweet) {
                        tweets.push(tweet);
                    }
                } else if (entry.entryId.startsWith("profile-conversation-")) {
                    let items = entry.content.items;
                    for (let i = 0; i < items.length; i++) {
                        let item = items[i];
                        let result = item.item.itemContent.tweet_results.result;
                        if (item.entryId.startsWith("tweet-") || item.entryId.includes("-tweet-")) {
                            let tweet;
                            try {
                                tweet = parseTweet(result);
                            } catch (e) {
                                console.warn("error parsing bookmark", e);
                            }
                            if (tweet && tweet.user.id_str === xhr.storage.user_id) {
                                tweets.push(tweet);
                            }
                        }
                    }
                }
            }

            if (tweets.length === 0) return tweets;

            for(let i = 0; i < tweets.length; i++) {
                const tweet = tweets[i];
                const bookmarkKey = (id) => `${xhr.storage.user_id}-${id}`;
                tweet.receiveTime = bookmarkTimes[bookmarkKey(tweet.id_str)] ?? ((xhr.storage.time ?? Date.now()) - i);
                bookmarkTimes[bookmarkKey(tweet.id_str)] = tweet.receiveTime;
            }

            let cursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            ).content.value;
            if (cursor) {
                cursors[`bookmarks-${xhr.storage.user_id}-${tweets[tweets.length - 1].id_str}`] = cursor;
            }

            return tweets;
        },
    },
    // Notifications column
    {
        path: "/1.1/activity/about_me.json",
        method: "GET",
        beforeRequest: (xhr) => {
            const params = new URLSearchParams(xhr.modUrl);
            const since_id = params.get("since_id");
            const max_id = params.get("max_id");
            const user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? params.get("user_id") ?? getCurrentUserId();
            let cursor;
            if(since_id && cursors[`notifications-${user_id}-top`]) {
                cursor = cursors[`notifications-${user_id}-top`];
            } else if(max_id && cursors[`notifications-${user_id}-bottom`]) {
                cursor = cursors[`notifications-${user_id}-bottom`];
            }

            xhr.modUrl = `https://${location.hostname}/i/api/2/notifications/all.json?include_profile_interstitial_type=1&include_blocking=1&include_blocked_by=1&include_followed_by=1&include_want_retweets=1&include_mute_edge=1&include_can_dm=1&include_can_media_tag=1&include_ext_has_nft_avatar=1&include_ext_is_blue_verified=1&include_ext_verified_type=1&include_ext_profile_image_shape=1&skip_status=1&cards_platform=Web-12&include_cards=1&include_ext_alt_text=true&include_ext_limited_action_results=true&include_quote_count=true&include_reply_count=1&tweet_mode=extended&include_ext_views=true&include_entities=true&include_user_entities=true&include_ext_media_color=true&include_ext_media_availability=true&include_ext_sensitive_media_warning=true&include_ext_trusted_friends_metadata=true&send_error_codes=true&simple_quoted_tweet=true&count=20&requestContext=launch&ext=mediaStats%2ChighlightedLabel%2ChasNftAvatar%2CvoiceInfo%2CbirdwatchPivot%2CsuperFollowMetadata%2CunmentionInfo%2CeditControl${cursor ? `&cursor=${cursor}` : ''}`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.storage.user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? getCurrentUserId();
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = navigator.language.split("-")[0];
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            if(xhr.storage.notifications) {
                return xhr.storage.notifications;
            }
            try {
                const response = JSON.parse(xhr.responseText);
                const entries = response.timeline.instructions.find((i) => i.addEntries).addEntries.entries;
                const go = response.globalObjects;
                const notifications = [];
                for(let entry of entries) {
                    try {
                        if(entry.entryId.startsWith("notification-")) {
                            const sortIndex = entry.sortIndex;
                            const item = entry.content.item;
                            const type = item.clientEventInfo.element;
                            const notif = item.content.notification;
    
                            switch(type) {
                                case "users_retweeted_your_retweet":
                                case "users_retweeted_your_tweet":
                                case "user_liked_multiple_tweets": 
                                case "users_liked_your_retweet":
                                case "users_liked_your_tweet": {
                                    const payload = notificationPayload(go, item);
                                    const users = payload.users;
                                    const tweets = payload.tweets;
                                    if (!users.length || !tweets.length) continue;
                                    let i = 0;
                                    for(const userId of users) {
                                        for(const tweetId of tweets) {
                                            const tweet = go.tweets[tweetId];
                                            const user = go.users[userId];
                                            const action = type === "users_retweeted_your_tweet" || type === "users_retweeted_your_retweet" ? "retweet" : "favorite";
                                            if(!tweet || !user) continue;
                                            const id = `${tweetId}-${userId}-${action}`;
                                            if(seenNotifications.includes(id)) continue;
                                            seenNotifications.push(id);
                                            const notifSortIndex = +sortIndex - (i++);
                                            tweet.user = go.users[tweet.user_id_str];
                                            if(tweet.quoted_status_id_str) {
                                                tweet.quoted_status = go.tweets[tweet.quoted_status_id_str];
                                                tweet.quoted_status.user = go.users[tweet.quoted_status.user_id_str];
                                            }
    
                                            const sources = [user];
                                            const targets = [tweet];
                                            const target_objects = [tweet];
                                            notifications.push({
                                                action,
                                                created_at: formatTwitterStyle(new Date(notifSortIndex)),
                                                max_position: notifSortIndex+"",
                                                min_position: notifSortIndex+"",
                                                sources,
                                                sources_size: sources.length,
                                                target_objects,
                                                target_objects_size: target_objects.length,
                                                targets,
                                                targets_size: targets.length,
                                            })
                                        }
                                    }
                                    break;
                                }
                                case "user_mentioned_you":
                                case "user_replied_to_your_tweet": 
                                case "user_quoted_your_tweet":{
                                    const payload = notificationPayload(go, item);
                                    const tweetId = (item.content.tweet && item.content.tweet.id) || payload.tweets[0];
                                    const tweet = tweetId ? go.tweets[tweetId] : null;
                                    // The entry may not name the tweet author; fall back to the
                                    // account that produced the notification (#549).
                                    if (!tweet) continue;
                                    tweet.user = go.users[tweet.user_id_str] || (payload.users[0] ? go.users[payload.users[0]] : null);
                                    const type = item.clientEventInfo.element === "user_mentioned_you" ? "mention" : item.clientEventInfo.element === "user_replied_to_your_tweet" ? "reply" : "quote";
                                    
                                    const id = `${tweetId}-${tweet.user_id_str}-${type}`;
                                    if(seenNotifications.includes(id)) continue;
                                    seenNotifications.push(id);
    
                                    if(tweet.quoted_status_id_str) {
                                        tweet.quoted_status = go.tweets[tweet.quoted_status_id_str];
                                        tweet.quoted_status.user = go.users[tweet.quoted_status.user_id_str];
                                    }
                                    
                                    notifications.push({
                                        action: type,
                                        created_at: formatTwitterStyle(new Date(+sortIndex)),
                                        max_position: sortIndex+"",
                                        min_position: sortIndex+"",
                                        sources: [tweet.user],
                                        sources_size: 1,
                                        target_objects: [tweet],
                                        target_objects_size: 1,
                                        targets: [tweet],
                                        targets_size: 1,
                                    });
                                    break;
                                }
                                case "follow_from_recommended_user":
                                case "users_followed_you": {
                                    const users = notificationPayload(go, item).users;
                                    for(const userId of users) {
                                        const user = go.users[userId];
                                        if(!user) continue;
                                        const id = `${userId}-follow`;
                                        if(seenNotifications.includes(id)) continue;
                                        seenNotifications.push(id);
                                        notifications.push({
                                            action: "follow",
                                            created_at: formatTwitterStyle(new Date(+sortIndex)),
                                            max_position: sortIndex+"",
                                            min_position: sortIndex+"",
                                            sources: [user],
                                            sources_size: 1,
                                            target_objects: [user],
                                            target_objects_size: 1,
                                            targets: [user],
                                            targets_size: 1
                                        });
                                    }
                                    break;
                                }
                                case "generic_login_notification":
                                case "generic_acid_notification":
                                case "generic_safety_label_added":
                                    break;
                                default:
                                    console.warn(`Unknown notification type: ${type}`);
                            }
                        }
                    } catch (e) {
                        console.error(`Error parsing notification`, JSON.stringify(entry));
                    }
                }
                xhr.storage.notifications = notifications;
                const cursorTop = entries.find(
                    (e) =>
                        e.entryId.startsWith("sq-cursor-top-") ||
                        e.entryId.startsWith("cursor-top-")
                )?.content?.operation?.cursor?.value;
                if(cursorTop) {
                    cursors[`notifications-${xhr.storage.user_id}-top`] = cursorTop;
                }
                const cursorBottom = entries.find(
                    (e) =>
                        e.entryId.startsWith("sq-cursor-bottom-") ||
                        e.entryId.startsWith("cursor-bottom-")
                )?.content?.operation?.cursor?.value;
                if(cursorBottom) {
                    cursors[`notifications-${xhr.storage.user_id}-bottom`] = cursorBottom;
                }
                return notifications;
            } catch (e) {
                console.error(`Error parsing notifications`, e);
                return [];
            }
        },
    },
    // Mentions timeline
    {
        path: "/1.1/statuses/mentions_timeline.json",
        method: "GET",
        beforeRequest: (xhr) => {
            const params = new URLSearchParams(xhr.modUrl);
            const since_id = params.get("since_id");
            const max_id = params.get("max_id");
            const user_id = xhr.modReqHeaders["x-act-as-user-id"] ?? params.get("user_id") ?? getCurrentUserId();
            xhr.storage.user_id = user_id;
            let cursor;
            if(since_id && cursors[`mentions-${user_id}-top`]) {
                cursor = cursors[`mentions-${user_id}-top`];
            } else if(max_id && cursors[`mentions-${user_id}-bottom`]) {
                cursor = cursors[`mentions-${user_id}-bottom`];
            }

            xhr.modUrl = `https://${location.hostname}/i/api/2/notifications/mentions.json?include_profile_interstitial_type=1&include_blocking=1&include_blocked_by=1&include_followed_by=1&include_want_retweets=1&include_mute_edge=1&include_can_dm=1&include_can_media_tag=1&include_ext_has_nft_avatar=1&include_ext_is_blue_verified=1&include_ext_verified_type=1&include_ext_profile_image_shape=1&skip_status=1&cards_platform=Web-12&include_cards=1&include_ext_alt_text=true&include_ext_limited_action_results=true&include_quote_count=true&include_reply_count=1&tweet_mode=extended&include_ext_views=true&include_entities=true&include_user_entities=true&include_ext_media_color=true&include_ext_media_availability=true&include_ext_sensitive_media_warning=true&include_ext_trusted_friends_metadata=true&send_error_codes=true&simple_quoted_tweet=true&count=20&requestContext=launch&ext=mediaStats%2ChighlightedLabel%2ChasNftAvatar%2CvoiceInfo%2CbirdwatchPivot%2CsuperFollowMetadata%2CunmentionInfo%2CeditControl${cursor ? `&cursor=${cursor}` : ''}`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            try {
                const response = JSON.parse(xhr.responseText);
                const entries = response.timeline.instructions.find((i) => i.addEntries).addEntries.entries;
                const go = response.globalObjects;
                const tweets = [];
                for(let entry of entries) {
                    if(entry.entryId.startsWith("notification-")) {
                        const sortIndex = entry.sortIndex;
                        const item = entry.content.item;
                        const type = item.clientEventInfo.element;

                        switch(type) {
                            case "user_mentioned_you":
                            case "user_replied_to_your_tweet": 
                            case "user_quoted_your_tweet":{
                                const payload = notificationPayload(go, item);
                                const tweetId = (item.content.tweet && item.content.tweet.id) || payload.tweets[0];
                                const tweet = tweetId ? go.tweets[tweetId] : null;
                                if (!tweet) continue;
                                tweet.user = go.users[tweet.user_id_str] || (payload.users[0] ? go.users[payload.users[0]] : null);

                                if(tweet.quoted_status_id_str) {
                                    tweet.quoted_status = go.tweets[tweet.quoted_status_id_str];
                                    tweet.quoted_status.user = go.users[tweet.quoted_status.user_id_str];
                                }
                                
                                tweets.push(tweet);
                                break;
                            }
                        }
                    }
                }
                const cursorTop = entries.find(
                    (e) =>
                        e.entryId.startsWith("sq-cursor-top-") ||
                        e.entryId.startsWith("cursor-top-")
                )?.content?.operation?.cursor?.value;
                if(cursorTop) {
                    cursors[`mentions-${xhr.storage.user_id}-top`] = cursorTop;
                }
                const cursorBottom = entries.find(
                    (e) =>
                        e.entryId.startsWith("sq-cursor-bottom-") ||
                        e.entryId.startsWith("cursor-bottom-")
                )?.content?.operation?.cursor?.value;
                if(cursorBottom) {
                    cursors[`mentions-${xhr.storage.user_id}-bottom`] = cursorBottom;
                }
                
                return tweets;
            } catch (e) {
                console.error(`Error parsing mentions`, e);
                return [];
            }
        }
    },
    // User likes timeline
    {
        path: "/1.1/favorites/list.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let user_id = params.get("user_id") ?? getCurrentUserId();
                let variables = {
                    "userId": user_id,
                    "count": 50,
                    "includePromotedContent": false,
                    "withSuperFollowsUserFields": true,
                    "withDownvotePerspective": false,
                    "withReactionsMetadata": false,
                    "withReactionsPerspective": false,
                    "withSuperFollowsTweetFields": true,
                    "withClientEventToken": false,
                    "withBirdwatchNotes": false,
                    "withVoice": true,
                    "withV2Timeline": true
                };
                let features = {
                    "dont_mention_me_view_api_enabled": true,
                    "interactive_text_enabled": true,
                    "responsive_web_uc_gql_enabled": false,
                    "vibe_tweet_context_enabled": false,
                    "responsive_web_edit_tweet_api_enabled": false,
                    "standardized_nudges_misinfo": false,
                    "responsive_web_enhance_cards_enabled": false
                };

                let max_id = params.get("max_id");
                if (max_id) {
                    let bn = BigInt(params.get("max_id"));
                    bn += BigInt(1);
                    if (cursors[`${variables.userId}-${bn}-likes`]) {
                        variables.cursor = cursors[`${variables.userId}-${bn}-likes`];
                    }
                }
                xhr.storage.user_id = variables.userId;

                xhr.modUrl = `${NEW_API}/vni8vUvtZvJoIsl49VPudg/Likes?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
            // delete xhr.modReqHeaders["x-act-as-user-id"];
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }
            // if (data.errors && data.errors[0]) {
            //     return [];
            // }
            let instructions = data?.data?.user?.result?.timeline_v2?.timeline?.instructions;
            let entries = instructions?.find((e) => e.type === "TimelineAddEntries");
            if (!entries) {
                return [];
            }
            entries = entries.entries;

            let tweets = entries
                .filter(e => e.entryId.startsWith('tweet-') && e.content.itemContent.tweet_results.result)
                .map(e => parseTweet(e.content.itemContent.tweet_results.result))
                .filter(e => e);

            if (tweets.length === 0) return tweets;

            let cursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            ).content.value;
            if (cursor) {
                cursors[`${xhr.storage.user_id}-${tweets[tweets.length - 1].id_str}-likes`] = cursor;
            }

            // i didn't know they return tweets unsorted???
            tweets.sort(
                (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
            );

            return tweets;
        },
    },
    // Liking / unliking
    {
        path: /\/1\.1\/favorites\/.*\.json/,
        method: "POST",
        beforeRequest: (xhr) => {
            const isFavorite = xhr.modUrl.includes("create.json");
            xhr.storage.isFavorite = isFavorite;

            xhr.modUrl = isFavorite ? 
                `https://${location.hostname}/i/api/graphql/lI07N6Otwv1PhnEgXILM7A/FavoriteTweet` : 
                `https://${location.hostname}/i/api/graphql/ZYKSe-w7KEslx3JhSIk5LA/UnfavoriteTweet`;
        },
        sendHandler: (xhr, data) => {
            const tweet_id = new URLSearchParams(data).get("id");
            xhr.send(JSON.stringify({"variables":{"tweet_id":tweet_id},"queryId":xhr.storage.isFavorite ? "lI07N6Otwv1PhnEgXILM7A" : "ZYKSe-w7KEslx3JhSIk5LA"}));
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            return {};
        },
    },
    // Collections
    {
        path: /\/1\.1\/collections\/.*\.json/,
        method: "GET",
        openHandler: () => {},
        sendHandler: emulateResponse,
        afterRequest: (xhr) => {
            xhr._status = 404;
            return "";
        },
    },
    {
        path: /\/1\.1\/collections\/.*\.json/,
        method: "POST",
        openHandler: () => {},
        sendHandler: emulateResponse,
        afterRequest: (xhr) => {
            xhr._status = 404;
            return "";
        },
    },
    // User profile
    {
        path: "/1.1/users/show.json",
        method: "GET",
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
    },
    // Search
    {
        path: "/1.1/search/universal.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let variables = {
                    rawQuery: params.get("q"),
                    count: 20,
                    querySource: "typed_query",
                    product: "Latest",
                };
                let features = {"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"tweetypie_unmention_optimization_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"rweb_video_timestamps_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_enhance_cards_enabled":false};

                xhr.storage.query = variables.rawQuery;
                xhr.storage.cursor = params.get("since_id");
                xhr.modUrl = `${NEW_API}/l0dLMlz_fHji3FT8AfrvxA/SearchTimeline?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        openHandler: (xhr, method, url, async, username, password) => {
            if(!timings.search[xhr.storage.query]) {
                timings.search[xhr.storage.query] = 0;
            }
            if(Date.now() - timings.search[xhr.storage.query] < 60000*1.5 && xhr.storage.cursor) {
                xhr.storage.cancelled = true;
            } else {
                xhr.open(method, url, async, username, password);
                timings.search[xhr.storage.query] = Date.now();
            }
        },
        sendHandler: (xhr, data) => {
            if(xhr.storage.cancelled) {
                emulateResponse(xhr);
            } else {
                xhr.send(data);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            if(xhr.storage.cancelled) {
                return [];
            }
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }
            // if (data.errors && data.errors[0]) {
            //     return [];
            // }
            let instructions = data?.data?.search_by_raw_query?.search_timeline?.timeline?.instructions;
            let entries = instructions?.find((i) => i.entries);
            if (!entries) {
                return [];
            }
            entries = entries.entries;
            let res = [];
            for (let entry of entries) {
                if (entry.entryId.startsWith("sq-I-t-") || entry.entryId.startsWith("tweet-")) {
                    let result = entry.content.itemContent.tweet_results.result;

                    if (entry.content.itemContent.promotedMetadata) {
                        continue;
                    }
                    let tweet = parseTweet(result);
                    if (!tweet) {
                        continue;
                    }
                    res.push(tweet);
                }
            }
            let cursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            );
            if (cursor) {
                cursor = cursor.content.value;
            } else {
                cursor = instructions.find(
                    (e) =>
                        e.entry_id_to_replace &&
                        (e.entry_id_to_replace.startsWith("sq-cursor-bottom-") ||
                            e.entry_id_to_replace.startsWith("cursor-bottom-"))
                );
                if (cursor) {
                    cursor = cursor.entry.content.value;
                } else {
                    cursor = null;
                }
            }

            return {
                metadata: {
                    cursor,
                    refresh_interval_in_sec: 30,
                },
                modules: res.map((t) => ({ status: { data: t } })),
            };
        },
    },
    // User search
    {
        path: "/1.1/users/search.json",
        method: "GET",
        beforeRequest: (xhr) => {
            try {
                let url = new URL(xhr.modUrl);
                let params = new URLSearchParams(url.search);
                let variables = {
                    rawQuery: params.get("q"),
                    count: 20,
                    querySource: "typed_query",
                    product: "People",
                };
                let features = {
                    rweb_lists_timeline_redesign_enabled: false,
                    responsive_web_graphql_exclude_directive_enabled: true,
                    verified_phone_label_enabled: false,
                    creator_subscriptions_tweet_preview_api_enabled: true,
                    responsive_web_graphql_timeline_navigation_enabled: true,
                    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
                    tweetypie_unmention_optimization_enabled: true,
                    responsive_web_edit_tweet_api_enabled: true,
                    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
                    view_counts_everywhere_api_enabled: true,
                    longform_notetweets_consumption_enabled: true,
                    responsive_web_twitter_article_tweet_consumption_enabled: false,
                    tweet_awards_web_tipping_enabled: false,
                    freedom_of_speech_not_reach_fetch_enabled: true,
                    standardized_nudges_misinfo: true,
                    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
                    longform_notetweets_rich_text_read_enabled: true,
                    longform_notetweets_inline_media_enabled: true,
                    responsive_web_media_download_video_enabled: false,
                    responsive_web_enhance_cards_enabled: false,
                };

                xhr.modUrl = `${NEW_API}/nK1dw4oV3k4w5TdtcAdSww/SearchTimeline?${generateParams(
                    features,
                    variables
                )}`;
            } catch (e) {
                console.error(e);
            }
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return [];
            }
            if (data.errors && data.errors[0]) {
                return [];
            }
            let instructions = data.data.search_by_raw_query.search_timeline.timeline.instructions;
            let entries = instructions.find((i) => i.entries);
            if (!entries) {
                return [];
            }
            entries = entries.entries;
            let res = [];
            for (let entry of entries) {
                if (entry.entryId.startsWith("sq-I-u-") || entry.entryId.startsWith("user-")) {
                    let result = entry.content.itemContent.user_results.result;
                    if (!result || !result.legacy) {
                        console.log("Bug: no user", entry);
                        continue;
                    }
                    let user = result.legacy;
                    user.id_str = result.rest_id;
                    res.push(user);
                }
            }
            let cursor = entries.find(
                (e) =>
                    e.entryId.startsWith("sq-cursor-bottom-") ||
                    e.entryId.startsWith("cursor-bottom-")
            );
            if (cursor) {
                cursor = cursor.content.value;
            } else {
                cursor = instructions.find(
                    (e) =>
                        e.entry_id_to_replace &&
                        (e.entry_id_to_replace.startsWith("sq-cursor-bottom-") ||
                            e.entry_id_to_replace.startsWith("cursor-bottom-"))
                );
                if (cursor) {
                    cursor = cursor.entry.content.value;
                } else {
                    cursor = null;
                }
            }

            return res;
        },
    },
    // Tweet creation
    {
        path: "/1.1/statuses/update.json",
        method: "POST",
        beforeRequest: (xhr) => {
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/oB-5XsHNAbjvARJEc8CZFw/CreateTweet`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        beforeSendBody: (xhr, body) => {
            let params = Object.fromEntries(new URLSearchParams(body));
            let variables = {
                tweet_text: params.status,
                media: {
                    media_entities: [],
                    possibly_sensitive: false,
                },
                semantic_annotation_ids: [],
                dark_request: false,
            };
            if (params.in_reply_to_status_id) {
                variables.reply = {
                    in_reply_to_tweet_id: params.in_reply_to_status_id,
                    exclude_reply_user_ids: [],
                };
                if (params.exclude_reply_user_ids) {
                    variables.reply.exclude_reply_user_ids =
                        params.exclude_reply_user_ids.split(",");
                }
            }
            if (params.media_ids) {
                variables.media.media_entities = params.media_ids
                    .split(",")
                    .map((id) => ({ media_id: id, tagged_users: [] }));
            }
            if (params.attachment_url) {
                variables.attachment_url = params.attachment_url;
            }

            return JSON.stringify({
                variables,
                features: {"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"tweetypie_unmention_optimization_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"articles_preview_enabled":true,"rweb_video_timestamps_enabled":true,"rweb_tipjar_consumption_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_enhance_cards_enabled":false},
                queryId: "oB-5XsHNAbjvARJEc8CZFw",
            });
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return {};
            }
            if (data.errors && data.errors[0]) {
                return {};
            }
            let tweet = parseTweet(data.data.create_tweet.tweet_results.result);
            return tweet;
        },
    },
    // Retweeting
    {
        path: /\/1.1\/statuses\/retweet\/(\d+).json/,
        method: "POST",
        beforeRequest: (xhr) => {
            let originalUrl = new URL(xhr.originalUrl);
            xhr.storage.tweet_id = originalUrl.pathname.match(
                /\/1.1\/statuses\/retweet\/(\d+).json/
            )[1];
            xhr.storage.retweeter = getCurrentUserId();
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/ojPdsZsimiJrUGLR1sjUtA/CreateRetweet`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
            if (xhr.modReqHeaders["x-act-as-user-id"]) {
                xhr.storage.retweeter = xhr.modReqHeaders["x-act-as-user-id"];
            }
        },
        beforeSendBody: (xhr, body) => {
            return JSON.stringify({
                variables: {
                    tweet_id: xhr.storage.tweet_id,
                    dark_request: false,
                },
                queryId: "ojPdsZsimiJrUGLR1sjUtA",
            });
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return {};
            }
            if (data.errors && data.errors[0]) {
                return {};
            }
            let res = data.data.create_retweet.retweet_results.result;
            let tweet = res.legacy;
            tweet.id_str = res.rest_id;
            if (!tweet.user) {
                tweet.user = {
                    id_str: xhr.storage.retweeter,
                };
            }
            return tweet;
        },
    },
    // Unretweeting
    {
        path: /\/1.1\/statuses\/unretweet\/(\d+).json/,
        method: "POST",
        beforeRequest: (xhr) => {
            let originalUrl = new URL(xhr.originalUrl);
            xhr.storage.tweet_id = originalUrl.pathname.match(
                /\/1.1\/statuses\/unretweet\/(\d+).json/
            )[1];
            xhr.storage.retweeter = getCurrentUserId();
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/iQtK4dl5hBmXewYZuEOKVw/DeleteRetweet`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
            if (xhr.modReqHeaders["x-act-as-user-id"]) {
                xhr.storage.retweeter = xhr.modReqHeaders["x-act-as-user-id"];
            }
        },
        beforeSendBody: (xhr, body) => {
            return JSON.stringify({
                variables: { source_tweet_id: xhr.storage.tweet_id, dark_request: false },
                queryId: "iQtK4dl5hBmXewYZuEOKVw",
            });
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return {};
            }
            if (data.errors && data.errors[0]) {
                return {};
            }
            let res = data.data.unretweet.source_tweet_results.result;
            let tweet = res.legacy;
            tweet.id_str = res.rest_id;
            if (!tweet.user) {
                tweet.user = {
                    id_str: xhr.storage.retweeter,
                };
            }
            return tweet;
        },
    },
    // Getting tweet details
    {
        path: /\/1.1\/statuses\/show\/(\d+).json/,
        method: "GET",
        beforeRequest: (xhr) => {
            let originalUrl = new URL(xhr.originalUrl);
            xhr.storage.tweet_id = originalUrl.pathname.match(
                /\/1.1\/statuses\/show\/(\d+).json/
            )[1];
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/KwGBbJZc6DBx8EKmyQSP7g/TweetDetail?variables=${encodeURIComponent(
                JSON.stringify({
                    focalTweetId: xhr.storage.tweet_id,
                    with_rux_injections: false,
                    includePromotedContent: false,
                    withCommunity: true,
                    withQuickPromoteEligibilityTweetFields: true,
                    withBirdwatchNotes: true,
                    withVoice: true,
                    withV2Timeline: true,
                })
            )}&features=${encodeURIComponent(
                JSON.stringify({
                    rweb_lists_timeline_redesign_enabled: false,
                    blue_business_profile_image_shape_enabled: true,
                    responsive_web_graphql_exclude_directive_enabled: true,
                    verified_phone_label_enabled: false,
                    creator_subscriptions_tweet_preview_api_enabled: false,
                    responsive_web_graphql_timeline_navigation_enabled: true,
                    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
                    tweetypie_unmention_optimization_enabled: true,
                    vibe_api_enabled: true,
                    responsive_web_edit_tweet_api_enabled: true,
                    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
                    view_counts_everywhere_api_enabled: true,
                    longform_notetweets_consumption_enabled: true,
                    tweet_awards_web_tipping_enabled: false,
                    freedom_of_speech_not_reach_fetch_enabled: true,
                    standardized_nudges_misinfo: true,
                    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: false,
                    interactive_text_enabled: true,
                    responsive_web_text_conversations_enabled: false,
                    longform_notetweets_rich_text_read_enabled: true,
                    longform_notetweets_inline_media_enabled: false,
                    responsive_web_enhance_cards_enabled: false,
                })
            )}`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return {};
            }
            if (data.errors && data.errors[0]) {
                return {};
            }
            let ic = data.data.threaded_conversation_with_injections_v2.instructions
                .find((i) => i.type === "TimelineAddEntries")
                .entries.find((e) => e.entryId === `tweet-${xhr.storage.tweet_id}`)
                .content.itemContent;
            let res = ic.tweet_results.result;
            let tweet = parseTweet(res);
            return tweet;
        },
    },
    {
        path: "/1.1/statuses/show.json",
        method: "GET",
        beforeRequest: (xhr) => {
            let originalUrl = new URL(xhr.originalUrl);
            xhr.storage.tweet_id = originalUrl.searchParams.get("id");
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/KwGBbJZc6DBx8EKmyQSP7g/TweetDetail?variables=${encodeURIComponent(
                JSON.stringify({
                    focalTweetId: xhr.storage.tweet_id,
                    with_rux_injections: false,
                    includePromotedContent: false,
                    withCommunity: true,
                    withQuickPromoteEligibilityTweetFields: true,
                    withBirdwatchNotes: true,
                    withVoice: true,
                    withV2Timeline: true,
                })
            )}&features=${encodeURIComponent(
                JSON.stringify({
                    rweb_lists_timeline_redesign_enabled: false,
                    blue_business_profile_image_shape_enabled: true,
                    responsive_web_graphql_exclude_directive_enabled: true,
                    verified_phone_label_enabled: false,
                    creator_subscriptions_tweet_preview_api_enabled: false,
                    responsive_web_graphql_timeline_navigation_enabled: true,
                    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
                    tweetypie_unmention_optimization_enabled: true,
                    vibe_api_enabled: true,
                    responsive_web_edit_tweet_api_enabled: true,
                    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
                    view_counts_everywhere_api_enabled: true,
                    longform_notetweets_consumption_enabled: true,
                    tweet_awards_web_tipping_enabled: false,
                    freedom_of_speech_not_reach_fetch_enabled: true,
                    standardized_nudges_misinfo: true,
                    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: false,
                    interactive_text_enabled: true,
                    responsive_web_text_conversations_enabled: false,
                    longform_notetweets_rich_text_read_enabled: true,
                    longform_notetweets_inline_media_enabled: false,
                    responsive_web_enhance_cards_enabled: false,
                })
            )}`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return {};
            }
            if (data.errors && data.errors[0]) {
                return {};
            }
            let ic = data.data.threaded_conversation_with_injections_v2.instructions
                .find((i) => i.type === "TimelineAddEntries")
                .entries.find((e) => e.entryId === `tweet-${xhr.storage.tweet_id}`)
                .content.itemContent;
            let res = ic.tweet_results.result;
            let tweet = parseTweet(res);
            return tweet;
        },
    },
    // Replies: TweetDeck asks api.x.com for /2/timeline/conversation/<id>.json and X
    // answers 403, so a tweet opens with no thread under it. Point the call at
    // TweetDetail and rebuild the v1.1 conversation payload processTimeline reads.
    {
        path: /\/2\/timeline\/conversation\/(\d+)\.json/,
        method: "GET",
        beforeRequest: (xhr) => {
            const originalUrl = new URL(xhr.originalUrl);
            xhr.storage.tweet_id = originalUrl.pathname.match(
                /\/2\/timeline\/conversation\/(\d+)\.json/
            )[1];
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/KwGBbJZc6DBx8EKmyQSP7g/TweetDetail?variables=${encodeURIComponent(
                JSON.stringify({
                    focalTweetId: xhr.storage.tweet_id,
                    with_rux_injections: false,
                    includePromotedContent: false,
                    withCommunity: true,
                    withQuickPromoteEligibilityTweetFields: true,
                    withBirdwatchNotes: true,
                    withVoice: true,
                    withV2Timeline: true,
                })
            )}&features=${encodeURIComponent(
                JSON.stringify({
                    rweb_lists_timeline_redesign_enabled: false,
                    blue_business_profile_image_shape_enabled: true,
                    responsive_web_graphql_exclude_directive_enabled: true,
                    verified_phone_label_enabled: false,
                    creator_subscriptions_tweet_preview_api_enabled: false,
                    responsive_web_graphql_timeline_navigation_enabled: true,
                    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
                    tweetypie_unmention_optimization_enabled: true,
                    vibe_api_enabled: true,
                    responsive_web_edit_tweet_api_enabled: true,
                    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
                    view_counts_everywhere_api_enabled: true,
                    longform_notetweets_consumption_enabled: true,
                    tweet_awards_web_tipping_enabled: false,
                    freedom_of_speech_not_reach_fetch_enabled: true,
                    standardized_nudges_misinfo: true,
                    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: false,
                    interactive_text_enabled: true,
                    responsive_web_text_conversations_enabled: false,
                    longform_notetweets_rich_text_read_enabled: true,
                    longform_notetweets_inline_media_enabled: false,
                    responsive_web_enhance_cards_enabled: false,
                })
            )}`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] = PUBLIC_TOKENS[0];
            // GraphQL answers 403 unless the session auth type and csrf header are set.
            xhr.modReqHeaders["X-Twitter-Auth-Type"] = "OAuth2Session";
            const csrf = document.cookie.match(/(?:^|;\s*)ct0=([0-9a-f]+)\s*(?:;|$)/);
            if (csrf) xhr.modReqHeaders["X-Csrf-Token"] = csrf[1];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return {};
            }
            if (data.errors && data.errors[0]) {
                return {};
            }
            const instructions =
                (data.data &&
                    data.data.threaded_conversation_with_injections_v2 &&
                    data.data.threaded_conversation_with_injections_v2.instructions) ||
                [];
            const addEntries = instructions.find((i) => i.type === "TimelineAddEntries");
            const source = (addEntries && addEntries.entries) || [];
            const tweets = {};
            const users = {};
            const entries = [];
            const remember = (result) => {
                const tweet = parseTweet(result);
                if (!tweet || !tweet.id_str) return null;
                tweets[String(tweet.id_str)] = tweet;
                if (tweet.user && tweet.user.id_str) users[String(tweet.user.id_str)] = tweet.user;
                return tweet;
            };
            for (const entry of source) {
                if (entry.entryId.startsWith("conversationthread-")) {
                    const components = ((entry.content && entry.content.items) || [])
                        .map((item) => remember(item.item && item.item.itemContent && item.item.itemContent.tweet_results && item.item.itemContent.tweet_results.result))
                        .filter(Boolean)
                        .map((tweet) => ({
                            conversationTweetComponent: { tweet: { id: String(tweet.id_str) } },
                        }));
                    if (!components.length) continue;
                    entries.push({
                        entryId: "conversationThread-" + entry.entryId.split("-")[1],
                        content: {
                            item: {
                                content: { conversationThread: { conversationComponents: components } },
                            },
                        },
                    });
                } else if (entry.entryId.startsWith("tweet-")) {
                    const result =
                        entry.content &&
                        entry.content.itemContent &&
                        entry.content.itemContent.tweet_results &&
                        entry.content.itemContent.tweet_results.result;
                    const tweet = remember(result);
                    if (!tweet) continue;
                    entries.push({
                        entryId: entry.entryId,
                        content: {
                            item: { content: { tweet: { id: String(tweet.id_str), displayType: "Tweet" } } },
                        },
                    });
                }
            }
            return { globalObjects: { tweets, users }, timeline: { instructions: [{ addEntries: { entries } }] } };
        },
    },

    // Tweet deletion
    {
        path: /\/1.1\/statuses\/destroy\/(\d+).json/,
        method: "POST",
        beforeRequest: (xhr) => {
            let originalUrl = new URL(xhr.originalUrl);
            xhr.storage.tweet_id = originalUrl.pathname.match(
                /\/1.1\/statuses\/destroy\/(\d+).json/
            )[1];
            xhr.modUrl = `https://${location.hostname}/i/api/graphql/VaenaVgh5q5ih7kvyVjgtg/DeleteTweet`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        beforeSendBody: (xhr, body) => {
            return JSON.stringify({
                variables: { tweet_id: xhr.storage.tweet_id, dark_request: false },
                queryId: "VaenaVgh5q5ih7kvyVjgtg",
            });
        },
    },
    // Tweet replies
    {
        path: /\/2\/timeline\/conversation\/(\d+).json/,
        method: "GET",
        beforeRequest: (xhr) => {
            let originalUrl = new URL(xhr.originalUrl);
            let params = new URLSearchParams(originalUrl.search);

            params.delete("ext");
            params.delete("include_ext_has_nft_avatar");
            params.delete("include_ext_is_blue_verified");
            params.delete("include_ext_verified_type");
            params.delete("include_ext_sensitive_media_warning");
            params.delete("include_ext_media_color");

            originalUrl.search = params.toString();

            xhr.modUrl = originalUrl.toString();
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            let data;
            try {
                data = JSON.parse(xhr.responseText);
            } catch (e) {
                console.error(e);
                return data;
            }
            if (data.errors && data.errors[0]) {
                return data;
            }
            for (let id in data.globalObjects.tweets) {
                let tweet = data.globalObjects.tweets[id];
                for (const status of [tweet, tweet.retweeted_status, tweet.quoted_status, tweet.retweeted_status?.quoted_status]) {
                    const card = parseTweetCard({ legacy: status?.card });
                    if (card) status.card = card;
                }

                if (!tweet.contributors) tweet.contributors = null;
                if (tweet.conversation_id_str)
                    tweet.conversation_id = exactId(tweet.conversation_id_str);
                if (!tweet.coordinates) tweet.coordinates = null;
                if (!tweet.conversation_muted) tweet.conversation_muted = false;
                if (!tweet.favorited) tweet.favorited = false;
                if (!tweet.geo) tweet.geo = null;
                if (!tweet.id) tweet.id = exactId(id);
                if (!tweet.in_reply_to_screen_name) tweet.in_reply_to_screen_name = null;
                if (!tweet.in_reply_to_status_id) tweet.in_reply_to_status_id = null;
                if (!tweet.in_reply_to_status_id_str) tweet.in_reply_to_status_id_str = null;
                if (!tweet.in_reply_to_user_id) tweet.in_reply_to_user_id = null;
                if (!tweet.in_reply_to_user_id_str) tweet.in_reply_to_user_id_str = null;
                if (!tweet.is_quote_status) tweet.is_quote_status = false;
                if (!tweet.place) tweet.place = null;
                if (!tweet.supplemental_language) tweet.supplemental_language = null;
                if (!tweet.retweeted) tweet.retweeted = false;
                if (!tweet.truncated) tweet.truncated = false;
                if (!tweet.user_id) tweet.user_id = exactId(tweet.user_id_str);
            }

            for (let id in data.globalObjects.users) {
                let user = data.globalObjects.users[id];

                if (!user.default_profile) user.default_profile = false;
                if (!user.default_profile_image) user.default_profile_image = false;
                if (!user.entities.description) user.entities.description = { urls: [] };
                if (!user.entities.description.urls) user.entities.description.urls = [];
                if (!user.entities.url) user.entities.url = { urls: [] };
                if (!user.entities.url.urls) user.entities.url.urls = [];
                if (!user.follow_request_sent) user.follow_request_sent = false;
                if (!user.following) user.following = false;
                if (!user.has_extended_profile) user.has_extended_profile = false;
                if (!user.is_translation_enabled) user.is_translation_enabled = false;
                if (!user.is_translator) user.is_translator = false;
                if (!user.followed_by) user.followed_by = false;
                if (!user.id) user.id = exactId(id);
                if (!user.lang) user.lang = null;
                if (!user.notifications) user.notifications = false;
                if (!user.profile_background_color) user.profile_background_color = "C0DEED";
                if (!user.profile_background_image_url)
                    user.profile_background_image_url =
                        "http://abs.twimg.com/images/themes/theme1/bg.png";
                if (!user.profile_background_image_url_https)
                    user.profile_background_image_url_https =
                        "https://abs.twimg.com/images/themes/theme1/bg.png";
                if (!user.profile_background_tile) user.profile_background_tile = false;
                if (!user.profile_link_color) user.profile_link_color = "1DA1F2";
                if (!user.profile_image_url && user.profile_image_url_https)
                    user.profile_image_url = user.profile_image_url_https.replace(
                        "https://",
                        "http://"
                    );
                if (!user.profile_sidebar_border_color)
                    user.profile_sidebar_border_color = "000000";
                if (!user.profile_sidebar_fill_color) user.profile_sidebar_fill_color = "DDEEF6";
                if (!user.profile_text_color) user.profile_text_color = "333333";
                if (!user.profile_use_background_image) user.profile_use_background_image = true;
                if (!user.protected) user.protected = false;
                if (!user.require_some_consent) user.require_some_consent = false;
                if (!user.time_zone) user.time_zone = null;
                if (!user.utc_offset) user.utc_offset = null;
                if (!user.verified) user.verified = false;
            }

            let entries = data.timeline.instructions.find((i) => i.addEntries);
            if (entries) {
                entries.addEntries.entries = entries.addEntries.entries.filter(
                    (e) => !e.entryId.startsWith("tweetComposer-")
                );
                for (let entry of entries.addEntries.entries) {
                    if (entry.entryId.startsWith("conversationThread-")) {
                        let newContent = {
                            item: {
                                content: {
                                    conversationThread: {
                                        conversationComponents: [],
                                    },
                                },
                            },
                        };
                        if (entry.content.timelineModule.items)
                            for (let item of entry.content.timelineModule.items) {
                                if (item.item && item.item.content && item.item.content.tweet) {
                                    newContent.item.content.conversationThread.conversationComponents.push(
                                        {
                                            conversationTweetComponent: {
                                                tweet: item.item.content.tweet,
                                            },
                                        }
                                    );
                                }
                            }
                        entry.content = newContent;
                    }
                }
            }

            return data;
        },
    },
    // getting user
    {
        path: "/1.1/account/verify_credentials.json",
        method: "GET",
        beforeRequest: (xhr) => {
            // xhr.modUrl = `https://x.com/home/`;
        },
        beforeSendHeaders: (xhr) => {
            // delete xhr.modReqHeaders["Content-Type"];
            // delete xhr.modReqHeaders["X-Twitter-Active-User"];
            // delete xhr.modReqHeaders["X-Twitter-Client-Language"];
            // delete xhr.modReqHeaders["X-Twitter-Auth-Type"];
            // delete xhr.modReqHeaders["Authorization"];
            // delete xhr.modReqHeaders["X-Csrf-Token"];
            xhr.storage.user_id = xhr.modReqHeaders["x-act-as-user-id"];
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = "en";
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];

        },
        afterRequest: (xhr) => {
            const data = JSON.parse(xhr.responseText);
            if (data.errors) console.warn('[OTD] verify_credentials returned errors', JSON.stringify(data.errors).slice(0, 150));
            try {
                if(!xhr.storage.user_id && !data.errors) {
                    localStorage.OTDverifiedUser = JSON.stringify(data);
                    verifiedUser = data;
                } 
            } catch (e) {
                console.error('error parsing verified user', e);
            }
            return data;
        },
        // afterRequest: (xhr) => {
        //     try {
        //         const state = extractAssignedJSON(xhr.responseText);
        //         const user_id = state.session.user_id;
        //         const user = state.entities.users.entities[user_id];
        //         if(!user) {
        //             console.error(`User not found: ${JSON.stringify(state)}`);
        //             if(localStorage.OTDverifiedUser) {
        //                 try {
        //                     verifiedUser = JSON.parse(localStorage.OTDverifiedUser);
        //                     console.warn("Using verified user from localStorage");
        //                     return verifiedUser;
        //                 } catch (e) {}
        //             }
        //             throw new Error('User not found');
        //         }
        //         verifiedUser = user;
        //         localStorage.OTDverifiedUser = JSON.stringify(user);
        //         return user;
        //     } catch (e) {
        //         console.error(`Failed to get user data`, e);
        //         return null;
        //     }
        // }
    },
    // DM messages
    {
        path: /\/1.1\/dm\/conversation\/(\d+)-(\d+).json/,
        method: "GET",
        afterRequest: (xhr) => {
            return xhr.responseText.replaceAll("\\/\\/ton.twitter.com\\/1.1", "\\/\\/ton.x.com\\/i");
        }
    },
    // Inbox
    {
        path: "/1.1/dm/user_updates.json",
        method: "GET",
        afterRequest: (xhr) => {
            return xhr.responseText.replaceAll("\\/\\/ton.twitter.com\\/1.1", "\\/\\/ton.x.com\\/i");
        }
    },
    // Translating tweets
    {
        path: "/1.1/translations/show.json",
        method: "GET",
        beforeRequest: (xhr) => {
            let url = new URL(xhr.modUrl);
            let params = new URLSearchParams(url.search);
            let tweet_id = params.get("id");
            let dest = params.get("dest");
            xhr.modUrl = `https://${location.hostname}/i/api/1.1/strato/column/None/tweetId=${tweet_id},destinationLanguage=None,translationSource=Some(Google),feature=None,timeout=None,onlyCached=None/translation/service/translateTweet`;
        },
        beforeSendHeaders: (xhr) => {
            xhr.modReqHeaders["Content-Type"] = "application/json";
            xhr.modReqHeaders["X-Twitter-Active-User"] = "yes";
            xhr.modReqHeaders["X-Twitter-Client-Language"] = navigator.language.split("-")[0];
            xhr.modReqHeaders["Authorization"] =
                PUBLIC_TOKENS[0];
            delete xhr.modReqHeaders["X-Twitter-Client-Version"];
        },
        afterRequest: (xhr) => {
            const response = JSON.parse(xhr.responseText);

            return JSON.stringify({
                text: response.translation,
                entities: response.entities,
                translated_lang: response.sourceLanguage,
            });
        }
    },

    // TweetDeck state
    {
        path: "/1.1/tweetdeck/clients/blackbird/all",
        method: "GET",
        openHandler: () => {},
        sendHandler: async (xhr) => {
            // On a cold start, TweetDeck asks for its initial state while account
            // verification is still in flight. Building the default settings needs
            // verifiedUser.id_str, so answer only after verification has run.
            const deadline = Date.now() + 20000;
            while (!settings && !verifiedUser?.id_str) {
                if (Date.now() >= deadline) {
                    // Verification never completed (a failed lazy chunk can block it).
                    // Answer anyway with the guarded settings below so TweetDeck can
                    // show its login screen instead of a spinner that never resolves.
                    console.warn('Account verification did not complete in time; answering with an empty account');
                    break;
                }
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            emulateResponse(xhr);
        },
        afterRequest: (xhr) => {
            const state = {
                client: {
                    columns: localStorage.OTDcolumnIds ? JSON.parse(localStorage.OTDcolumnIds) : [],
                    mtime: new Date().toISOString(),
                    name: "blackbird",
                    settings: settings ?? {
                        account_whitelist: verifiedUser?.id_str ? [`twitter:${verifiedUser.id_str}`] : [],
                        default_account: verifiedUser?.id_str ? `twitter:${verifiedUser.id_str}` : null,
                        recent_searches: [],
                        display_sensitive_media: false,
                        name_cache: {
                            customTimelines: {},
                            lists: {},
                            users: {}
                        },
                        navbar_width: "full-size",
                        previous_splash_version: "4.0.220811153004",
                        show_search_filter_callout: false,
                        show_trends_filter_callout: false,
                        theme: "light",
                        use_narrow_columns: null,
                        version: 2
                    },
                },
                columns: columns ?? {},
                decider: {},
                feeds: feeds ?? {},
                messages: [],
                new: true
            };
            if(!settings) {
                settings = state.client.settings;
                localStorage.OTDsettings = JSON.stringify(settings);
            }
            cleanUp();
            console.log('account state', state);

            return state;
        },
    },
    // emulate sending state data
    {
        path: "/1.1/tweetdeck/clients/blackbird",
        method: "POST",
        responseHeaderOverride: {
            "x-td-mtime": () => {
                return new Date().toISOString();
            },
        },
        openHandler: () => {},
        sendHandler: emulateResponse,
        beforeSendBody: (xhr, body) => {
            let json = JSON.parse(body);
            console.log('state push', json);
            if(json.columns) {
                localStorage.OTDcolumnIds = JSON.stringify(json.columns);
            }
            if(json.settings && settings) {
                for(let key in json.settings) {
                    settings[key] = json.settings[key];
                }
                localStorage.OTDsettings = JSON.stringify(settings);
            }
            cleanUp();
            return body;
        },
        afterRequest: (xhr) => {
            return "";
        }
    },
    // emulate sending feeds
    {
        path: "/1.1/tweetdeck/feeds",
        method: "POST",
        responseHeaderOverride: {
            "X-Td-Mtime": () => {
                return new Date().toISOString();
            },
        },
        openHandler: () => {},
        sendHandler: emulateResponse,
        beforeSendBody: (xhr, body) => {
            let json = JSON.parse(body);
            let ids = [];
            for(let i = 0; i < json.length; i++) {
                const id = json[i].id ?? generateID();
                ids.push(id);
                feeds[id] = json[i];
            }
            xhr.storage.ids = ids;
            localStorage.OTDfeeds = JSON.stringify(feeds);
            console.log('feeds push', json, ids);
            return body;
        },
        afterRequest: (xhr) => {
            return xhr.storage.ids;
        }
    },
    // emulate sending columns
    {
        path: "/1.1/tweetdeck/columns",
        method: "POST",
        responseHeaderOverride: {
            "X-Td-Mtime": () => {
                return new Date().toISOString();
            },
        },
        openHandler: () => {},
        sendHandler: emulateResponse,
        beforeSendBody: (xhr, body) => {
            let json = JSON.parse(body);
            let ids = [];
            for(let i = 0; i < json.length; i++) {
                const id = json[i].id ?? generateID();
                ids.push(id);
                columns[id] = json[i];
            }
            xhr.storage.ids = ids;
            localStorage.OTDcolumns = JSON.stringify(columns);
            console.log('columns push', json, ids);
            return body;
        },
        afterRequest: (xhr) => {
            return xhr.storage.ids;
        }
    },
    // tweetdeck stuff
    {
        path: "/decider",
        method: "GET",
        openHandler: () => {},
        sendHandler: emulateResponse,
        afterRequest: (xhr) => {
            console.log("Got decider");
            return {"decider":{"tweetdeck_subsequent_follows":true,"scheduler_write":true,"in_reply_to_indicator":true,"enable_cors_firefox":true,"create_moment":true,"simplified_edit_collection_flow":true,"suggest_refresh":true,"poll_streamed_feed_favorites":true,"disable_oauth_echo":true,"scheduler_read_visible":true,"upload_big_gifs":true,"cookie_force_migrate":true,"action_retweeted_retweet":true,"native_animated_gifs":true,"touchdeck_sidebar_v2":true,"account_settings_join_team_flow":true,"enable_rewrite_columns":true,"touchdeck_font_size_v2":true,"touchdeck_search_v2":true,"disable_typeahead_search_with_feather_v2":true,"dataminr_proxied_auth_flow":true,"disable_streaming":true,"abuse_emergency_filter_info":true,"poll_streamed_feed_home":true,"compose_quoted_tweet_as_attachment":true,"send_twitter_auth_type_header":true,"dataminr":true,"heartfave_animation":true,"touchdeck_column_options_v2":true,"tweets_emoji":true,"column_unread_bar":true,"with_video_upload":true,"continuous_pipeline_staging":true,"universal_search_timelines":true,"machine_translated_tweets":true,"hashflags":true,"scheduler_read_background":true,"cookie_streaming":true,"poll_streamed_feed_usertweets":true,"faster_notifications":true,"disable_scheduled_messages":true,"streamed_chirp_lookup_metrics":true,"tweet_up_to_four_images":true,"sample_failed_requests":true,"iq_tweets":true,"add_column_by_url_query_param":true,"use_twitter_api_sync":true,"track_search_engagement":true,"quote_tweet_read":true,"cookie_access_tweetdeck":true,"account_settings_redesign":true,"windows_migration_logged_in_2":true,"tweetstorms":true,"action_favorited_retweet":true,"tweetdeck_subsequent_likes":true,"touchdeck_tweet_controls_v3":true,"trends_tailored":true,"live_video_timelines":true,"slow_collection_refresh":true,"fetch_entire_blocklist":true,"report_flow_iframe":true,"tweet_hide_suffix":true,"windows_migration_warning_2":true,"version_poll_force_upgrade":true,"quote_tweet_write":true,"poll_cards_enabled":true,"version_poll":true,"migrate_chrome_app_session_to_web":true,"add_account":true,"disable_quote_tweet_unavailable_msg":true,"convert_new_oauth_account_to_contributor":true,"iq_rts":true,"migrate_mac_app_session_to_web_gt_3_9_482":true,"enable_cors_2":true,"windows_migration_logged_out_2":true,"simplified_replies":true,"scheduler_write_media":true,"multi_photo_media_grid":true,"touchdeck_modals_v2":true,"non_destructive_chirp_rerender":true,"touchdeck_dropdowns_v2":true,"umf_prompts":true,"cramming":true,"trends_regional":true,"cookie_td_cookie_migration":true,"universal_search_timelines_by_id":true,"add_account_via_xauth_2":true,"native_video":true,"chirp_lateness_metric":true,"upload_use_sru":true,"mute_conversation":true,"action_quoted_tweet":true,"dm_rounded_avatars":true,"compose_character_limit_do_not_count_attachments":true,"touchdeck_compose_v2":true,"autocomplete_remote_sources":true,"cards_enabled_detail_view":true}};
        },
    },
    {
        path: "/web/dist/version.json",
        method: "GET",
        openHandler: () => {},
        sendHandler: emulateResponse,
        afterRequest: (xhr) => {
            console.log("Got version.json");
            return {"version":"4.0.220811153004","minimum":"4.0.190610153508"};
        },
    },
    {
        path: "/1.1/help/settings.json",
        method: "GET",
        openHandler: () => {},
        sendHandler: emulateResponse,
        afterRequest: (xhr) => {
            console.log("Got settings.json");
            return {"versions":{"feature_switches":"a6da3a3fb61e9c1423276a8df0da3258980b42cf","experiments":"a6da3a3fb61e9c1423276a8df0da3258980b42cf","settings":"a88b5266c59f52ccf8a8f1fd85f2b92a"},"config":{"live_engagement_in_column_8020":{"value":"live_engagement_enabled"},"tweetdeck_activity_streaming":{"value":false},"tweetdeck_content_render_search_tweets":{"value":true},"tweetdeck_live_engagements":{"value":true},"tweetdeck_scheduled_new_api":{"value":true},"tweetdeck_trends_column":{"value":true},"twitter_text_emoji_counting_enabled":{"value":true}},"impression_pointers":{}};
        },
    },
    {
        path: "/i/jot",
        method: "GET",
        openHandler: () => {},
        sendHandler: emulateResponse,
        afterRequest: (xhr) => {
            return "";
        },
    },
];

// wrap the XMLHttpRequest
XMLHttpRequest = function () {
    return new Proxy(new OriginalXHR(), {
        open(method, url, async, username = null, password = null) {
            this.modMethod = method;
            this.modUrl = url;
            this.originalUrl = url;
            this.modReqHeaders = {};
            this.storage = {};


            try {
                let parsedUrl = new URL(url);
                this.proxyRoute = proxyRoutes.find((route) => {
                    if(!route) return false;
                    if (route.method.toUpperCase() !== method.toUpperCase()) return false;
                    if (typeof route.path === "string") {
                        return route.path === parsedUrl.pathname;
                    } else if (route.path instanceof RegExp) {
                        return route.path.test(parsedUrl.pathname);
                    }
                });
            } catch (e) {
                console.error(e);
            }
            if (this.proxyRoute && this.proxyRoute.beforeRequest) {
                this.proxyRoute.beforeRequest(this);
            }

            // both handlers must be set, because if openHandler never opens the request 'send' will always error
            if(this.proxyRoute && this.proxyRoute.openHandler && this.proxyRoute.sendHandler) {
                this.proxyRoute.openHandler(this, this.modMethod, this.modUrl, async, username, password);
            } else {
                this.open(this.modMethod, this.modUrl, async, username, password);
            }
        },
        setRequestHeader(name, value) {
            this.modReqHeaders[name] = value;
        },
        async send(body = null) {
            let parsedUrl = new URL(this.modUrl);
            let method = this.modMethod;
            if(!method) {
                method = "GET";
            } else {
                method = method.toUpperCase();
            }
            if(
                this.readyState === 1 &&
                (
                    this.modUrl.includes("api.twitter.com") || 
                    this.modUrl.includes("api.x.com") || 
                    this.modUrl.includes("twitter.com/i/api") ||
                    this.modUrl.includes("x.com/i/api")
                )
            ) {
                if(localStorage.device_id) this.setRequestHeader('X-Client-UUID', localStorage.device_id);
                if(Date.now() - OTD_INIT_TIME < 3000 && !window.solveChallenge) {
                    console.log('waiting for challenge');
                    let i = 0;
                    while(!window.solveChallenge && i++ < 50) {
                        await new Promise(resolve => setTimeout(resolve, 100));
                    }
                }
                if(window.solveChallenge) {
                    try {
                        this.setRequestHeader('x-client-transaction-id', await solveChallenge(parsedUrl.pathname, method));
                    } catch (e) {
                        // if(localStorage.secureRequests) {
                            console.error(`Challenge error for ${method} ${parsedUrl.pathname}:`, e);
                            throw e;
                        // }
                    }
                }
            }
            if (this.proxyRoute && this.proxyRoute.beforeSendHeaders) {
                this.proxyRoute.beforeSendHeaders(this);
            }
            try {
                for (const [name, value] of Object.entries(this.modReqHeaders)) {
                    this.setRequestHeader(name, value);
                }
            } catch(e) {
                if(!String(e).includes('OPENED')) {
                    console.error(e);
                }
            }
            if (this.proxyRoute && this.proxyRoute.beforeSendBody) {
                body = this.proxyRoute.beforeSendBody(this, body);
            }
            if(this.proxyRoute && this.proxyRoute.sendHandler) {
                this.proxyRoute.sendHandler(this, body);
            } else {
                this.send(body);
            }
        },
        get(xhr, key) {
            if (!key in xhr) return undefined;
            if (key === "responseText" && xhr._responseText) return xhr._responseText;
            if (key === "responseText") return this.interceptResponseText(xhr);
            if (key === "readyState" && xhr._readyState) return xhr._readyState;
            if (key === "status" && xhr._status) return xhr._status;
            if (key === "statusText" && (xhr._statusText || xhr._status)) return xhr._statusText ? xhr._statusText : xhr._status+"";

            let value = xhr[key];
            if (typeof value === "function") {
                value = this[key] || value;
                return (...args) => value.apply(xhr, args);
            } else {
                return value;
            }
        },
        set(xhr, key, value) {
            if (key in xhr) {
                xhr[key] = value;
            }
            return value;
        },
        interceptResponseText(xhr) {
            if (xhr.proxyRoute && xhr.proxyRoute.afterRequest) {
                let out = xhr.proxyRoute.afterRequest(xhr);
                if (typeof out === "object") {
                    return JSON.stringify(out);
                } else {
                    return out;
                }
            }
            return xhr.responseText;
        },
        getResponseHeader(name) {
            let override = this.responseHeaderOverride ? this.responseHeaderOverride : this.proxyRoute ? this.proxyRoute.responseHeaderOverride : undefined;
            if(this.proxyRoute && override) {
                for(let header in override) {
                    if(header.toLowerCase() === name.toLowerCase()) {
                        return override[header](this.getResponseHeader(header));
                    }
                }
            }
            return this.getResponseHeader(name);
        },
        getAllResponseHeaders() {
            let headers = this.getAllResponseHeaders();

            let override = this.responseHeaderOverride ? this.responseHeaderOverride : this.proxyRoute ? this.proxyRoute.responseHeaderOverride : undefined;
            if (this.proxyRoute && override) {
                let splitHeaders = headers.split("\r\n");
                let objHeaders = {};
                for (let header of splitHeaders) {
                    let splitHeader = header.split(": ");
                    let headerName = splitHeader[0];
                    let headerValue = splitHeader[1];
                    objHeaders[headerName.toLowerCase()] = headerValue;
                }
                for(let header in override) {
                    objHeaders[header.toLowerCase()] = override[header](objHeaders[header.toLowerCase()], objHeaders);
                }
                headers = Object.entries(objHeaders).filter(([_, value]) => value).map(([name, value]) => `${name}: ${value}`).join("\r\n");
            }

            return headers;
        },
    });
};
