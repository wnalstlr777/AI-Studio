// Forever recipes: https://github.com/vBaustad/Skillwright/blob/main/Data/Recipes.lua
// Salt Shaker recipe: https://github.com/gitBellucci/SkillRat/blob/main/Data/Recipes.lua
// Forever timings and category 310: https://github.com/ThreeLightsInTheDark/ProfessionsForever/blob/19e7361d61b36874912ab5053d1bf4f4f41a893f/Data/Cooldowns.lua
export const cooldownModel = 1;
export const defaultCooldownFeeBps = 500;
export const cooldownRecipes = [
  { spell: 18560, id: 14342, name: '달빛 옷감', skill: '재봉술', rank: 230, hours: 95,
    group: 'mooncloth', quantity: 1, icon: 'inv_fabric_moonrag_01', materials: [[14256, 2, '지옥 옷감']] },
  { spell: 17187, id: 12360, name: '아케이나이트 주괴', skill: '연금술', rank: 275, hours: 47,
    group: 'transmute-310', quantity: 1, icon: 'inv_misc_stonetablet_05',
    materials: [[12359, 1, '토륨 주괴'], [12363, 1, '신비한 수정']] },
  { spell: 1317279, id: 251290, name: '군단석 주괴', skill: '연금술', rank: 275, hours: 47,
    group: 'transmute-310', quantity: 1, icon: 'inv_misc_stonetablet_05',
    materials: [[251291, 1, 'Heavy Thorium Bar'], [248819, 1, '지옥 수정']] },
  { spell: 19566, id: 15409, name: '정제된 깊은바다 소금', skill: '가죽세공', rank: 250, hours: 71,
    group: 'salt-shaker-791', quantity: 1, icon: 'inv_misc_dust_02', materials: [[8150, 1, '깊은바다 소금']] },
];
