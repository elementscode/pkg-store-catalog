import { File, ValidationError, db } from "@elements/app";
import { authorize } from "./configure";
import { productCards } from "./cards";
import {
  collectionProductIds,
  listCollections,
  saveCollection,
  setCollectionProducts,
} from "./collections";
import {
  CardFilter,
  CardPage,
  Collection,
  CollectionInput,
  OptionInput,
  Photo,
  Product,
  ProductDetail,
  ProductFilter,
  ProductInput,
  ProductRow,
  Spec,
  SpecInput,
  StoreCatalogAction,
  Variant,
  VariantInput,
} from "./models";
import { addPhoto, findPhoto, listPhotos, removePhoto, reorderPhotos, setPhotoAlt, setPhotoOptionValue } from "./photos";
import {
  findVariant,
  listProducts,
  listVariants,
  productDetail,
  saveProduct,
  saveVariant,
  setOptions,
  setSpecs,
} from "./products";

/* The most cards one call from a browser returns. */
const MOST_CARDS = 96;

/** Photos picked in the product editor, for one product. */
export interface PhotoUpload {
  productId: string;
  files: File[];
}

/** What the product editor changes about one photo. */
export interface PhotoEdit {
  id: string;
  alt: string;
  optionValueId: string | null;
}

/** A collection as its editor saves it: its fields and its products in order. */
export interface CollectionEdit extends CollectionInput {
  productIds: string[];
}

/** Every collection, and the ids of each one's products in order, by collection id. */
export interface CollectionsState {
  collections: Collection[];
  members: Record<string, string[]>;
}

/**
 * The cards a collection or search page shows after a shopper changes a
 * filter, the sort or asks for more.
 *
 * @rpc
 */
export function shopCards(filter: CardFilter): CardPage {
  authorize(StoreCatalogAction.Shop);

  return productCards({ ...filter, limit: Math.min(filter.limit ?? MOST_CARDS, MOST_CARDS) });
}

/**
 * The merchant's list of products for a search and a status.
 *
 * @rpc
 */
export function searchProducts(filter: ProductFilter): ProductRow[] {
  authorize(StoreCatalogAction.Read);

  return listProducts(filter);
}

/** @rpc */
export function editProduct(input: ProductInput): Product {
  authorize(StoreCatalogAction.ManageProducts);

  return saveProduct(input);
}

/**
 * Writes a product's options and returns the product with its new variants.
 *
 * @rpc
 */
export function editOptions(productId: string, options: OptionInput[]): ProductDetail {
  authorize(StoreCatalogAction.ManageProducts);

  setOptions(productId, options);

  return productDetail(productId);
}

/**
 * Saves the rows of the variants grid, all or none, and returns the
 * product's variants.
 *
 * @rpc
 */
export function editVariants(productId: string, inputs: VariantInput[]): Variant[] {
  authorize(StoreCatalogAction.ManageProducts);

  return db.tx(() => {
    for (const input of inputs) {
      if (findVariant(input.id).productId !== productId) {
        throw new ValidationError("A variant in the grid belongs to another product.");
      }

      saveVariant(input);
    }

    return listVariants(productId);
  });
}

/** @rpc */
export function editSpecs(productId: string, specs: SpecInput[]): Spec[] {
  authorize(StoreCatalogAction.ManageProducts);

  return setSpecs(productId, specs);
}

/**
 * Adds the picked files to a product's photos, all or none, and returns
 * every photo of the product. A photo's description starts as its file's
 * name without the extension.
 *
 * @rpc
 */
export function uploadPhotos(upload: PhotoUpload): Photo[] {
  authorize(StoreCatalogAction.ManageProducts);

  return db.tx(() => {
    for (const file of upload.files) {
      addPhoto({
        productId: upload.productId,
        contentType: file.contentType,
        data: file.data,
        alt: file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " "),
      });
    }

    return listPhotos(upload.productId);
  });
}

/** @rpc */
export function orderPhotos(productId: string, photoIds: string[]): Photo[] {
  authorize(StoreCatalogAction.ManageProducts);

  return reorderPhotos(productId, photoIds);
}

/**
 * Sets a photo's description and the option value it belongs to.
 *
 * @rpc
 */
export function editPhoto(edit: PhotoEdit): Photo {
  authorize(StoreCatalogAction.ManageProducts);

  return db.tx(() => {
    setPhotoAlt(edit.id, edit.alt);
    setPhotoOptionValue(edit.id, edit.optionValueId || null);

    return findPhoto(edit.id);
  });
}

/** @rpc */
export function deletePhoto(photoId: string): void {
  authorize(StoreCatalogAction.ManageProducts);

  removePhoto(photoId);
}

/**
 * Every collection with the ids of its products.
 *
 * @server
 */
export function collectionsState(): CollectionsState {
  const collections = listCollections();
  const members: Record<string, string[]> = {};

  for (const collection of collections) {
    members[collection.id] = collectionProductIds(collection.id);
  }

  return { collections, members };
}

/**
 * Saves a collection with its products in order, and returns every
 * collection.
 *
 * @rpc
 */
export function editCollection(edit: CollectionEdit): CollectionsState {
  authorize(StoreCatalogAction.ManageCollections);

  return db.tx(() => {
    const { productIds, ...input } = edit;
    const saved = saveCollection(input);

    setCollectionProducts(saved.id, productIds);

    return collectionsState();
  });
}
