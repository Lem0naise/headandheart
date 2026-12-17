/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as catalog from "../catalog.js";
import type * as catalogReview from "../catalogReview.js";
import type * as catalogSearch from "../catalogSearch.js";
import type * as compare from "../compare.js";
import type * as compareLogic from "../compareLogic.js";
import type * as currently from "../currently.js";
import type * as dnf from "../dnf.js";
import type * as http from "../http.js";
import type * as listHelpers from "../listHelpers.js";
import type * as lists from "../lists.js";
import type * as lookup from "../lookup.js";
import type * as mediaEntries from "../mediaEntries.js";
import type * as mediaImport from "../mediaImport.js";
import type * as ratingHelpers from "../ratingHelpers.js";
import type * as reviews from "../reviews.js";
import type * as users from "../users.js";
import type * as validation from "../validation.js";
import type * as wishlist from "../wishlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  catalog: typeof catalog;
  catalogReview: typeof catalogReview;
  catalogSearch: typeof catalogSearch;
  compare: typeof compare;
  compareLogic: typeof compareLogic;
  currently: typeof currently;
  dnf: typeof dnf;
  http: typeof http;
  listHelpers: typeof listHelpers;
  lists: typeof lists;
  lookup: typeof lookup;
  mediaEntries: typeof mediaEntries;
  mediaImport: typeof mediaImport;
  ratingHelpers: typeof ratingHelpers;
  reviews: typeof reviews;
  users: typeof users;
  validation: typeof validation;
  wishlist: typeof wishlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
