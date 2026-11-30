// SPDX-License-Identifier: Apache-2.0
declare module '@egret/native-assets' {
  import type {PortableHost} from '@egret/android-player-portable';
  export interface PackagedRange {readonly start:number;readonly end:number;readonly total:number;}
  export interface PackagedReadOptions {readonly signal?:AbortSignal;readonly version?:string;readonly range?:PackagedRange;}
  export interface NativeTextureSource {
    readonly width:number;readonly height:number;readonly data:Uint8Array;
    close():void;
  }
  export function createNativeAssetReader(host:PortableHost,options:Readonly<{index:Readonly<Record<string,number>>;prefix?:string}>):Readonly<{
    readBytes(name:string,options?:PackagedReadOptions):Promise<Readonly<{status:number;offset?:number;bytes?:ArrayBuffer}>>;
    readJson(name:string,options?:Omit<PackagedReadOptions,'range'>):Promise<Readonly<{status:number;value?:unknown}>>;
    decodeImage(bytes:ArrayBuffer|Uint8Array,options?:Readonly<{mimeType?:'image/png'|'image/jpeg'|'image/webp';signal?:AbortSignal}>):Promise<NativeTextureSource>;
  }>;
}
