// ─────────────────────────────────────────────────────────────────────────────
// 튜토리얼 — 훈련장(원형투기장)에서 교관이 한 단계씩 알려 주는 실전 연습 + 메뉴 안내(코치 마크).
// 엔진(engine3d.ts)은 단계 번호·목표 진행만 계산하고, 화면(Game3D · MenuTour)은 이 표에서 글을 읽는다.
// 다국어: 글은 한국어 원문 그대로 두고 화면(TutorialUi.tsx)이 표시할 때 t() 로 번역한다(사전: lib/i18n/dict/hud.ts).
//         서버(rules.ts)도 이 파일을 불러오므로 여기서 t() 를 쓰지 않는다. goal.unit("초"·"회"·"마리")은 표시 형식 판단에 쓰인다.
// ─────────────────────────────────────────────────────────────────────────────

/** 강조할 HUD 영역(Game3D 의 data-tut 속성) */
export type TutFocus = "frame" | "minimap" | "stats";
export interface TutStep {
  id: string;
  title: string;
  text: string;
  touch?: string;                                  // 터치 기기에서 바꿔 보여 줄 설명
  keys?: string[];                                 // 화면에 그릴 키캡
  goal?: { label: string; need: number; unit?: string }; // 목표가 있으면 달성 시 자동으로 다음 단계
  focus?: TutFocus;
}

export const TUT_STEPS: TutStep[] = [
  { id: "welcome", title: "훈련장에 온 것을 환영한다", text: "나는 이곳의 훈련 교관이다. 전장에 나서기 전에 몸 쓰는 법부터 하나씩 익히자. 바로 전장으로 가고 싶다면 화면 위쪽의 「튜토리얼 건너뛰기」를 눌러라." },
  { id: "move", title: "이동", text: "W · A · S · D 로 움직인다. 카메라가 바라보는 쪽이 앞이다. 광장을 한 바퀴 걸어 보라.", touch: "왼쪽 아래 조이스틱을 밀어 움직인다. 카메라가 바라보는 쪽이 앞이다.", keys: ["W", "A", "S", "D"], goal: { label: "걸어서 이동하기", need: 15, unit: "m" } },
  { id: "look", title: "시점", text: "화면을 한 번 클릭하면 마우스가 시점에 고정된다. 마우스를 움직여 주위를 둘러보고, 휠로 카메라를 당기거나 밀어 보라. (ESC 를 누르면 고정이 풀린다)", touch: "화면 오른쪽을 드래그해 시점을 돌린다.", keys: ["클릭", "마우스", "휠"], goal: { label: "주변 둘러보기", need: 180, unit: "°" } },
  { id: "sprint", title: "질주", text: "Shift 를 누른 채 움직이면 질주한다. 왼쪽 위 노란 게이지(스태미나)를 쓰고, 멈추면 다시 찬다. 둘러싸였을 때 빠져나가도록 아껴 두라.", touch: "질주 단추를 누른 채 움직인다.", keys: ["Shift"], goal: { label: "질주하기", need: 2, unit: "초" }, focus: "frame" },
  { id: "jump", title: "점프", text: "Space 로 뛴다. 공중에 있는 동안엔 몸통 박치기를 맞지 않고, 한 번 더 누르면 2단 점프. 낮은 지형물 위에 올라설 수도 있다.", touch: "오른쪽 아래 점프 단추로 뛴다. 공중에서 한 번 더 누르면 2단 점프.", keys: ["Space"], goal: { label: "점프하기", need: 3, unit: "회" } },
  { id: "fight", title: "자동 공격", text: "공격은 영웅이 알아서 한다 — 나는 자리만 잡으면 된다. 둘러싸이지 않게 움직이며 다가오는 해골을 모두 쓰러뜨려라.", goal: { label: "해골 처치", need: 5, unit: "마리" } },
  { id: "levelup", title: "경험치와 레벨업", text: "쓰러진 적이 남긴 초록 보석을 주우면 경험치(파란 게이지)가 찬다. 가득 차면 시간이 멈추고 강화 카드 3장 중 하나를 고른다 — 1 · 2 · 3 키나 클릭, R 은 새로고침.", keys: ["1", "2", "3", "R"], goal: { label: "보석 줍고 강화 카드 고르기", need: 1 }, focus: "frame" },
  { id: "telegraph", title: "예고선 피하기", text: "어떤 몬스터는 공격하기 전에 바닥에 예고를 남긴다. 해골 궁수가 붉은 선을 그으면 옆으로 한 걸음 — 화살이 그 선을 따라 날아온다. 궁수를 쓰러뜨려라.", goal: { label: "해골 궁수 처치", need: 1 } },
  { id: "chest", title: "열쇠와 보물상자", text: "전장의 중간보스를 쓰러뜨리면 열쇠를 얻는다. 열쇠를 지닌 채 상자에 다가가면 열리고 강화 카드를 고를 수 있다. 연습용 열쇠를 주었다 — 눈앞의 은색 상자를 열어 보라.", goal: { label: "보물상자 열기", need: 1 }, focus: "stats" },
  { id: "pause", title: "일시정지와 상점", text: "ESC 로 일시정지한다. 「내 빌드」에서 지금까지 얻은 능력을 살피고, 「상점」에서 골드로 강화를 산다. 열어 본 뒤 「계속하기」로 돌아오라.", touch: "왼쪽 위 ESC 단추로 일시정지한다. 열어 본 뒤 「계속하기」로 돌아오라.", keys: ["ESC"], goal: { label: "일시정지 열고 돌아오기", need: 1 } },
  { id: "hud-frame", title: "체력과 경험치", text: "왼쪽 위 붉은 게이지가 체력, 파란 게이지가 경험치, 노란 게이지가 스태미나다. 체력이 0이 되면 그 판은 끝난다 — 붉은 하트를 주우면 회복한다.", focus: "frame" },
  { id: "hud-minimap", title: "미니맵", text: "오른쪽 위의 원형 지도. 붉은 점은 몬스터, 하늘색은 정예, 큰 붉은 점은 보스다. 상자 · 하트 · 자석 · 포탈과 전장 이벤트는 그림으로 표시된다.", focus: "minimap" },
  { id: "hud-stats", title: "전황", text: "처치 수 · 모은 금화 · 열쇠 · 버틴 시간. 실제 전장에서는 그 아래 BOSS 타이머가 0이 되면 최종보스가 강림한다.", focus: "stats" },
  { id: "done", title: "훈련 완료", text: "기본은 모두 익혔다. 이제 메뉴에서 영웅과 전장을 고르는 법을 하나씩 보여 주겠다." },
];

/** 훈련을 끝까지 마치면 한 번 주는 보상(서버 rules.ts 가 지급) */
export const TUTORIAL_REWARD = { tickets: 10, gold: 5000 } as const;

/** 메뉴 안내(코치 마크) — sel = 메뉴 요소의 data-tour 값(없으면 화면 가운데 안내) */
export interface TourStep { sel: string | null; title: string; text: string }
export const MENU_TOUR: TourStep[] = [
  { sel: "resources", title: "재화", text: "골드는 영웅 강화와 소환에, 뽑기권은 소환에, 룬 조각은 룬 강화에 쓴다. 전투 · 출석 · 임무로 모은다." },
  { sel: "start", title: "게임 시작", text: "고른 스테이지로 바로 출전한다. 5분을 버텨 최종보스를 쓰러뜨리면 포탈이 열려 다음 챕터로 넘어간다." },
  { sel: "hero", title: "캐릭터 선택", text: "출전할 영웅을 고르고, 모은 사본과 골드로 강화한다. 영웅마다 무기 · 고유 스킬 · 특성이 모두 다르다." },
  { sel: "stages", title: "스테이지 선택", text: "여덟 개의 전장. 앞 전장을 클리어해야 다음 전장이 열리고, 뒤로 갈수록 몬스터가 강해진다." },
  { sel: "gacha", title: "뽑기", text: "뽑기권이나 골드로 영웅을 소환한다. 천장이 있어 정해진 횟수 안에 레전드 이상이 반드시 나온다." },
  { sel: "runes", title: "룬 시스템", text: "룬 조각으로 공용 룬과 영웅 전용 룬을 강화해 영구 능력치를 키운다." },
  { sel: "survival", title: "오래 생존하기", text: "포탈 없이 버틴 시간으로 겨루는 모드. 전장 이벤트가 일어나고, 오른쪽 위 「주간 도전」에서 매주 같은 조건으로 순위를 다툰다." },
  { sel: "ranking", title: "랭킹", text: "스테이지 점수 · 생존 시간 · 주간 순위를 확인한다." },
  { sel: "quick", title: "출석부 · 임무", text: "매일 출석하고 임무를 끝내 보상을 받는다. 받을 보상이 있으면 붉은 보석에 숫자가 뜬다." },
  { sel: "guide", title: "가이드", text: "막히면 언제든 가이드를 펼쳐라. 이 안내와 훈련도 가이드에서 다시 볼 수 있다." },
  { sel: null, title: "준비는 끝났다", text: "이제 「게임 시작」으로 첫 전장에 나서라. 무운을 빈다, 영웅이여." },
];
