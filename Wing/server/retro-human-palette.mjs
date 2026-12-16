// SPDX-License-Identifier: Apache-2.0
// Preview and publication must apply the same local palette and held item.
export function humanPalette(prompt) {
  let style = {
    coat: '#2F8F83',
    trim: '#F4C95D',
    cape: '#7A3B69',
    hair: '#3B2A4D',
    item: '#E8E2D0',
    held: /法杖|巫|魔|星|staff|mage/i.test(prompt)
      ? 'staff'
      : /盾|坦|卫|shield/i.test(prompt)
        ? 'shield'
        : /灯|lantern/i.test(prompt)
          ? 'lantern'
          : 'blade'
  };
  if (/火|焰|红|赤|烈|fire|flame/i.test(prompt))
    style = { ...style, coat: '#C2410C', trim: '#FDE047', cape: '#7F1D1D', item: '#FDBA74' };
  else if (/暗|影|紫|冥|shadow|void/i.test(prompt))
    style = { ...style, coat: '#5B21B6', trim: '#65DCD1', cape: '#2E1065', item: '#C4B5FD' };
  else if (/金|圣|光|皇|paladin|gold/i.test(prompt))
    style = { ...style, coat: '#E5B300', trim: '#FFFFFF', cape: '#0F766E', item: '#65DCD1' };

  if (/空手|徒手|unarmed|empty.handed/i.test(prompt)) style.held = 'none';
  return style;
}
