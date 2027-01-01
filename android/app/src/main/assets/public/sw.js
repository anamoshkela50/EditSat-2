/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "d46ff76c290e2c589ce0a153e89200a8"
  }, {
    "url": "pwa-512x512.png",
    "revision": "8c7831da6902477b31fcdf891ba30040"
  }, {
    "url": "pwa-192x192.png",
    "revision": "34dbe904b4295d0c11ba9141ea69351e"
  }, {
    "url": "index.html",
    "revision": "4bef358de9cbe3f69edbcf346424e6c7"
  }, {
    "url": "icon.svg",
    "revision": "03c707b79140aac6a3cabe9c3c1f7e55"
  }, {
    "url": "favicon.ico",
    "revision": "6b07053ea39271781a165bab3adf459f"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "df140e30992f591c40c72540bdcc2515"
  }, {
    "url": "assets/index-BUgptVds.css",
    "revision": null
  }, {
    "url": "assets/index-372nZ8GE.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "df140e30992f591c40c72540bdcc2515"
  }, {
    "url": "icon.svg",
    "revision": "03c707b79140aac6a3cabe9c3c1f7e55"
  }, {
    "url": "pwa-192x192.png",
    "revision": "34dbe904b4295d0c11ba9141ea69351e"
  }, {
    "url": "pwa-512x512.png",
    "revision": "8c7831da6902477b31fcdf891ba30040"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "d46ff76c290e2c589ce0a153e89200a8"
  }, {
    "url": "manifest.webmanifest",
    "revision": "fe7bd6f6e1782a8970b780ac70ba60e0"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
