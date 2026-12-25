import OpenAI from "openai";
import { commonFoodCatalog, commonFoodName } from "@/lib/common-food-catalog";
import dishes from "@/lib/mfds-dishes.json";
import { NextResponse } from "next/server";

type MealSection = "아침" | "점심" | "저녁" | "간식";
type MealAction = "foods" | "copy_previous_day" | "skip";

type ParsedFood = {
  query: string;
  portionMultiplier: number;
  portionHint: string | undefined;
  gramAmount: number | undefined;
  excludedItems: string[];
  excludeBroth: boolean;
};

type ParsedMeal = {
  section: MealSection;
  action: MealAction;
  foods: ParsedFood[];
};

type ParsedResponse = {
  meals: ParsedMeal[];
  note?: string;
};

const VALID_SECTIONS: MealSection[] = ["아침", "점심", "저녁", "간식"];
const VALID_ACTIONS: MealAction[] = ["foods", "copy_previous_day", "skip"];

function sanitizeMultiplier(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 1;
  }
  return Math.min(Math.max(parsed, 0.1), 5);
}

function sanitizeGramAmount(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }

  return Math.min(Math.max(parsed, 1), 5000);
}

function sanitizeFoods(value: unknown) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const food = item as Record<string, unknown>;
      const query = commonFoodName(String(food.query ?? ""));

      if (!query) return null;

      const excludedItems = Array.isArray(food.excludedItems)
        ? food.excludedItems
            .map((entry) => String(entry ?? "").trim())
            .filter(Boolean)
            .slice(0, 4)
        : [];

      const portionHint = String(food.portionHint ?? "").trim();

      return {
        query,
        portionMultiplier: sanitizeMultiplier(food.portionMultiplier),
        portionHint: portionHint || undefined,
        gramAmount: sanitizeGramAmount(food.gramAmount),
        excludedItems,
        excludeBroth: Boolean(food.excludeBroth),
      } satisfies ParsedFood;
    })
    .filter((item): item is ParsedFood => item !== null);
}

// Only handle unambiguous lists here. Leave exclusions and copy/skip notes to
// the interpreter or the app's existing parser.
const knownFoods = new Set(commonFoodCatalog.map(item => item.name.replace(/\s/g, "")));
for (const dish of dishes) {
  for (const name of dish.FOOD_NM_KR.split("_")) {
    const key = name.replace(/\s/g, "");
    if (key.length > 1) knownFoods.add(key);
  }
}

function splitFoodList(part: string, recent: Set<string>) {
  const words = part.split(/\s+/);
  const result: string[] = [];
  let pending: string[] = [];
  for (let i = 0; i < words.length;) {
    let end = Math.min(i + 5, words.length);
    for (; end > i; end--) {
      const key = commonFoodName(words.slice(i, end).join("")).replace(/\s/g, "");
      if (knownFoods.has(key) || recent.has(key)) break;
    }
    if (end === i) {
      pending.push(words[i++]);
      continue;
    }
    // Keep modifiers and amounts with the corresponding food.
    const phrase = [...pending, ...words.slice(i, end)];
    pending = [];
    for (const size of [1, 2]) {
      const amount = words.slice(end, end + size).join("");
      if (/^(?:\d+(?:\.\d+)?|한|두|세|반)(?:개|잔|공기|그릇|인분|그램|g|ml)$/i.test(amount)) {
        phrase.push(amount);
        end += size;
        break;
      }
    }
    result.push(phrase.join(" "));
    i = end;
  }
  if (pending.length) result.push(pending.join(" "));
  return result.length > 1 ? result : [part];
}

function parseList(note: string, recentFoods: string[]): ParsedMeal[] {
  const recent = new Set(recentFoods.map(name => name.replace(/\s/g, "")));
  if (/어제|빼고|제외|없이|건너|안\s*먹|패스|굶|생략|거름|공복|금식|먹지|\d\/\d/.test(note)) return [];
  const sections = [...note.matchAll(/(아침|점심|저녁|간식)(?:으로는|으로|에는|엔|은|는)?\s*[:=-]?/g)];
  const meals: ParsedMeal[] = [];
  for (const [index, match] of sections.entries()) {
    const body = note.slice(match.index! + match[0].length, sections[index + 1]?.index);
    const parts = body.replace(/먹었어요|먹었어|먹음|추가해줘|등록해줘/g, "")
      .replace(/((?:\d+(?:\.\d+)?|한|두|세|반)\s*(?:개|잔|공기|그릇|인분|그램|g|ml))\s+(?=[가-힣a-z])/gi, "$1,")
      .split(/[,，、+&/\n]|\s+그리고\s+|하고\s+/)
      .map(s => s.trim()).filter(Boolean)
      .flatMap(part => splitFoodList(part, recent));
    const foods = parts.map(part => {
      const amount = part.match(/(\d+(?:\.\d+)?|한|두|세|반)\s*(개|잔|공기|그릇|인분|그램|g|ml)$/i);
      if (!amount) return { query: part };
      const counts: Record<string, number> = { 한: 1, 두: 2, 세: 3, 반: 0.5 };
      const value = counts[amount[1]] ?? Number(amount[1]);
      const query = part.slice(0, amount.index).trim();
      return /^(그램|g|ml)$/i.test(amount[2])
        ? { query, gramAmount: value }
        : { query, portionMultiplier: value, portionHint: amount[0] };
    });
    if (!foods.length || foods.some(f => !f.query)) return [];
    meals.push({ section: match[1] as MealSection, action: "foods", foods: sanitizeFoods(foods) });
  }
  return meals;
}

function parseMealNotePayload(text: string): ParsedResponse | null {
  try {
    const parsed = JSON.parse(text) as { meals?: unknown; note?: unknown };
    if (!Array.isArray(parsed.meals)) return null;

    const meals = parsed.meals
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const meal = item as Record<string, unknown>;
        const section = String(meal.section ?? "").trim() as MealSection;
        const action = String(meal.action ?? "").trim() as MealAction;

        if (!VALID_SECTIONS.includes(section) || !VALID_ACTIONS.includes(action)) {
          return null;
        }

        const foods = sanitizeFoods(meal.foods);

        if (action === "foods" && foods.length === 0) {
          return null;
        }

        return {
          section,
          action,
          foods: action === "foods" ? foods : [],
        } satisfies ParsedMeal;
      })
      .filter((item): item is ParsedMeal => item !== null);

    if (meals.length === 0) return null;

    return {
      meals,
      note: typeof parsed.note === "string" ? parsed.note.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const { note, recentFoods } = (await request.json()) as {
      note?: string;
      recentFoods?: string[];
    };
    const trimmedNote = note?.trim();
    const sanitizedRecentFoods = Array.isArray(recentFoods)
      ? recentFoods.map((item) => String(item ?? "").trim()).filter(Boolean).slice(0, 20)
      : [];

    if (!trimmedNote) {
      return NextResponse.json({ error: "note is required" }, { status: 400 });
    }

    const list = parseList(trimmedNote, sanitizedRecentFoods);
    if (list.length && list.every(meal => meal.foods.every(food => !/\s/.test(food.query)))) {
      return NextResponse.json({ meals: list, source: "list" });
    }
    if (!process.env.OPENAI_API_KEY || process.env.MEAL_NOTE_AI_ENABLED !== "true") {
      return NextResponse.json(
        {
          meals: list,
          source: "list",
        },
        { status: 200 },
      );
    }

    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });

    const response = await client.responses.create({
      model: "gpt-4.1",
      input: [
        {
          role: "system",
          content: [
            {
              type: "input_text",
              text:
                "너는 한국어 식사 메모를 구조화하는 파서다. 사용자가 자주 먹는 음식 힌트가 주어지면 그 후보를 우선 참고하되, 원문 의미를 왜곡하지 않는다. 반드시 JSON만 반환한다. 설명, 코드블록, 마크다운을 절대 붙이지 않는다.",
            },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: JSON.stringify({
                instruction: {
                  purpose:
                    "다이어트 앱의 한 줄 식사 메모를 끼니별 구조화 데이터로 바꾼다. 칼로리는 계산하지 않는다.",
                  outputFormat: {
                    meals: [
                      {
                        section: "아침 | 점심 | 저녁 | 간식",
                        action: "foods | copy_previous_day | skip",
                        foods: [
                          {
                            query: "음식 검색 API에 넣기 좋은 짧은 음식명",
                            portionMultiplier: "숫자. 반 공기=0.5, 1인분=1, 두 그릇=2",
                            portionHint: "원문 분량 표현",
                            gramAmount: "숫자. 100g, 250ml, 0.5kg처럼 정확한 중량/용량이 있으면 g 기준으로 넣기",
                            excludedItems: ["제외한 재료나 토핑"],
                            excludeBroth: "국물/육수 제외 여부",
                          },
                        ],
                      },
                    ],
                    note: "선택값. 1문장 이하 짧은 메모",
                  },
                  rules: [
                    "언급된 끼니만 반환하고, 없는 끼니는 만들지 않는다.",
                    "아침/점심/저녁/간식 중 하나로만 분류한다.",
                    "어제와 동일, 어제처럼, 어제 그대로는 action=copy_previous_day 로 만든다.",
                    "건너뜀, 안 먹음, 패스, 생략은 action=skip 으로 만든다.",
                    "foods action일 때는 foods 배열을 반드시 채운다.",
                    "query는 검색 친화적으로 정리하되, 음식 핵심 이름은 유지한다.",
                    "자주 먹는 음식 힌트와 거의 같은 음식이면 그 이름을 우선 사용해도 된다.",
                    "브랜드명이 핵심이면 브랜드명을 남겨도 된다.",
                    "두 그릇, 반 공기, 1.5인분, 1.5회분 같은 서빙 수량은 portionMultiplier로 숫자화한다.",
                    "100g, 250ml, 0.5kg 같은 정확한 중량/용량이 있으면 gramAmount에 g 기준 숫자로 넣는다. 예: 250ml -> 250, 0.5kg -> 500.",
                    "정확한 gramAmount가 있더라도 portionMultiplier는 서빙 수량 표현이 없으면 1로 둔다.",
                    "국물 빼고, 육수 제외는 excludeBroth=true 로 둔다.",
                    "고추장 빼고, 밥 제외 같은 표현은 excludedItems에 넣는다.",
                    "칼로리 수치나 영양성분은 추정하지 않는다.",
                    "JSON 이외 텍스트는 절대 반환하지 않는다.",
                  ],
                  examples: [
                    {
                      input: "아침 어제랑 동일하게, 점심 감자탕, 저녁 샐러드",
                      output: {
                        meals: [
                          { section: "아침", action: "copy_previous_day", foods: [] },
                          {
                            section: "점심",
                            action: "foods",
                            foods: [
                              {
                                query: "감자탕",
                                portionMultiplier: 1,
                                portionHint: "1인분",
                                gramAmount: undefined,
                                excludedItems: [],
                                excludeBroth: false,
                              },
                            ],
                          },
                          {
                            section: "저녁",
                            action: "foods",
                            foods: [
                              {
                                query: "샐러드",
                                portionMultiplier: 1,
                                portionHint: "1인분",
                                gramAmount: undefined,
                                excludedItems: [],
                                excludeBroth: false,
                              },
                            ],
                          },
                        ],
                      },
                    },
                    {
                      input: "아침은 건너뜀, 점심 비빔밥 반 공기, 저녁 감자탕 국물 빼고",
                      output: {
                        meals: [
                          { section: "아침", action: "skip", foods: [] },
                          {
                            section: "점심",
                            action: "foods",
                            foods: [
                              {
                                query: "비빔밥",
                                portionMultiplier: 0.5,
                                portionHint: "반 공기",
                                gramAmount: undefined,
                                excludedItems: [],
                                excludeBroth: false,
                              },
                            ],
                          },
                          {
                            section: "저녁",
                            action: "foods",
                            foods: [
                              {
                                query: "감자탕",
                                portionMultiplier: 1,
                                portionHint: "1인분",
                                gramAmount: undefined,
                                excludedItems: [],
                                excludeBroth: true,
                              },
                            ],
                          },
                        ],
                      },
                    },
                    {
                      input: "점심 감자탕 100g, 저녁 그릭요거트 100g (1개)",
                      output: {
                        meals: [
                          {
                            section: "점심",
                            action: "foods",
                            foods: [
                              {
                                query: "감자탕",
                                portionMultiplier: 1,
                                portionHint: "100g",
                                gramAmount: 100,
                                excludedItems: [],
                                excludeBroth: false,
                              },
                            ],
                          },
                          {
                            section: "저녁",
                            action: "foods",
                            foods: [
                              {
                                query: "그릭요거트",
                                portionMultiplier: 1,
                                portionHint: "100g (1개)",
                                gramAmount: 100,
                                excludedItems: [],
                                excludeBroth: false,
                              },
                            ],
                          },
                        ],
                      },
                    },
                  ],
                },
                note: trimmedNote,
                recentFoods: sanitizedRecentFoods,
              }),
            },
          ],
        },
      ],
    });

    const parsed = parseMealNotePayload(response.output_text || "");

    if (list.length && list.some(meal => {
      const count = (meals: ParsedMeal[]) => meals.filter(m => m.section === meal.section)
        .reduce((n, m) => n + m.foods.length, 0);
      return count(parsed?.meals ?? []) < count(list);
    })) return NextResponse.json({ meals: list, source: "list" });

    if (!parsed) {
      return NextResponse.json(
        {
          meals: [],
          note: "AI 응답을 해석하지 못해 기본 파서로 넘어가면 돼요.",
          source: "fallback",
        },
        { status: 200 },
      );
    }

    return NextResponse.json({
      meals: parsed.meals,
      note: parsed.note,
      source: "ai",
    });
  } catch {
    return NextResponse.json(
      {
        meals: [],
        note: "AI 식사 해석 중 오류가 생겨 기본 파서로 넘어가면 돼요.",
        source: "fallback",
      },
      { status: 200 },
    );
  }
}
