// SPDX-License-Identifier: Apache-2.0
export const questDesign = {
  "title": "海岛邮差",
  "energy": 2,
  "scenes": [
    {
      "name": "灯塔",
      "moves": [
        {
          "label": "扬帆",
          "energy": -2,
          "points": 3,
          "next": 1
        },
        {
          "label": "补给",
          "energy": 2,
          "points": 1,
          "next": 0
        }
      ]
    },
    {
      "name": "礁湾",
      "moves": [
        {
          "label": "送信",
          "energy": 0,
          "points": 2,
          "next": 0
        },
        {
          "label": "抄近道",
          "energy": -1,
          "points": 4,
          "next": 1
        }
      ]
    }
  ]
} as const;
