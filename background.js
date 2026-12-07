// Right-click menu: send selected text (or a link) to the Sortbox popup for review.

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "sortbox-selection", title: "Send to Sortbox", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "sortbox-link", title: "Send link to Sortbox", contexts: ["link"] });
    chrome.contextMenus.create({ id: "sortbox-page", title: "Send page to Sortbox", contexts: ["page"] });
    chrome.contextMenus.create({ id: "sortbox-library", title: "Open Sortbox library", contexts: ["action"] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "sortbox-library") {
    chrome.tabs.create({ url: chrome.runtime.getURL("notes.html") });
    return;
  }

  const source = tab?.url && /^https?:/.test(tab.url) ? { url: tab.url, title: tab.title || tab.url } : null;
  let text = "";
  if (info.menuItemId === "sortbox-selection") text = info.selectionText || "";
  if (info.menuItemId === "sortbox-link") text = (info.linkUrl || "");
  if (info.menuItemId === "sortbox-page") text = "";

  const { pending } = await chrome.storage.session.get("pending");
  const merged = {
    text: [pending?.text, text].filter(Boolean).join("\n\n"),
    source: source || pending?.source || null
  };
  await chrome.storage.session.set({ pending: merged });
  chrome.action.setBadgeBackgroundColor({ color: "#153448" });
  chrome.action.setBadgeText({ text: "1" });

  // Open the popup for review when Chrome allows it; otherwise the badge tells the user to click.
  try {
    await chrome.action.openPopup();
  } catch {}
});
