// Ionic's panel (ion-modal: the sheet that slides up) as one file of our own: `node tools/ionic.mjs` writes site/ionic.js.
// Only the filter panel and a title's "More" panel use it; app.js loads it at the first tap, so a page view does not pay for it.
// Run it again after an update of @ionic/core.
import { build } from "esbuild";

await build({
  stdin: { contents: `import { initialize } from "@ionic/core/components";
import { defineCustomElement } from "@ionic/core/components/ion-modal.js";
initialize({ mode: "ios" }); defineCustomElement();`, resolveDir: process.cwd() },
  bundle: true, minify: true, format: "iife", legalComments: "none", outfile: "site/ionic.js",
  banner: { js: "/* Ionic (ionicframework.com), MIT licence. Made by tools/ionic.mjs. */" },
});
