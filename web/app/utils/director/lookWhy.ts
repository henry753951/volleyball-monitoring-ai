import type { LookKey } from './scenarios'

/** How a result is found, for whoever stays on its switch. One or two short sentences. */
export const lookWhy: Record<LookKey, string> = {
  court: '球的位置和高度是從影片算出來的 3D 球路。',
  courtTurn: '球往哪邊打，鏡頭就往那邊繞一點。',
  map: '同一份 3D 球路，從正上方看。',
  names: '看球衣背號對名單，看不清楚就用發球順序推。',
  speed: '量球剛離手的那一小段。45 km/h 以下多半是吊球，就不寫了。',
  ball: '每一格影片找一次球，再連成線。',
  actions: '看手有沒有碰到球，再用前後幾次觸球一起判斷是哪一種。',
  lines: '從地板上的白線找出球場，鏡頭動也會跟著動。',
  boxes: '球衣顏色決定框的顏色。',
  allNames: '看球衣背號對名單，看不清楚就用發球順序推。',
  skeleton: '每個人 17 個關節點，連起來就是骨架。',
  projection: '把腳的位置換算到球場地板上。',
  everyone: '平常只標擊球的人，打開就每個人都標。',
  action: '一格一格看每個人在做什麼。',
  body: '從關節角度看是站著、蹲著還是跳起來。',
  lift: '擊球那一刻腳離地多高。沒跳起來就不寫。',
  motionBoxes: '跟骨架同一份資料，框住整個人。',
  smooth: '前後幾格一起看，線條才不會跳。',
  ballHeight: '球離地板的高度，從 3D 球路算。',
  phase: '看整個畫面，判斷球正在發球、舉球、殺球還是落地。',
  group: '看場上每個人的動作，判斷是哪一隊的球。',
  masks: '沿著身體邊緣描，不是方框。',
  parts: '頭、手、身體、腳各一個顏色。',
  maskBall: '沿著球的邊緣描。',
  maskNet: '沿著球網的邊緣描。',
  maskCourt: '看得到的地板上色；特寫看不到整個球場時不畫。',
}
export const STAR_WHY = '收進精彩回顧。一局挑 8 球，長回合、發球和攔網得分、追平和局末的球優先。'
