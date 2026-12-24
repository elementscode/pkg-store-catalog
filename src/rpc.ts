import { File, ValidationError, db } from "@elements/app";
import { authorize } from "./configure";
import { productCards } from "./cards";
import {
  COLLECTIONS_PAGE_SIZE,
  CollectionsState,
  collectionsPage,
  findCollection,
  removeCollection,
  saveCollection,
  setCollectionProducts,
} from "./collections";
import {
  CardFilter,
  CardPage,
  Collection,
  CollectionInput,
  MOST_ALT,
  OptionInput,
  OptionsSave,
  Photo,
  Product,
  ProductInput,
  Spec,
  SpecInput,
  StoreCatalogAction,
  Variant,
  VariantInput,
} from "./models";
import { addPhoto, findPhoto, listPhotos, removePhoto, reorderPhotos, setPhotoAlt, setPhotoOptionValue } from "./photos";
import { MOST_CARDS, boundedFilter } from "./shop-filter";
import {
  findVariant,
  listVariants,
  saveOptionsAndVariants,
  saveProduct,
  saveVariant,
  setSpecs,
} from "./products";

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

/** What a save of a collection answers: the collection, and the editor's page of collections. */
export interface CollectionSaved {
  saved: Collection;
  state: CollectionsState;
}

/**
 * The cards a collection or search page shows after a shopper changes a
 * filter, the sort or asks for more. The filter is the browser's, so only
 * the members boundedFilter keeps are read, each within its bounds, and at
 * most MOST_CARDS cards come back.
 *
 * @rpc
 */
export function shopCards(filter: CardFilter): CardPage {
  authorize(StoreCatalogAction.Shop);

  const bounded = boundedFilter(filter);

  return productCards({ ...bounded, limit: bounded.limit ?? MOST_CARDS });
}

/**
 * Adds a product, or with an id changes one, from the product editor. Only
 * the fields the editor has are read from the browser's object. `at`, the
 * date a seed gives a product of the past, is not one of them.
 *
 * @rpc
 */
export function editProduct(input: ProductInput): Product {
  authorize(StoreCatalogAction.ManageProducts);

  return saveProduct({
    id: input.id,
    title: input.title,
    handle: input.handle,
    description: input.description,
    vendor: input.vendor,
    productType: input.productType,
    status: input.status,
    priceCents: input.priceCents,
    compareAtCents: input.compareAtCents,
    weightGrams: input.weightGrams,
    sku: input.sku,
  });
}

/**
 * Writes a product's options together with the edits typed into the
 * variants grid and not saved yet, all or none, and returns the product.
 * `pending` holds only the edited variants. When the new options would
 * remove a variant that has a pending edit, nothing is written and the
 * answer names those variants in `lost`. A second call with `discard`
 * writes the options and drops those edits.
 *
 * @rpc
 */
export function editOptions(
  productId: string,
  options: OptionInput[],
  pending: VariantInput[] = [],
  discard: boolean = false,
): OptionsSave {
  authorize(StoreCatalogAction.ManageProducts);

  return saveOptionsAndVariants(productId, options, pending, discard);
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

/*
 * The description a new photo starts with: its file's name without the
 * extension, with dashes and underscores as spaces, cut to MOST_ALT
 * characters. The name is the browser's. It is used for these words only:
 * a photo is stored under an id the database makes, and no file is named
 * after it. The name is cut before it is read, and each expression reads
 * it once.
 */
function altOf(fileName: unknown): string {
  const name = typeof fileName === "string" ? fileName.slice(0, MOST_ALT) : "";

  return name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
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
        alt: altOf(file.name),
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
 * Saves a collection with its products in order. It returns the collection
 * as saved, and the page of collections the editor is showing, as it is
 * now.
 *
 * @rpc
 */
export function editCollection(edit: CollectionEdit, page: number = 1): CollectionSaved {
  authorize(StoreCatalogAction.ManageCollections);

  return db.tx(() => {
    const { productIds, ...input } = edit;
    const saved = saveCollection(input);

    setCollectionProducts(saved.id, productIds);

    return {
      saved: findCollection(saved.id),
      state: collectionsPage(page, COLLECTIONS_PAGE_SIZE),
    };
  });
}

/**
 * Deletes a collection and returns the page of collections the editor is
 * showing, as it is now. The products it held stay.
 *
 * @rpc
 */
export function deleteCollection(id: string, page: number = 1): CollectionsState {
  authorize(StoreCatalogAction.ManageCollections);

  removeCollection(id);

  return collectionsPage(page, COLLECTIONS_PAGE_SIZE);
}
