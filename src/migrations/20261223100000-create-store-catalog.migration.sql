-- create store catalog
--
-- The products a store sells, in their own schema. A row of
-- storeCatalog.products is one product. Its storeCatalog.options are what a
-- shopper chooses, such as Size and Color, and each option has its
-- storeCatalog.optionValues. A row of storeCatalog.variants is one thing that
-- can be bought: one value of each option, with a SKU, a price and a weight.
-- storeCatalog.specs are the facts printed under a product,
-- storeCatalog.collections group products, and storeCatalog.photos hold each
-- picture with its bytes apart in storeCatalog.photoData. Money is whole
-- cents.
--
-- Every statement can run twice without error, and names only the
-- storeCatalog schema.

create schema if not exists storeCatalog;

-- draft is a product a merchant is still writing. active is on sale and
-- shown in the store. archived is no longer sold and is kept for the orders
-- that name it.
do $$
begin
  create type storeCatalog.productStatus as enum ('draft', 'active', 'archived');
exception
  when duplicate_object then null;
end;
$$;

-- The kinds of picture file a photo can be. The label is the content type
-- the photo is served with.
do $$
begin
  create type storeCatalog.photoType as enum (
    'image/svg+xml',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif'
  );
exception
  when duplicate_object then null;
end;
$$;

create or replace function storeCatalog.touchUpdatedAt()
returns trigger
language plpgsql
as $$
begin
  new.updatedAt = now();
  return new;
end;
$$;

create table if not exists storeCatalog.products (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  title text not null,

  -- The product's name in its address, such as "enamel-pot".
  handle text not null,

  -- An empty description is a product nobody has described yet.
  description text not null default '',
  vendor text,
  productType text,
  status storeCatalog.productStatus not null default 'draft',

  -- When the product first went on sale. Null for a product that never has.
  publishedAt timestamptz,

  -- What a search matches: the title, description, vendor and type of the
  -- product, every SKU of its variants and every one of its specs. The
  -- triggers below keep it, so no code writes it.
  search tsvector not null default ''::tsvector,

  constraint productsHandle unique (handle),
  constraint productsTitleNamed check (title <> ''),
  constraint productsHandleShape check (handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint productsVendorNamed check (vendor <> ''),
  constraint productsTypeNamed check (productType <> ''),
  constraint productsActivePublished check (status <> 'active' or publishedAt is not null)
);

create index if not exists productsStatus on storeCatalog.products (status);

create index if not exists productsPublishedAt on storeCatalog.products (publishedAt);

create index if not exists productsSearch on storeCatalog.products using gin (search);

create or replace trigger productsTouchUpdatedAt
  before update on storeCatalog.products
  for each row execute function storeCatalog.touchUpdatedAt();

create table if not exists storeCatalog.options (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  productId uuid not null references storeCatalog.products (id) on delete cascade,
  name text not null,

  -- The place of the option among the product's options: 0, 1 or 2. With
  -- the unique constraint below it holds a product to three options.
  position integer not null,

  constraint optionsNamed check (name <> ''),
  constraint optionsName unique (productId, name),
  constraint optionsAtMostThree check (position between 0 and 2),

  -- Deferred to the commit, so two options can trade places one statement
  -- at a time.
  constraint optionsPosition unique (productId, position) deferrable initially deferred
);

create index if not exists optionsProductId on storeCatalog.options (productId);

create or replace trigger optionsTouchUpdatedAt
  before update on storeCatalog.options
  for each row execute function storeCatalog.touchUpdatedAt();

create table if not exists storeCatalog.optionValues (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  optionId uuid not null references storeCatalog.options (id) on delete cascade,
  value text not null,

  -- The color a value is drawn with, such as '#5f7a52' for Moss. Null for a
  -- value that is not a color.
  swatch text,
  position integer not null default 0,

  constraint optionValuesNamed check (value <> ''),
  constraint optionValuesValue unique (optionId, value),
  constraint optionValuesSwatchShape check (swatch ~ '^#[0-9a-f]{6}$'),
  constraint optionValuesPosition check (position >= 0)
);

create index if not exists optionValuesOptionId on storeCatalog.optionValues (optionId);

create or replace trigger optionValuesTouchUpdatedAt
  before update on storeCatalog.optionValues
  for each row execute function storeCatalog.touchUpdatedAt();

create table if not exists storeCatalog.variants (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  productId uuid not null references storeCatalog.products (id) on delete cascade,
  sku text not null,

  -- bigint, because an integer of cents stops at about $21 million.
  priceCents bigint not null default 0,

  -- The price the variant used to sell at, struck through beside the price.
  -- Null for a variant that is not marked down.
  compareAtCents bigint,
  weightGrams integer not null default 0,
  position integer not null default 0,

  constraint variantsSku unique (sku),
  constraint variantsSkuNamed check (sku <> ''),
  constraint variantsPrice check (priceCents >= 0),
  constraint variantsCompareAtAbovePrice check (compareAtCents > priceCents),
  constraint variantsWeight check (weightGrams >= 0),
  constraint variantsPosition check (position >= 0)
);

create index if not exists variantsProductId on storeCatalog.variants (productId);

create or replace trigger variantsTouchUpdatedAt
  before update on storeCatalog.variants
  for each row execute function storeCatalog.touchUpdatedAt();

-- The option values that make a variant: "5.5 qt" of Size and "Moss" of
-- Color. The trigger below holds a variant to values of its own product's
-- options, and to one value of each option.
create table if not exists storeCatalog.variantOptionValues (
  variantId uuid not null references storeCatalog.variants (id) on delete cascade,
  optionValueId uuid not null references storeCatalog.optionValues (id) on delete cascade,
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  constraint variantOptionValuesPair primary key (variantId, optionValueId)
);

create index if not exists variantOptionValuesOptionValueId on storeCatalog.variantOptionValues (optionValueId);

create or replace trigger variantOptionValuesTouchUpdatedAt
  before update on storeCatalog.variantOptionValues
  for each row execute function storeCatalog.touchUpdatedAt();

create or replace function storeCatalog.checkVariantOptionValue()
returns trigger
language plpgsql
as $$
declare
  variantProduct uuid;
  valueProduct uuid;
  valueOption uuid;
begin
  -- The variant's row is locked, so two writers cannot each give the same
  -- variant a value of the same option at the same moment.
  select v.productId
  into variantProduct
  from storeCatalog.variants v
  where v.id = new.variantId
  for update;

  select
    o.productId,
    o.id
  into
    valueProduct,
    valueOption
  from storeCatalog.optionValues ov
  join storeCatalog.options o on o.id = ov.optionId
  where ov.id = new.optionValueId;

  if variantProduct is distinct from valueProduct then
    raise exception 'An option value belongs to an option of the variant''s own product.'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from storeCatalog.variantOptionValues other
    join storeCatalog.optionValues ov on ov.id = other.optionValueId
    where other.variantId = new.variantId
      and other.optionValueId <> new.optionValueId
      and ov.optionId = valueOption
  ) then
    raise exception 'A variant has one value of each option.'
      using errcode = 'unique_violation';
  end if;

  return new;
end;
$$;

create or replace trigger variantOptionValuesCheck
  before insert or update on storeCatalog.variantOptionValues
  for each row execute function storeCatalog.checkVariantOptionValue();

create table if not exists storeCatalog.specs (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  productId uuid not null references storeCatalog.products (id) on delete cascade,
  name text not null,
  value text not null,
  position integer not null default 0,

  constraint specsNamed check (name <> ''),
  constraint specsValued check (value <> ''),
  constraint specsName unique (productId, name),
  constraint specsPosition check (position >= 0)
);

create index if not exists specsProductId on storeCatalog.specs (productId);

create or replace trigger specsTouchUpdatedAt
  before update on storeCatalog.specs
  for each row execute function storeCatalog.touchUpdatedAt();

create table if not exists storeCatalog.collections (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  handle text not null,
  title text not null,

  -- An empty description is a collection nobody has described yet.
  description text not null default '',
  position integer not null default 0,

  constraint collectionsHandle unique (handle),
  constraint collectionsHandleShape check (handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint collectionsTitleNamed check (title <> ''),
  constraint collectionsPosition check (position >= 0)
);

create index if not exists collectionsPosition on storeCatalog.collections (position);

create or replace trigger collectionsTouchUpdatedAt
  before update on storeCatalog.collections
  for each row execute function storeCatalog.touchUpdatedAt();

create table if not exists storeCatalog.collectionProducts (
  collectionId uuid not null references storeCatalog.collections (id) on delete cascade,
  productId uuid not null references storeCatalog.products (id) on delete cascade,
  position integer not null default 0,
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  constraint collectionProductsPair primary key (collectionId, productId),
  constraint collectionProductsPosition check (position >= 0)
);

create index if not exists collectionProductsProductId on storeCatalog.collectionProducts (productId);

create or replace trigger collectionProductsTouchUpdatedAt
  before update on storeCatalog.collectionProducts
  for each row execute function storeCatalog.touchUpdatedAt();

-- A picture of a product. It may belong to one variant, or to one option
-- value such as a color, so choosing the color shows its photos. The bytes
-- are in storeCatalog.photoData, so a query that lists photos reads none.
create table if not exists storeCatalog.photos (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  productId uuid not null references storeCatalog.products (id) on delete cascade,
  variantId uuid references storeCatalog.variants (id) on delete set null,
  optionValueId uuid references storeCatalog.optionValues (id) on delete set null,
  contentType storeCatalog.photoType not null,

  -- The size of the picture in pixels, read from the file when it is added.
  -- A page reserves the picture's space from them before it loads.
  width integer not null,
  height integer not null,

  -- What the picture shows, for a reader who cannot see it. Empty for a
  -- picture that is decoration.
  alt text not null default '',
  position integer not null default 0,

  constraint photosWidth check (width > 0),
  constraint photosHeight check (height > 0),
  constraint photosPosition check (position >= 0)
);

create index if not exists photosProductId on storeCatalog.photos (productId, position);

create index if not exists photosVariantId on storeCatalog.photos (variantId);

create index if not exists photosOptionValueId on storeCatalog.photos (optionValueId);

create or replace trigger photosTouchUpdatedAt
  before update on storeCatalog.photos
  for each row execute function storeCatalog.touchUpdatedAt();

-- Holds a photo's variant and option value to the photo's own product.
create or replace function storeCatalog.checkPhotoOwner()
returns trigger
language plpgsql
as $$
begin
  if new.variantId is not null and not exists (
    select 1
    from storeCatalog.variants v
    where v.id = new.variantId
      and v.productId = new.productId
  ) then
    raise exception 'A photo''s variant is a variant of the photo''s own product.'
      using errcode = 'check_violation';
  end if;

  if new.optionValueId is not null and not exists (
    select 1
    from storeCatalog.optionValues ov
    join storeCatalog.options o on o.id = ov.optionId
    where ov.id = new.optionValueId
      and o.productId = new.productId
  ) then
    raise exception 'A photo''s option value is a value of the photo''s own product.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create or replace trigger photosCheckOwner
  before insert or update on storeCatalog.photos
  for each row execute function storeCatalog.checkPhotoOwner();

-- The file of a photo, as it was uploaded. byteSize and hash are worked out
-- from the bytes by the database: the size is the Content-Length the photo
-- is served with, and the hash is its ETag and the version in its address.
create table if not exists storeCatalog.photoData (
  photoId uuid primary key references storeCatalog.photos (id) on delete cascade,
  data bytea not null,
  byteSize integer generated always as (octet_length(data)) stored,
  hash text generated always as (encode(sha256(data), 'hex')) stored,
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  constraint photoDataNotEmpty check (octet_length(data) > 0)
);

create or replace trigger photoDataTouchUpdatedAt
  before update on storeCatalog.photoData
  for each row execute function storeCatalog.touchUpdatedAt();

-- The text a search matches for one product. The title weighs most, then
-- the vendor, type and SKUs, then the specs, then the description. A SKU is
-- indexed as it is written, with no word stemming.
create or replace function storeCatalog.searchOf(
  product uuid,
  title text,
  description text,
  vendor text,
  productType text
)
returns tsvector
language sql
stable
as $$
  select
    setweight(to_tsvector('english', title), 'A')
    || setweight(to_tsvector('english', coalesce(vendor, '') || ' ' || coalesce(productType, '')), 'B')
    || setweight(to_tsvector('simple', coalesce((
      select string_agg(v.sku, ' ')
      from storeCatalog.variants v
      where v.productId = product
    ), '')), 'B')
    || setweight(to_tsvector('english', coalesce((
      select string_agg(s.name || ' ' || s.value, ' ')
      from storeCatalog.specs s
      where s.productId = product
    ), '')), 'C')
    || setweight(to_tsvector('english', description), 'D');
$$;

-- Runs before every write of a product: works out what a search matches.
create or replace function storeCatalog.prepareProduct()
returns trigger
language plpgsql
as $$
begin
  new.search = storeCatalog.searchOf(new.id, new.title, new.description, new.vendor, new.productType);

  return new;
end;
$$;

create or replace trigger productsPrepare
  before insert or update on storeCatalog.products
  for each row execute function storeCatalog.prepareProduct();

-- Runs after a variant or a spec is written or removed. Writing the product
-- runs productsPrepare, which reads the SKUs and specs again.
create or replace function storeCatalog.refreshProductSearch()
returns trigger
language plpgsql
as $$
begin
  if tg_op <> 'INSERT' then
    update storeCatalog.products
    set search = ''::tsvector
    where id = old.productId;
  end if;

  if tg_op <> 'DELETE' then
    update storeCatalog.products
    set search = ''::tsvector
    where id = new.productId;
  end if;

  return null;
end;
$$;

create or replace trigger variantsRefreshSearch
  after insert or update of sku, productId or delete on storeCatalog.variants
  for each row execute function storeCatalog.refreshProductSearch();

create or replace trigger specsRefreshSearch
  after insert or update or delete on storeCatalog.specs
  for each row execute function storeCatalog.refreshProductSearch();
