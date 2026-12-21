import OpenAI from "openai";
import { NextResponse } from "next/server";
import { searchMfdsFoods } from "@/lib/mfds-food-search";
import { commonFoodCatalog, commonFoodName } from "@/lib/common-food-catalog";
import type { FoodSearchItem } from "@/types/food";

type ValidationRequest = {
  query?: string;
  mealSection?: string;
  originalNote?: string;
  portionMultiplier?: number;
  portionHint?: string | null;
  gramAmount?: number | null;
  excludedItems?: string[];
  excludeBroth?: boolean;
};

type ValidationResponse = {
  selectedId?: string;
  portionMultiplier?: number;
  note?: string;
};

function sanitizeMultiplier(value: unknown, fallback = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.max(parsed, 0.1), 5);
}

function sanitizeExcludedItems(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => String(item ?? "").trim())
    .filter(Boolean)
    .slice(0, 5);
}

function sanitizeGramAmount(value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.min(Math.max(parsed, 1), 5000);
}

function parseValidationPayload(text: string) {
  try {
    const parsed = JSON.parse(text) as ValidationResponse;
    return {
      selectedId: typeof parsed.selectedId === "string" ? parsed.selectedId.trim() : undefined,
      portionMultiplier: sanitizeMultiplier(parsed.portionMultiplier, 1),
      note: typeof parsed.note === "string" ? parsed.note.trim() : undefined,
    };
  } catch {
    return null;
  }
}

function fallbackResult(result: FoodSearchItem | undefined, portionMultiplier: number, note?: string) {
  return NextResponse.json({
    result: result ?? null,
    validatedPortionMultiplier: portionMultiplier,
    note,
    source: "fallback",
  });
}

function normalizedText(value: string) {
  return value.toLowerCase().replace(/\s+/g, "");
}

function parseServingBaseGrams(item: FoodSearchItem) {
  const raw = item.servingSize?.toLowerCase().replace(/,/g, "") ?? "";
  const matched = raw.match(/(\d+(?:\.\d+)?)\s*(g|그램|ml)/);
  const parsed = matched ? Number(matched[1]) : NaN;

  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }

  if (typeof item.suggestedServingGrams === "number" && item.suggestedServingGrams > 0) {
    return item.suggestedServingGrams;
  }

  return 100;
}

function estimatedServingCalories(item: FoodSearchItem, portionMultiplier: number) {
  const baseServing = parseServingBaseGrams(item);
  const suggestedServing =
    typeof item.suggestedServingGrams === "number" && item.suggestedServingGrams > 0
      ? item.suggestedServingGrams
      : baseServing;

  return Math.round((item.calories * suggestedServing * portionMultiplier) / baseServing);
}

function maybePromotePlausibleCandidate(
  selected: FoodSearchItem,
  candidates: FoodSearchItem[],
  query: string,
  portionMultiplier: number,
) {
  const normalizedQuery = normalizedText(query);
  const selectedEstimated = estimatedServingCalories(selected, portionMultiplier);
  const queryLooksLikeMeal =
    /(탕|찌개|국|전골|덮밥|볶음밥|비빔밥|카레|파스타|샐러드|요거트|죽|면)/.test(query);

  if (!queryLooksLikeMeal || selectedEstimated >= 60) {
    return selected;
  }

  const blockedTerms = /(라면|볶음밥|양념|소스|스프|다대기|사발면|면|만두|케이크|아이스크림|젤라또|모찌|스무디)/;

  const alternatives = candidates
    .filter((item) => item.id !== selected.id)
    .filter((item) => normalizedText(item.name).includes(normalizedQuery))
    .filter((item) => !blockedTerms.test(item.name))
    .map((item) => ({
      item,
      estimated: estimatedServingCalories(item, portionMultiplier),
    }))
    .filter(({ estimated }) => estimated >= 80 && estimated <= 500)
    .sort((left, right) => {
      const nameGap = left.item.name.length - right.item.name.length;
      if (nameGap !== 0) {
        return nameGap;
      }
      return Math.abs(left.estimated - 220) - Math.abs(right.estimated - 220);
    });

  return alternatives[0]?.item ?? selected;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ValidationRequest;
    const query = String(body.query ?? "").trim();
    const mealSection = String(body.mealSection ?? "").trim();
    const originalNote = String(body.originalNote ?? "").trim();
    const portionMultiplier = sanitizeMultiplier(body.portionMultiplier, 1);
    const portionHint = String(body.portionHint ?? "").trim();
    const gramAmount = sanitizeGramAmount(body.gramAmount);
    const excludedItems = sanitizeExcludedItems(body.excludedItems);
    const excludeBroth = Boolean(body.excludeBroth);

    if (!query) {
      return NextResponse.json({ error: "query is required" }, { status: 400 });
    }

    const canonical = commonFoodName(query);
    const exact = commonFoodCatalog.find(item => item.name === canonical);
    if (exact) return fallbackResult(exact, portionMultiplier);
    const candidates = (await searchMfdsFoods(query)).slice(0, 20);
    const firstCandidate = candidates[0];

    if (!firstCandidate) {
      return NextResponse.json(
        {
          result: null,
          validatedPortionMultiplier: portionMultiplier,
          note: "검색 후보를 찾지 못했어요.",
          source: "none",
        },
        { status: 200 },
      );
    }

    if (!process.env.OPENAI_API_KEY || process.env.MEAL_NOTE_AI_ENABLED !== "true") {
      return fallbackResult(firstCandidate, portionMultiplier);
    }

    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });

    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      text: {
        format: {
          type: "json_schema",
          name: "meal_note_candidate_validation",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              selectedId: {
                type: "string",
              },
              portionMultiplier: {
                type: "number",
              },
              note: {
                type: "string",
              },
            },
            required: ["selectedId", "portionMultiplier", "note"],
          },
        },
      },
      input: [
        {
          role: "system",
          content:
            "너는 다이어트 앱의 음식 후보 검증기다. 사용자가 적은 음식명, 분량 힌트, 제외 조건, 검색 후보를 보고 가장 맞는 후보 1개만 고른다. 칼로리는 후보 목록 안에서만 판단하고 새 칼로리를 지어내지 않는다. 후보가 여러 개면 음식명 일치도와 1인분/그램 정보의 자연스러움, 그리고 예상 1인분 칼로리의 현실성을 함께 본다. 반드시 JSON만 반환한다.",
        },
        {
          role: "user",
          content: JSON.stringify({
            instruction: {
              purpose:
                "한 줄 식사 입력에서 음식 검색 결과 후보 중 가장 자연스럽고 칼로리 왜곡이 적은 후보를 고른다.",
              outputFormat: {
                selectedId: "후보 id 하나",
                portionMultiplier: "숫자. 기본은 입력값 유지, 분량 힌트와 명백히 충돌할 때만 조정",
                note: "선택 이유를 1문장 이하 한국어로 짧게",
              },
              rules: [
                "반드시 candidates 안의 id만 선택한다.",
                "candidate 밖의 새 음식이나 새 칼로리를 만들지 않는다.",
                "portionMultiplier는 기본적으로 입력값을 유지한다.",
                "분량 힌트가 후보의 1인분 정보와 명백히 어긋날 때만 portionMultiplier를 조정한다.",
                "음식명 핵심 일치도를 가장 먼저 본다.",
                "같은 음식명이면 servingSize, suggestedServingGrams, estimatedServingCalories를 보고 더 자연스러운 후보를 고른다.",
                "주요 식사 음식의 예상 1인분 칼로리가 비현실적으로 너무 낮으면, 이름이 정확해도 더 현실적인 동류 후보를 우선한다.",
                "제외 조건은 이후 앱에서 보정된다고 가정하고 후보 선택에만 집중한다.",
                "JSON 이외 텍스트는 절대 반환하지 않는다.",
              ],
            },
            request: {
              query,
              mealSection,
              originalNote,
              portionMultiplier,
              portionHint: portionHint || null,
              gramAmount,
              excludedItems,
              excludeBroth,
            },
            candidates: candidates.map((item) => ({
              id: item.id,
              name: item.name,
              calories: item.calories,
              servingSize: item.servingSize ?? null,
              suggestedServingGrams: item.suggestedServingGrams ?? null,
              suggestedServingLabel: item.suggestedServingLabel ?? null,
              hydrationFriendly: item.hydrationFriendly,
              estimatedServingCalories: estimatedServingCalories(item, portionMultiplier),
            })),
          }),
        },
      ],
    }).catch(() => null);
    if (!response) return fallbackResult(firstCandidate, portionMultiplier);

    const parsed = parseValidationPayload(response.output_text || "");
    const selectedCandidate =
      parsed?.selectedId
        ? candidates.find((item) => item.id === parsed.selectedId)
        : undefined;

    if (!selectedCandidate) {
      return fallbackResult(firstCandidate, portionMultiplier, "AI 검증이 불안정해 첫 번째 검색 후보를 사용했어요.");
    }

    const selected = maybePromotePlausibleCandidate(
      selectedCandidate,
      candidates,
      query,
      parsed?.portionMultiplier ?? portionMultiplier,
    );
    const note =
      selected.id === selectedCandidate.id
        ? parsed?.note
        : "AI 선택 후보보다 1인분 칼로리가 더 현실적인 동류 후보로 보정했어요.";

    return NextResponse.json({
      result: selected,
      validatedPortionMultiplier: parsed?.portionMultiplier ?? portionMultiplier,
      note,
      source: "ai",
    });
  } catch {
    return NextResponse.json(
      {
        result: null,
        validatedPortionMultiplier: 1,
        note: "칼로리 검증 중 오류가 생겨 기본 검색 후보를 쓰면 돼요.",
        source: "fallback",
      },
      { status: 200 },
    );
  }
}
