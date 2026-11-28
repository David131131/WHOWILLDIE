import type { Personality } from './ai';

export type CharacterId = 'hood' | 'rat' | 'crow' | 'moth' | 'toad' | 'cat';

export interface Character {
  id: CharacterId;
  name: string;
  /** One-line flavour shown on the select screen. */
  blurb: string;
  /** How this character plays when the AI controls it. */
  personality: Personality;
  trait: string;
}

export const CHARACTERS: Character[] = [
  { id: 'hood', name: '无面客', blurb: '没人见过兜帽下面是什么。', personality: 'wild', trait: '疯子 · 随心所欲' },
  { id: 'rat', name: '老鼠', blurb: '欠了一屁股债，只剩一张嘴。', personality: 'reckless', trait: '激进 · 爱吹牛' },
  { id: 'crow', name: '乌鸦', blurb: '数过每一张出过的牌。', personality: 'cautious', trait: '谨慎 · 怕死' },
  { id: 'moth', name: '飞蛾', blurb: '明知是火，偏要扑上去。', personality: 'wild', trait: '疯子 · 随心所欲' },
  { id: 'toad', name: '蟾蜍', blurb: '一动不动，等你先犯错。', personality: 'cautious', trait: '谨慎 · 怕死' },
  { id: 'cat', name: '黑猫', blurb: '据说有九条命，今晚想试试。', personality: 'reckless', trait: '激进 · 爱吹牛' },
];

export function character(id: CharacterId): Character {
  return CHARACTERS.find((c) => c.id === id)!;
}
