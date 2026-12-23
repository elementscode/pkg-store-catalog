import { Router } from "@elements/app";
import photo from "./photo-route";

/**
 * The route that serves a photo's bytes, which is the router's only route.
 * The pages are not here: the app routes each one itself. The app mounts
 * the router under the `photoPath` it passed to configure:
 *
 *   import { router as catalogRouter } from "@elements/store-catalog/router";
 *
 *   app.route("/photos/*", catalogRouter);
 *
 * A photo is then at `/photos/<photo id>`.
 *
 * @server
 */
export const router: Router = new Router();

router.route({
  method: "get",
  path: "/:id",
  handler: photo,
});
