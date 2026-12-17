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
define(['./workbox-25613826'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "0301791709807bf92e9f2980031080f4"
  }, {
    "url": "pwa-512x512.png",
    "revision": "aaf4f4d3b43a74c30ec0a08f756e8cfd"
  }, {
    "url": "pwa-192x192.png",
    "revision": "cc98c41cb41bb0fcca6a88123cd51e3f"
  }, {
    "url": "index.html",
    "revision": "483492f05e1a4e0a2beebfdb2046eec6"
  }, {
    "url": "icon.svg",
    "revision": "d9df6f2ec7259e68ad4b5256f0cc3841"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "a89f0a3e684ef80aed6160047d367725"
  }, {
    "url": "ocr/worker.min.js",
    "revision": "b1ab464237e687b323da236fff45ba05"
  }, {
    "url": "ocr/tesseract-core.wasm.js",
    "revision": "7ec67b8a67ab4d41b74dd8df49db9224"
  }, {
    "url": "ocr/tesseract-core-simd.wasm.js",
    "revision": "3fb1f6589c0569134cc593e0155acec4"
  }, {
    "url": "ocr/tesseract-core-simd-lstm.wasm.js",
    "revision": "2bd630487581a49b7d7cce1bfe42314c"
  }, {
    "url": "ocr/tesseract-core-lstm.wasm.js",
    "revision": "a3c227d2e04b7be5d1ef50d75f3a5ee3"
  }, {
    "url": "assets/index-DbHDsk45.css",
    "revision": null
  }, {
    "url": "assets/index-BppWGezZ.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "a89f0a3e684ef80aed6160047d367725"
  }, {
    "url": "icon.svg",
    "revision": "d9df6f2ec7259e68ad4b5256f0cc3841"
  }, {
    "url": "pwa-192x192.png",
    "revision": "cc98c41cb41bb0fcca6a88123cd51e3f"
  }, {
    "url": "pwa-512x512.png",
    "revision": "aaf4f4d3b43a74c30ec0a08f756e8cfd"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "0301791709807bf92e9f2980031080f4"
  }, {
    "url": "manifest.webmanifest",
    "revision": "b93f3d53e2f9fd5e03b8c33cc7d9ad0c"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html")));
  workbox.registerRoute(/^\/ocr\/.*/i, new workbox.CacheFirst({
    "cacheName": "tsp-ocr-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 20,
      maxAgeSeconds: 31536000
    })]
  }), 'GET');

}));
