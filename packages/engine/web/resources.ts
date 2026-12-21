// SPDX-License-Identifier: Apache-2.0
import { requireManifestByteSource } from './resources/ManifestByteSource.js';
import type { ManifestByteSource } from './resources/ManifestByteSource.js';
import { createManifestPngTextureProvider } from './resources/BrowserTextureProvider.js';
import type { BrowserPngPorts, ManifestTextureProvider } from './resources/BrowserTextureProvider.js';
import { EgretError } from '@egret/runtime';
import type { Engine } from '@egret/engine';
import { createContentLoader } from '@egret/engine/resources';
import type { ContentGroup, ContentLoader, ManifestGroupOptions } from '@egret/engine/resources';
import type { AssetLoadContext, AssetRef, Scope, Texture } from '@egret/runtime';
import type { AdmittedResourceManifest } from '@egret/contracts/resources';
import { createManifestByteSource } from './resources/ManifestByteSource.js';
import type { ManifestByteSourceOptions, ManifestByteSourceStatus } from './resources/ManifestByteSource.js';
import type { ManifestTextureProviderStatus } from './resources/BrowserTextureProvider.js';
import { createManifestKtx2TextureProvider, emptyKtx2TextureStatus } from './resources/ManifestKtx2TextureProvider.js';
import type { ManifestKtx2TextureProvider } from './resources/ManifestKtx2TextureProvider.js';
import { readKtx2TextureOptions } from './ktx2/ktx2Textures.js';
import type { Ktx2TextureOptions2D } from './ktx2/BrowserKtx2.js';

export { createManifestByteSource } from './resources/ManifestByteSource.js';
export type {
  ManifestByteSource,
  ManifestByteSourceOptions,
  ManifestByteSourceStatus
} from './resources/ManifestByteSource.js';
export type { ManifestTextureProvider, ManifestTextureProviderStatus } from './resources/BrowserTextureProvider.js';
/** A manifest texture provider to make: the ports it decodes with. */
export interface ManifestTextureProviderOptions {
  readonly ports?: BrowserPngPorts;
}

/** Source authentication precedes every caller-controlled options read. */
export function createManifestTextureProvider(
  source: ManifestByteSource,
  options?: ManifestTextureProviderOptions
): ManifestTextureProvider {
  const owner = requireManifestByteSource(source);
  let captured: ManifestTextureProviderOptions = Object.freeze({});
  if (options !== undefined) {
    if (
      typeof options !== 'object' ||
      options === null ||
      (Object.getPrototypeOf(options) !== Object.prototype && Object.getPrototypeOf(options) !== null)
    )
      throw new EgretError('WEB_RESOURCE_OPTIONS_INVALID');
    for (const key of Reflect.ownKeys(options)) {
      if (key !== 'ports') throw new EgretError('WEB_RESOURCE_OPTIONS_INVALID');
      const property = Object.getOwnPropertyDescriptor(options, key);
      if (!property || !Object.hasOwn(property, 'value') || property.value === undefined)
        throw new EgretError('WEB_RESOURCE_OPTIONS_INVALID');
      captured = Object.freeze({ ports: property.value as BrowserPngPorts });
    }
  }
  return createManifestPngTextureProvider(owner, captured);
}

/** A content loader for a manifest in the browser: its status, and a call that closes it. */
export interface ManifestContentLoader extends ContentLoader {
  close(): Promise<void>;
  /** The byte source and image providers. Older loader implementations may omit KTX2 counters. */
  getStatus(): Readonly<{
    source: ManifestByteSourceStatus;
    provider: ManifestTextureProviderStatus;
    /** The built-in loader reports zero counters when the manifest has no KTX2 images. */
    ktx2?: ManifestTextureProviderStatus;
  }>;
}
/** Where a manifest's files are, as for its byte source, and how its KTX2 images are transcoded. */
export interface ManifestContentLoaderOptions extends ManifestByteSourceOptions {
  /**
   * The transcoder of the manifest's KTX2 images, which the loader borrows and never closes, and the block formats of
   * the Host that draws them, best given as `() => host.compressedPageFormats ?? []`: a function is called as each image is
   * decoded, a list read then. A manifest with KTX2 images is refused without it when the loader is made, with
   * `CONTENT_KTX2_TRANSCODER_REQUIRED`.
   */
  readonly ktx2?: Ktx2TextureOptions2D;
}

/** The options without `ktx2`, for the byte source to check as it checks its own, and `ktx2` checked. */
function loaderOptions(options: ManifestContentLoaderOptions): {
  source: ManifestByteSourceOptions;
  ktx2: Ktx2TextureOptions2D | undefined;
} {
  if (typeof options !== 'object' || options === null) return { source: options, ktx2: undefined };
  const property = Object.getOwnPropertyDescriptor(options, 'ktx2');
  if (property === undefined) return { source: options, ktx2: undefined };
  const prototype: unknown = Object.getPrototypeOf(options);
  if (
    !Object.hasOwn(property, 'value') ||
    property.value === undefined ||
    (prototype !== Object.prototype && prototype !== null)
  )
    throw new EgretError('WEB_RESOURCE_OPTIONS_INVALID');
  const source = Object.create(prototype as object | null) as ManifestByteSourceOptions;
  for (const key of Reflect.ownKeys(options))
    if (key !== 'ktx2') Object.defineProperty(source, key, Object.getOwnPropertyDescriptor(options, key)!);
  return { source, ktx2: readKtx2TextureOptions(property.value) };
}

/**
 * Integrity-checked PNG, KTX2 and UTF-8 transport plus the DOM-free content assembly. KTX2 images, those of the
 * `egret.ktx2-uastc` importer, are transcoded with `options.ktx2`.
 */
export function createManifestContentLoader(
  engine: Engine,
  manifest: AdmittedResourceManifest,
  options: ManifestContentLoaderOptions
): ManifestContentLoader {
  const { source: sourceOptions, ktx2 } = loaderOptions(options);
  let source: ManifestByteSource | undefined;
  let provider: ManifestTextureProvider | undefined;
  let compressed: ManifestKtx2TextureProvider | undefined;
  let loader: ContentLoader;
  try {
    loader = createContentLoader(engine, manifest, bindings => {
      // The images of the KTX2 importer; the core has checked each entry's format against its importer. A provider is
      // given the ref of an image's binding.
      const ktx2Ids = new Set<string>(
        manifest.entries.filter(entry => entry.importer.id === 'egret.ktx2-uastc').map(entry => entry.id)
      );
      const ktx2Refs = new Set<object>(
        bindings
          .filter(row => row.kind === 'image' && ktx2Ids.has(row.id))
          .map(row => (row.binding as unknown as { readonly ref: object }).ref)
      );
      if (ktx2Refs.size > 0 && ktx2 === undefined) throw new EgretError('CONTENT_KTX2_TRANSCODER_REQUIRED');
      source = createManifestByteSource(
        manifest,
        bindings.map(row => row.binding),
        sourceOptions
      );
      provider = createManifestTextureProvider(source);
      const capturedSource = source,
        png = provider;
      if (ktx2Refs.size > 0) compressed = createManifestKtx2TextureProvider(requireManifestByteSource(source), ktx2!);
      const kept = compressed;
      return {
        textures:
          kept === undefined
            ? provider
            : {
                load(ref: AssetRef<Texture>, context: AssetLoadContext): Promise<Texture> {
                  return ktx2Refs.has(ref) ? kept.load(ref, context) : png.load(ref, context);
                },
                dispose(texture: Texture): void {
                  if (kept.issued(texture)) kept.dispose(texture);
                  else png.dispose(texture);
                }
              },
        metadata: {
          async load(ref, context): Promise<string> {
            const bytes = await capturedSource.readBytes(ref, context);
            if (bytes.byteLength > 4194304) throw new EgretError('CONTENT_METADATA_LIMIT');
            // Decode verified bytes strictly; schema/relationships remain core authority.
            return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
          },
          dispose(): void {}
        }
      };
    });
  } catch (cause) {
    // Construction has no public owner; close any host work already created.
    void compressed?.close().catch(() => {});
    void provider?.close().catch(() => {});
    void source?.close().catch(() => {});
    throw cause;
  }
  const byteSource = source!,
    textures = provider!,
    ktx2Textures = compressed;
  let closePromise: Promise<void> | undefined;
  const facade: ManifestContentLoader = Object.freeze({
    get isDisposed(): boolean {
      if (this !== facade) throw new EgretError('CONTENT_LOADER_INVALID');
      return loader.isDisposed;
    },
    load(scope: Scope, roots: readonly string[], groupOptions?: ManifestGroupOptions): ContentGroup {
      if (this !== facade) throw new EgretError('CONTENT_LOADER_INVALID');
      return loader.load(scope, roots, groupOptions);
    },
    dispose(): void {
      if (this !== facade) throw new EgretError('CONTENT_LOADER_INVALID');
      loader.dispose();
    },
    close(): Promise<void> {
      if (this !== facade) throw new EgretError('CONTENT_LOADER_INVALID');
      if (closePromise === undefined) {
        // Synchronous revocation precedes native cancellation and settlement.
        loader.dispose();
        closePromise = Promise.all([textures.close(), ktx2Textures?.close(), byteSource.close()]).then(() => {});
      }
      return closePromise;
    },
    getStatus(): Readonly<{
      source: ManifestByteSourceStatus;
      provider: ManifestTextureProviderStatus;
      ktx2: ManifestTextureProviderStatus;
    }> {
      if (this !== facade) throw new EgretError('CONTENT_LOADER_INVALID');
      return Object.freeze({
        source: byteSource.getStatus(),
        provider: textures.getStatus(),
        ktx2: ktx2Textures?.getStatus() ?? emptyKtx2TextureStatus()
      });
    }
  });
  return facade;
}

export { createManifestFontContentLoader } from './resources/ManifestFontContentLoader.js';
export type { ManifestFontContentLoader } from './resources/ManifestFontContentLoader.js';
