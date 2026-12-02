function secureStorage(){return chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})}
chrome.runtime.onInstalled.addListener(secureStorage)
chrome.runtime.onStartup.addListener(secureStorage)
