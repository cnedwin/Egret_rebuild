// SPDX-License-Identifier: Apache-2.0
export const skeleton: {
  format: 'egret.bones/1';
  skeleton: { width: number; height: number };
  bones: { name: string; parent?: string }[];
  slots: { name: string; bone: string; attachment: string }[];
  skins: { name: string; attachments: Record<string, Record<string, { width: number; height: number }>> }[];
  events: Record<string, object>;
  animations: Record<
    string,
    {
      bones: Record<string, Record<string, { time?: number; value?: number }[]>>;
      events: { name: string; time: number }[];
    }
  >;
};
export const atlasText: string;
export function sampleKite(): { y: number; events: string[] };
