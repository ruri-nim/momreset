import type { FoodSearchItem } from "@/types/food";

export function commonFoodName(input: string) {
  const key = input.replace(/\s+/g, "");
  if (/^(?:아이스|핫|따뜻한|차가운)?(?:[카까]페)?라[떼테]$/.test(key)) return "카페라떼";
  if (/^(?:아이스|핫|따뜻한|차가운)?아메리카노$/.test(key) || key === "아아") return "아메리카노";
  if (/^(?:흰밥|쌀밥|공기밥|밥)$/.test(key)) return "흰쌀밥";
  if (key === "달걀") return "계란";
  if (/^(계란|달걀)[후프]라이$/.test(key)) return "계란후라이";
  if (key === "오믈레트" || key === "오믈렛") return "오믈렛";
  if (key === "핫케이크") return "팬케이크";
  return commonFoodCatalog.find(item => item.name.replace(/\s+/g, "") === key)?.name ?? input.trim();
}

function food(
  id: string,
  name: string,
  calories: number,
  protein: number,
  carbs: number,
  fat: number,
  baseGrams: number,
  suggestedServingGrams: number,
  suggestedServingLabel: string,
  hydrationFriendly = false,
): FoodSearchItem {
  return {
    id: `common-${id}`,
    name,
    calories,
    protein,
    carbs,
    fat,
    servingSize: `${baseGrams}g`,
    suggestedServingGrams,
    suggestedServingLabel,
    hydrationFriendly,
  };
}

// A compact offline safety net. Calories and nutrients are representative values,
// while the recorded amount remains editable before saving.
export const commonFoodCatalog: FoodSearchItem[] = [
  // MFDS D212-549000000-0156 and D303-162000000-0001, per 100 g.
  { id: "common-buffalo-wings", name: "버팔로윙", calories: 207, protein: 22.98,
    servingSize: "100g", suggestedServingGrams: 140, suggestedServingLabel: "약 4조각", hydrationFriendly: false },
  food("pho", "쌀국수", 53, 2.6, 9.18, 0.7, 100, 600, "1그릇", true),
  // Representative estimate from the local MFDS cheese bread group.
  { id: "common-cheese-bread", name: "치즈빵", calories: 333, protein: 8.33,
    servingSize: "100g", suggestedServingGrams: 120, suggestedServingLabel: "예상 1회분", hydrationFriendly: false },
  food("oriental-melon", "참외", 31, 1.0, 7.3, 0.1, 100, 300, "1개"),
  food("banana", "바나나", 77, 1.1, 20.0, 0.2, 100, 100, "1개"),
  food("apple", "사과", 57, 0.2, 15.0, 0.1, 100, 250, "1개"),
  food("pear", "배", 51, 0.4, 13.0, 0.1, 100, 350, "1개"),
  food("tangerine", "귤", 39, 0.6, 9.9, 0.1, 100, 100, "1개"),
  food("peach", "복숭아", 49, 0.9, 12.0, 0.3, 100, 250, "1개"),
  food("tomato", "토마토", 19, 0.9, 3.9, 0.2, 100, 200, "1개"),
  food("strawberry", "딸기", 36, 0.7, 8.5, 0.3, 100, 150, "약 8개"),
  food("blueberry", "블루베리", 48, 0.7, 12.0, 0.3, 100, 100, "1컵"),
  food("grape", "포도", 69, 0.7, 18.0, 0.2, 100, 150, "1송이의 절반"),
  food("watermelon", "수박", 31, 0.6, 7.6, 0.2, 100, 250, "1조각"),
  food("kiwi", "키위", 54, 1.0, 13.0, 0.4, 100, 100, "1개"),
  food("avocado", "아보카도", 160, 2.0, 8.5, 14.7, 100, 100, "반 개"),
  food("egg", "계란", 150, 12.5, 1.1, 10.6, 100, 50, "1개"),
  food("fried-egg", "계란후라이", 180, 13.0, 1.0, 14.0, 100, 60, "1개"),
  food("rolled-egg", "계란말이", 154, 11.0, 3.0, 11.0, 100, 120, "1접시"),
  food("omelet", "오믈렛", 154, 10.6, 2.0, 11.0, 100, 150, "1인분"),
  food("pancake", "팬케이크", 227, 6.4, 28.3, 9.7, 100, 150, "약 2장"),
  food("white-rice", "흰쌀밥", 143, 2.7, 31.0, 0.3, 100, 210, "1공기"),
  food("brown-rice", "현미밥", 153, 3.0, 32.0, 1.1, 100, 210, "1공기"),
  food("sweet-potato", "고구마", 86, 1.6, 20.0, 0.1, 100, 150, "중간 크기 1개"),
  food("potato", "감자", 73, 2.0, 17.0, 0.1, 100, 150, "중간 크기 1개"),
  food("chicken-breast", "닭가슴살", 165, 31.0, 0.0, 3.6, 100, 100, "1팩"),
  food("tofu", "두부", 84, 9.3, 2.8, 4.7, 100, 150, "반 모"),
  food("greek-yogurt", "그릭요거트", 110, 9.0, 5.0, 6.0, 100, 100, "1컵"),
  food("granola", "그래놀라", 450, 10.0, 64.0, 17.0, 100, 40, "1회분"),
  food("milk", "우유", 61, 3.2, 4.7, 3.3, 100, 200, "1컵"),
  food("soy-milk", "두유", 55, 3.6, 6.0, 2.2, 100, 190, "1팩"),
  food("americano", "아메리카노", 3, 0.2, 0.5, 0.0, 100, 350, "1잔"),
  food("cafe-latte", "카페라떼", 50, 2.7, 4.8, 2.2, 100, 300, "1잔"),
  food("protein-shake", "단백질 쉐이크", 75, 12.0, 4.0, 1.0, 100, 250, "1잔"),
  food("miyeokguk", "미역국", 31, 2.0, 3.0, 1.3, 100, 300, "1그릇", true),
  food("kimchi-stew", "김치찌개", 70, 5.0, 4.0, 4.0, 100, 400, "1인분", true),
  food("doenjang-stew", "된장찌개", 63, 4.5, 6.0, 2.5, 100, 400, "1인분", true),
  food("soft-tofu-stew", "순두부찌개", 75, 6.0, 4.0, 4.0, 100, 400, "1인분", true),
  food("beef-soup", "소고기무국", 45, 4.5, 3.0, 1.8, 100, 350, "1그릇", true),
  food("bibimbap", "비빔밥", 110, 4.5, 20.0, 2.0, 100, 500, "1그릇"),
  food("gimbap", "김밥", 150, 5.0, 25.0, 3.5, 100, 300, "1줄"),
  food("bulgogi", "불고기", 160, 12.0, 8.0, 9.0, 100, 200, "1인분"),
  food("pork-belly", "삼겹살", 350, 17.0, 0.0, 31.0, 100, 200, "1인분"),
  food("tteokbokki", "떡볶이", 133, 3.0, 29.0, 1.0, 100, 300, "1인분"),
  food("ramyeon", "라면", 91, 2.0, 14.5, 2.8, 100, 550, "1봉 조리분", true),
  food("salad", "샐러드", 60, 3.0, 8.0, 2.0, 100, 250, "1그릇"),
  food("chicken-salad", "닭가슴살 샐러드", 90, 10.0, 6.0, 3.0, 100, 250, "1그릇"),
  food("donkatsu", "돈까스", 217, 12.0, 18.0, 11.0, 100, 300, "1인분"),
  food("fried-chicken", "후라이드 치킨", 267, 18.0, 10.0, 18.0, 100, 300, "약 4조각"),
  food("pizza", "피자", 266, 11.0, 33.0, 10.0, 100, 150, "1조각"),
  food("bread", "식빵", 265, 9.0, 49.0, 3.2, 100, 40, "1장"),
  food("croissant", "크루아상", 406, 8.0, 46.0, 21.0, 100, 60, "1개"),
  food("chocolate-cake", "초콜릿 케이크", 370, 5.0, 50.0, 17.0, 100, 100, "1조각"),
  food("ice-cream", "아이스크림", 207, 3.5, 24.0, 11.0, 100, 100, "1컵"),
];
